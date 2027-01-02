import { accountRoute, mailRequests } from './accounts.js';
import { accountLink, normalizeEmail } from './account-mail.js';
import { checkedPassword, exact, hasOwnSession, invalid, issueSecret, lockAccount,
  lockStaffChanges, names, professionalRoles, tokenDigest } from './account-access.js';
import { lockOperator, permits } from './authorization.js';
import { hashPassword, validEmail, withCredentialSlot } from './credentials.js';
import { isUuid } from './subscriptions.js';

const isManager = context => permits(context, ['MANAGER']);
const staffRole = { in: professionalRoles };
const staffAccount = { OR: [{ staffManaged: true }, { roles: { some: { role: staffRole } } }] };
const invitationFields = { id: true, email: true, role: true, issuedAt: true, expiresAt: true, acceptedAt: true, revokedAt: true };
const futureClasses = now => ({ startsAt: { gt: now }, cancelledAt: null });

function professionalRole(value) {
  if (!professionalRoles.includes(value)) invalid();
  return value;
}

function identifier(value) {
  if (!isUuid(value)) invalid();
  return value.toLowerCase();
}

function managerTransaction(db, context, run, write = true) {
  if (!isManager(context)) invalid('ACCESS_DENIED');
  return db.$transaction(async tx => {
    if (write) await lockStaffChanges(tx);
    if (!await lockOperator(tx, context)) invalid('ACCESS_DENIED');
    return run(tx);
  }, { isolationLevel: 'ReadCommitted' });
}

async function staffDirectory(tx, actorId) {
  const members = await tx.account.findMany({
    where: staffAccount, orderBy: [{ id: 'asc' }],
    select: { id: true, email: true, firstName: true, lastName: true, enabled: true, roles: { select: { role: true } } },
  });
  const now = new Date();
  const classes = await tx.classOccurrence.groupBy({
    by: ['instructorId'], where: { ...futureClasses(now), instructorId: { in: members.map(row => row.id) } }, _count: true,
  });
  const counts = new Map(classes.map(row => [row.instructorId, row._count]));
  const invitations = await tx.staffInvitation.findMany({ select: invitationFields, orderBy: [{ issuedAt: 'desc' }, { id: 'asc' }] });
  return { staff: members.map(member => ({
    ...member, roles: member.roles.map(({ role }) => role).sort(), self: member.id === actorId,
    futureClasses: counts.get(member.id) ?? 0,
  })).sort((a, b) => Number(b.self) - Number(a.self)), invitations: invitations.map(invitation => ({
    ...invitation, status: invitation.revokedAt ? 'REVOKED' : invitation.acceptedAt ? 'ACCEPTED'
      : invitation.expiresAt <= now ? 'EXPIRED' : 'PENDING',
  })) };
}

async function newInvitation(tx, email, role) {
  const existing = await tx.account.findUnique({ where: { email }, select: { roles: { where: { role } } } });
  if (existing?.roles.length) invalid('ROLE_ALREADY_ASSIGNED');
  const pending = await tx.staffInvitation.findFirst({ where: { email, role, tokenHash: { not: null } } });
  if (pending) invalid('INVITATION_PENDING');
  const { token, tokenHash, expiresAt } = issueSecret('INVITE');
  const invitation = await tx.staffInvitation.create({
    data: { email, role, tokenHash, expiresAt, issuedAt: new Date() }, select: invitationFields,
  });
  return { token, invitation };
}

async function pendingInvitation(tx, where) {
  const invitation = await tx.staffInvitation.findUnique({ where });
  if (!invitation?.tokenHash) invalid('LINK_UNAVAILABLE');
  return invitation;
}

async function usableInvitation(tx, digest) {
  const invitation = await pendingInvitation(tx, { tokenHash: digest });
  if (invitation.expiresAt <= new Date()) invalid('LINK_UNAVAILABLE');
  return invitation;
}

async function acceptInvitation(db, body, context) {
  const digest = tokenDigest(body.token);
  const initial = await usableInvitation(db, digest);
  const existing = await db.account.findUnique({ where: { email: initial.email }, select: { id: true } });
  // Validate and hash a new account outside the manager-wide critical section.
  let data;
  if (!existing) {
    const values = names(body);
    const password = checkedPassword(body);
    data = { ...values, passwordHash: await withCredentialSlot(() => hashPassword(password)) };
  }
  try {
    await db.$transaction(async tx => {
      await lockStaffChanges(tx);
      const invite = await usableInvitation(tx, digest);
      const target = await tx.account.findUnique({ where: { email: invite.email }, select: { id: true } });
      if (target) {
        if (!context || context.accountId !== target.id) invalid(context ? 'WRONG_INVITEE' : 'SESSION_REQUIRED');
        const account = await lockAccount(tx, target.id);
        if (!account?.enabled || account.verificationRequired) invalid('ACCOUNT_UNAVAILABLE');
        if (!await hasOwnSession(tx, context)) invalid('SESSION_REQUIRED');
        await tx.accountRole.createMany({ data: { accountId: target.id, role: invite.role }, skipDuplicates: true });
        await tx.account.update({ where: { id: target.id }, data: { staffManaged: true } });
      } else {
        if (!data) invalid('LINK_UNAVAILABLE');
        await tx.account.create({ data: { ...data, email: invite.email, emailVerifiedAt: new Date(),
          staffManaged: true, roles: { create: { role: invite.role } } } });
      }
      const acceptedAt = new Date();
      if (invite.expiresAt <= acceptedAt) invalid('LINK_UNAVAILABLE');
      await tx.staffInvitation.update({
        where: { id: invite.id }, data: { acceptedAt, tokenHash: null },
      });
    }, { isolationLevel: 'ReadCommitted' });
  } catch (error) {
    // Registration may create this account between the lookup and insert. Accept only with its session.
    if (error.code === 'P2002') invalid('SESSION_REQUIRED');
    throw error;
  }
}

async function manageStaff(tx, actorId, id, action, body) {
  const target = await lockAccount(tx, id);
  if (!target || !await tx.account.count({ where: { ...staffAccount, id } })) invalid('ACCOUNT_NOT_FOUND');
  const self = actorId === id;
  let role;
  if (action === 'revoke-role') {
    role = professionalRole(exact(body, ['role']).role);
    if (self && role === 'MANAGER') invalid('SELF_MANAGER_ROLE');
  } else if (action === 'disable') {
    const { confirmSelf } = exact(body, ['confirmSelf']);
    if (self && confirmSelf !== true) invalid();
  } else exact(body, []);

  if (target.enabled && !target.verificationRequired && (action === 'disable' || role === 'MANAGER')) {
    const hasManager = await tx.accountRole.findUnique({ where: { accountId_role: { accountId: id, role: 'MANAGER' } } });
    if (hasManager) {
      const remaining = await tx.account.count({
        where: { id: { not: id }, enabled: true, verificationRequired: false, roles: { some: { role: 'MANAGER' } } },
      });
      if (!remaining) invalid('LAST_MANAGER');
    }
  }

  if (role) {
    await tx.account.update({ where: { id }, data: { staffManaged: true } });
    await tx.accountRole.deleteMany({ where: { accountId: id, role } });
  } else if (action === 'disable' || action === 'enable') {
    await tx.account.update({ where: { id }, data: { enabled: action === 'enable', staffManaged: true } });
    if (action === 'disable') await tx.accountLink.deleteMany({ where: { accountId: id, kind: 'RESET_PASSWORD' } });
  }
}

export function staffRoutes(app, { db, csrf, authenticated, readSession, mail, origin, clearSession }) {
  const limitMail = mailRequests();
  function requireMail(email) {
    if (!mail.available) invalid('MAIL_UNAVAILABLE');
    if (!mail.allows(email)) invalid('EMAIL_NOT_ALLOWED');
  }
  async function sendInvitation({ token, invitation }) {
    requireMail(invitation.email);
    return mail.send({ to: invitation.email, subject: 'Invitație pentru personal · AMA Pilates',
      text: 'Ai primit o invitație pentru personal. Linkul expiră în 48 de ore.',
      link: accountLink(origin, '/accept-invitation', token),
    });
  }

  app.get('/api/staff', authenticated, accountRoute(async (_request, response) => {
    const context = response.locals.context;
    response.json(await managerTransaction(db, context, tx => staffDirectory(tx, context.accountId), false));
  }));

  app.post('/api/staff/invitations', authenticated, csrf, limitMail, accountRoute(async (request, response) => {
    const { email: value, role: assignedRole } = exact(request.body, ['email', 'role']);
    const email = normalizeEmail(value), role = professionalRole(assignedRole);
    if (!validEmail(email)) invalid();
    const result = await managerTransaction(db, response.locals.context, tx => {
      requireMail(email);
      return newInvitation(tx, email, role);
    });
    response.status(201).json({ ...result.invitation, deliveryAccepted: await sendInvitation(result) });
  }));

  for (const action of ['reissue', 'revoke']) {
    app.post('/api/staff/invitations/:id/' + action, authenticated, csrf,
      ...(action === 'reissue' ? [limitMail] : []), accountRoute(async (request, response) => {
        exact(request.body ?? {}, []);
        const id = identifier(request.params.id);
        const result = await managerTransaction(db, response.locals.context, async tx => {
          const invite = await pendingInvitation(tx, { id });
          if (action === 'revoke') {
            await tx.staffInvitation.update({ where: { id }, data: { revokedAt: new Date(), tokenHash: null } });
            return null;
          }
          requireMail(invite.email);
          const { token, tokenHash, expiresAt } = issueSecret('INVITE');
          const invitation = await tx.staffInvitation.update({ where: { id }, select: invitationFields,
            data: { tokenHash, expiresAt, issuedAt: new Date() } });
          return { token, invitation };
        });
        if (!result) return response.sendStatus(204);
        response.json({ ...result.invitation, deliveryAccepted: await sendInvitation(result) });
      }));
  }

  app.post('/api/staff/invitations/inspect', csrf, accountRoute(async (request, response) => {
    const digest = tokenDigest(exact(request.body, ['token']).token);
    const invite = await usableInvitation(db, digest);
    const target = await db.account.findUnique({ where: { email: invite.email }, select: { id: true, enabled: true, verificationRequired: true } });
    const context = await readSession(request);
    if (target && (!target.enabled || target.verificationRequired) && context?.accountId === target.id) invalid('ACCOUNT_UNAVAILABLE');
    response.json({ role: invite.role, expiresAt: invite.expiresAt,
      mode: !target ? 'NEW' : !context ? 'LOGIN' : context.accountId === target.id ? 'EXISTING' : 'WRONG_ACCOUNT' });
  }));

  app.post('/api/staff/invitations/accept', csrf, accountRoute(async (request, response) => {
    const body = exact(request.body, ['token', 'firstName', 'lastName', 'password', 'confirmation']);
    await acceptInvitation(db, body, await readSession(request));
    response.sendStatus(204);
  }));

  for (const action of ['revoke-role', 'disable', 'enable']) {
    app.post('/api/staff/:id/' + action, authenticated, csrf, accountRoute(async (request, response) => {
      const id = identifier(request.params.id), context = response.locals.context;
      await managerTransaction(db, context, tx => manageStaff(tx, context.accountId, id, action, request.body ?? {}));
      if (action === 'disable' && context.accountId === id) clearSession(response);
      response.sendStatus(204);
    }));
  }
}
