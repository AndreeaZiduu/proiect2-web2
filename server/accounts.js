import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { hashToken } from './authorization.js';
import { accountLink, normalizeEmail } from './account-mail.js';
import { checkedPassword, exact, hasOwnSession, invalid, issueSecret, lockAccount, names,
  professionalRoles, tokenDigest } from './account-access.js';
import { hashPassword, validCredentials, validEmail, verifyPassword, withCredentialSlot } from './credentials.js';

export const accountErrors = {
  INVALID_ACCOUNT_REQUEST: [400, 'Verifică datele și încearcă din nou.'],
  INVALID_PASSWORD: [400, 'Introdu aceeași parolă în ambele câmpuri, cu minimum 12 caractere.'],
  SESSION_REQUIRED: [401, 'Autentifică-te pentru a continua.'],
  ACCESS_DENIED: [403, 'Nu ai acces la această operațiune.'],
  WRONG_PASSWORD: [403, 'Parola curentă este incorectă.'],
  WRONG_INVITEE: [403, 'Autentifică-te cu adresa la care ai primit invitația.'],
  ACCOUNT_NOT_FOUND: [404, 'Contul nu a fost găsit.'],
  LINK_UNAVAILABLE: [409, 'Linkul a expirat, a fost folosit sau nu mai este disponibil.'],
  ACCOUNT_UNAVAILABLE: [409, 'Contul trebuie să fie activ și adresa confirmată pentru această operațiune.'],
  LAST_MANAGER: [409, 'Studioul trebuie să păstreze cel puțin un manager activ.'],
  SELF_MANAGER_ROLE: [409, 'Nu îți poți retrage propriul rol de manager.'],
  ROLE_ALREADY_ASSIGNED: [409, 'Contul are deja acest rol.'],
  INVITATION_PENDING: [409, 'Există deja o invitație pentru acest rol. O poți retrimite.'],
  EMAIL_NOT_ALLOWED: [422, 'Folosește o adresă de test autorizată.'],
  CREDENTIALS_BUSY: [429, 'Serviciul este ocupat. Încearcă din nou.'],
  MAIL_UNAVAILABLE: [503, 'Nu am putut confirma trimiterea. Verifică starea înainte de a retrimite.'],
};

export function accountRoute(run) {
  return async (request, response, next) => {
    try {
      await run(request, response);
    } catch (error) {
      if (!Object.hasOwn(accountErrors, error.message)) return next(error);
      const [status, message] = accountErrors[error.message];
      response.status(status).json({ code: error.message, error: message });
    }
  };
}

export function mailRequests(options) {
  return rateLimit({
    windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false,
    message: { code: 'MAIL_RATE_LIMIT', error: 'Ai trimis prea multe cereri. Încearcă mai târziu.' },
    ...options,
  });
}

const accountIdentity = { email: true, firstName: true, lastName: true };
const channel = {
  VERIFY_EMAIL: { path: '/verify-email', subject: 'Confirmă adresa · AMA Pilates',
    text: 'Confirmă adresa în următoarele 60 de minute.' },
  RESET_PASSWORD: { path: '/reset-password', subject: 'Resetează parola · AMA Pilates',
    text: 'Poți reseta parola în următoarele 30 de minute.' },
};

function readEmail(value) {
  const email = normalizeEmail(value);
  if (!validEmail(email)) invalid();
  return email;
}

async function replaceLink(tx, accountId, kind) {
  const { token, tokenHash, expiresAt } = issueSecret(kind);
  await tx.accountLink.upsert({
    where: { accountId_kind: { accountId, kind } },
    create: { accountId, kind, tokenHash, expiresAt },
    update: { tokenHash, expiresAt },
  });
  return token;
}

async function registeredAccount(db, email, details, passwordHash) {
  try {
    return await db.$transaction(async tx => {
      const account = await tx.account.create({ data: {
        ...details, email, passwordHash, verificationRequired: true, roles: { create: { role: 'MEMBER' } },
      } });
      return replaceLink(tx, account.id, 'VERIFY_EMAIL');
    });
  } catch (error) {
    if (error.code === 'P2002') return null;
    throw error;
  }
}

async function reissue(db, email, kind) {
  return db.$transaction(async tx => {
    const id = (await tx.account.findUnique({ where: { email }, select: { id: true } }))?.id;
    if (!id) return null;
    const account = await lockAccount(tx, id);
    if (!account?.enabled || account.verificationRequired !== (kind === 'VERIFY_EMAIL')) return null;
    return replaceLink(tx, account.id, kind);
  });
}

async function validAccountLink(tx, digest, kind) {
  const found = await tx.accountLink.findUnique({ where: { tokenHash: digest } });
  if (!found || found.kind !== kind || found.expiresAt <= new Date()) invalid('LINK_UNAVAILABLE');
  const account = await lockAccount(tx, found.accountId);
  const current = await tx.accountLink.findUnique({ where: { tokenHash: digest } });
  if (!account?.enabled || !current || current.expiresAt <= new Date() ||
      account.verificationRequired !== (kind === 'VERIFY_EMAIL')) invalid('LINK_UNAVAILABLE');
  return account;
}

async function replacePassword(tx, id, passwordHash) {
  await tx.account.update({ where: { id }, data: { passwordHash } });
  await tx.accountLink.deleteMany({ where: { accountId: id, kind: 'RESET_PASSWORD' } });
  await tx.session.deleteMany({ where: { accountId: id } });
}

async function profileWrite(db, context, run) {
  return db.$transaction(async tx => {
    const account = await lockAccount(tx, context.accountId);
    if (!account?.enabled || account.verificationRequired || !await hasOwnSession(tx, context)) invalid('SESSION_REQUIRED');
    return run(tx, account);
  });
}

export function accountRoutes(app, { db, csrf, authenticated, mail, origin, clearSession }) {
  const limitMail = mailRequests();
  const limitAddress = mailRequests({
    limit: 6, keyGenerator: request => {
      const email = normalizeEmail(request.body?.email);
      return validEmail(email) ? hashToken(email) : ipKeyGenerator(request.ip);
    }, validate: { ip: false },
  });
  const accepted = response => response.status(202).json({ accepted: true });
  const allowMail = email => mail.available && mail.allows(email);
  const sendLink = (email, token, kind) => {
    if (!token || !allowMail(email)) return;
    const { path, subject, text } = channel[kind];
    // A public response must not wait for the provider only when an account exists.
    void Promise.resolve().then(() => mail.send({ to: email, subject, text, link: accountLink(origin, path, token) }))
      .catch(() => {});
  };

  app.get('/api/account-options', (_request, response) => response.json({ demoMode: mail.demoMode }));
  app.post('/api/register', csrf, limitMail, limitAddress, accountRoute(async (request, response) => {
    const body = exact(request.body, ['firstName', 'lastName', 'email', 'password', 'confirmation']);
    const email = readEmail(body.email);
    const details = names(body);
    const password = checkedPassword(body);
    if (mail.available) {
      // Apply the same password work to eligible, duplicate and excluded addresses.
      const passwordHash = await withCredentialSlot(() => hashPassword(password));
      if (!mail.demoMode || mail.allows(email)) {
        const token = await registeredAccount(db, email, details, passwordHash);
        sendLink(email, token, 'VERIFY_EMAIL');
      }
    }
    accepted(response);
  }));

  for (const [path, kind] of [['resend-verification', 'VERIFY_EMAIL'], ['forgot-password', 'RESET_PASSWORD']]) {
    app.post('/api/' + path, csrf, limitMail, limitAddress, accountRoute(async (request, response) => {
      const email = readEmail(exact(request.body, ['email']).email);
      if (allowMail(email)) sendLink(email, await reissue(db, email, kind), kind);
      accepted(response);
    }));
  }

  app.post('/api/verify-email', csrf, accountRoute(async (request, response) => {
    const digest = tokenDigest(exact(request.body, ['token']).token);
    await db.$transaction(async tx => {
      const account = await validAccountLink(tx, digest, 'VERIFY_EMAIL');
      await tx.account.update({ where: { id: account.id }, data: { verificationRequired: false, emailVerifiedAt: new Date() } });
      await tx.accountLink.delete({ where: { tokenHash: digest } });
    });
    response.sendStatus(204);
  }));

  app.post('/api/reset-password', csrf, accountRoute(async (request, response) => {
    const body = exact(request.body, ['token', 'password', 'confirmation']);
    const digest = tokenDigest(body.token);
    const password = checkedPassword(body);
    const found = await db.accountLink.findUnique({ where: { tokenHash: digest } });
    if (found?.kind !== 'RESET_PASSWORD' || found.expiresAt <= new Date()) invalid('LINK_UNAVAILABLE');
    const passwordHash = await withCredentialSlot(() => hashPassword(password));
    await db.$transaction(async tx => {
      const account = await validAccountLink(tx, digest, 'RESET_PASSWORD');
      await replacePassword(tx, account.id, passwordHash);
    });
    // The requester may hold a session for a different account. Revocation is server-side.
    response.sendStatus(204);
  }));

  app.get('/api/me/profile', authenticated, accountRoute(async (_request, response) => {
    const context = response.locals.context;
    const profile = await db.account.findUnique({ where: { id: context.accountId }, select: accountIdentity });
    if (!profile) invalid('SESSION_REQUIRED');
    response.json({ ...profile, roles: context.roles, activeRole: context.activeRole });
  }));

  app.post('/api/me/profile', authenticated, csrf, accountRoute(async (request, response) => {
    const values = names(exact(request.body, ['firstName', 'lastName']));
    await profileWrite(db, response.locals.context, (tx, account) => tx.account.update({ where: { id: account.id }, data: values }));
    response.sendStatus(204);
  }));

  app.post('/api/me/profile/password', authenticated, csrf, accountRoute(async (request, response) => {
    const body = exact(request.body, ['currentPassword', 'password', 'confirmation']);
    const password = checkedPassword(body);
    if (!validCredentials(response.locals.context.email, body.currentPassword)) invalid('WRONG_PASSWORD');
    await withCredentialSlot(() => profileWrite(db, response.locals.context, async (tx, account) => {
      if (!await verifyPassword(body.currentPassword, account.passwordHash)) invalid('WRONG_PASSWORD');
      await replacePassword(tx, account.id, await hashPassword(password));
    }));
    clearSession(response);
    response.sendStatus(204);
  }));

  app.post('/api/me/profile/member', authenticated, csrf, accountRoute(async (request, response) => {
    exact(request.body ?? {}, []);
    await profileWrite(db, response.locals.context, async (tx, account) => {
      const assigned = await tx.accountRole.findMany({ where: { accountId: account.id }, select: { role: true } });
      if (!assigned.some(({ role }) => professionalRoles.includes(role))) invalid('ACCESS_DENIED');
      await tx.accountRole.createMany({ data: { accountId: account.id, role: 'MEMBER' }, skipDuplicates: true });
    });
    response.sendStatus(204);
  }));
}
