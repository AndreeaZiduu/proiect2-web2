import { randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../server/app.js';
import { hashPassword } from '../server/credentials.js';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { migrateTestDatabase } from './migrate.js';

const origin = 'http://localhost:3000';
const authSecret = randomBytes(32).toString('hex');
const password = randomBytes(16).toString('hex');
const newPassword = randomBytes(16).toString('hex');
const schema = 'p35_accounts_' + randomBytes(5).toString('hex');
const address = name => name + '@example.test';
const details = { firstName: 'Demo', lastName: 'Test', password, confirmation: password };
let db, api, sent, allowed, passwordHash;

beforeAll(async () => {
  db = new PrismaClient({ adapter: new PrismaPg({ connectionString: migrateTestDatabase(schema),
    options: '-c timezone=UTC -c search_path=' + schema }, { schema }) });
  passwordHash = await hashPassword(password);
}, 60000);

beforeEach(async () => {
  await db.$executeRaw`TRUNCATE "Account" CASCADE`;
  sent = [];
  allowed = new Set(['member', 'staff', 'case', 'existing', 'legacy', 'manager-a', 'manager-b'].map(address));
  api = request(createApp({ origin, authSecret, db, mail: {
    demoMode: true, available: true, allows: email => allowed.has(email),
    async send(message) { sent.push(message); return true; },
  } }));
});

afterAll(async () => {
  if (!db) return;
  await db.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
  await db.$disconnect();
});

async function post(path, body, session) {
  const csrf = await api.get('/api/csrf').expect(200);
  const cookie = csrf.headers['set-cookie'][0].split(';')[0];
  return api.post('/api' + path).set('Origin', origin).set('X-CSRF-Token', csrf.body.token)
    .set('Cookie', session ? cookie + '; ' + session : cookie).send(body);
}

async function login(email, pass = password, status = 200) {
  const result = await post('/login', { email, password: pass });
  expect(result.status).toBe(status);
  return result.headers['set-cookie']?.[0].split(';')[0];
}

function get(path, session) {
  const req = api.get('/api' + path);
  return session ? req.set('Cookie', session) : req;
}

function account(email, roles, data = {}) {
  return db.account.create({ data: { email, passwordHash, ...data, roles: { create: roles.map(role => ({ role })) } } });
}

function linkToken() {
  const link = new URL(sent.at(-1).link);
  expect(link.origin).toBe(origin);
  expect(link.search).toBe('');
  return new URLSearchParams(link.hash.slice(1)).get('token');
}

describe('verified identity', () => {
  it('creates one MEMBER for concurrent duplicate requests and keeps neutral responses for unauthorized addresses', async () => {
    const email = address('member');
    const answers = await Promise.all([post('/register', { ...details, email: email.toUpperCase() }),
      post('/register', { ...details, email }), post('/register', { ...details, email: address('other') })]);
    expect(answers.map(result => result.status)).toEqual([202, 202, 202]);
    expect(answers[0].body).toEqual(answers[2].body);
    expect(sent).toHaveLength(1);
    expect(await db.account.count()).toBe(1);
    await login(email, password, 401);
    const token = linkToken();
    expect((await post('/verify-email', { token })).status).toBe(204);
    expect((await post('/verify-email', { token })).status).toBe(409);
    const session = await login(email);
    expect((await get('/me/roles', session)).body).toEqual({ activeRole: 'MEMBER', roles: ['MEMBER'] });
    expect((await get('/me/profile', session)).body).toMatchObject({ firstName: 'Demo', lastName: 'Test', email });
  });

  it('reissues verification atomically and cancels other resets and all sessions on password change', async () => {
    const email = address('existing');
    expect((await post('/register', { ...details, email })).status).toBe(202);
    const old = linkToken();
    expect((await post('/resend-verification', { email })).status).toBe(202);
    const current = linkToken();
    expect((await post('/verify-email', { token: old })).status).toBe(409);
    expect((await post('/verify-email', { token: current })).status).toBe(204);
    const first = await login(email);
    const second = await login(email);
    expect((await post('/forgot-password', { email })).status).toBe(202);
    const reset = linkToken();
    const update = { currentPassword: password, password: newPassword, confirmation: newPassword };
    expect((await post('/me/profile/password', { ...update, currentPassword: newPassword }, first)).status).toBe(403);
    expect((await post('/me/profile/password', update, first)).status).toBe(204);
    await get('/me', first).expect(401);
    await get('/me', second).expect(401);
    expect((await post('/reset-password', { token: reset, password, confirmation: password })).status).toBe(409);
    await login(email, newPassword);
  });

  it('keeps existing users eligible, resets only once under load, and revokes existing sessions', async () => {
    const email = address('legacy');
    await account(email, ['MEMBER']);
    const session = await login(email);
    const unknown = await post('/forgot-password', { email: address('nobody') });
    const known = await post('/forgot-password', { email });
    expect(known.status).toBe(202);
    expect(known.body).toEqual(unknown.body);
    const reset = { token: linkToken(), password: newPassword, confirmation: newPassword };
    const results = await Promise.all([post('/reset-password', reset), post('/reset-password', reset)]);
    expect(results.map(result => result.status).sort()).toEqual([204, 409]);
    await get('/me', session).expect(401);
    await login(email, password, 401);
    await login(email, newPassword);
  });
});

describe('staff', () => {
  it('assigns professional roles only on acceptance and requires the identity of an existing account', async () => {
    const manager = await account(address('manager-a'), ['MANAGER']);
    const existing = await account(address('existing'), []);
    const wrong = await account(address('legacy'), ['MEMBER']);
    const adminSession = await login(manager.email);
    const memberSession = await login(wrong.email);
    await get('/staff', memberSession).expect(403);
    expect((await post('/staff/invitations', { email: existing.email, role: 'INSTRUCTOR' }, adminSession)).status).toBe(201);
    const token = linkToken();
    expect(await db.accountRole.count({ where: { accountId: existing.id } })).toBe(0);
    expect((await post('/staff/invitations/accept', { token }, memberSession)).status).toBe(403);
    expect((await post('/staff/invitations/accept', { token }, await login(existing.email))).status).toBe(204);
    expect(await db.accountRole.count({ where: { accountId: existing.id, role: 'INSTRUCTOR' } })).toBe(1);
    expect((await post('/staff/invitations', { email: address('staff'), role: 'RECEPTIONIST' }, adminSession)).status).toBe(201);
    expect((await post('/staff/invitations/accept', { ...details, token: linkToken() })).status).toBe(204);
    await login(address('staff'));
  });

  it('rejects an invitation that expires while acceptance waits for the account lock', async () => {
    const manager = await account(address('manager-a'), ['MANAGER']);
    const existing = await account(address('existing'), []);
    const adminSession = await login(manager.email);
    const invitedSession = await login(existing.email);
    const issued = await post('/staff/invitations', { email: existing.email, role: 'INSTRUCTOR' }, adminSession);
    expect(issued.status).toBe(201);
    const token = linkToken();
    const locked = Promise.withResolvers();
    const release = Promise.withResolvers();
    const holding = db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "Account" WHERE id = ${existing.id}::uuid FOR UPDATE`;
      const [{ pid }] = await tx.$queryRaw`SELECT pg_backend_pid() AS pid`;
      locked.resolve(pid);
      await release.promise;
    });
    let acceptance;
    try {
      const pid = await locked.promise;
      const expiresAt = new Date(issued.body.expiresAt);
      vi.setSystemTime(new Date(expiresAt.getTime() - 1));
      acceptance = post('/staff/invitations/accept', { token }, invitedSession).then(response => response);
      await expect.poll(async () => {
        const [result] = await db.$queryRaw`
          SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE ${pid}::int = ANY(pg_blocking_pids(pid))) AS blocked`;
        return result.blocked;
      }).toBe(true);
      vi.setSystemTime(expiresAt);
      release.resolve();
      const response = await acceptance;
      expect(response.status).toBe(409);
      expect(response.body.code).toBe('LINK_UNAVAILABLE');
      expect(await db.accountRole.count({ where: { accountId: existing.id } })).toBe(0);
      expect(await db.staffInvitation.findUnique({ where: { id: issued.body.id } })).toMatchObject({
        acceptedAt: null, tokenHash: expect.any(String),
      });
    } finally {
      release.resolve();
      try {
        await Promise.all([holding, acceptance]);
      } finally {
        vi.useRealTimers();
      }
    }
  });

  it('protects the last active manager during concurrent mixed mutations and invalidates a disabled session', async () => {
    const a = await account(address('manager-a'), ['MANAGER']);
    const b = await account(address('manager-b'), ['MANAGER', 'MEMBER']);
    const aSession = await login(a.email);
    const bSession = await login(b.email);
    expect((await post('/me/active-role', { role: 'MANAGER' }, bSession)).status).toBe(200);
    expect((await post('/staff/' + a.id + '/revoke-role', { role: 'MANAGER' }, aSession)).status).toBe(409);
  expect((await post('/staff/' + a.id.toUpperCase() + '/revoke-role', { role: 'MANAGER' }, aSession)).status).toBe(409);
    const results = await Promise.all([post('/staff/' + b.id + '/disable', {}, aSession),
      post('/staff/' + a.id + '/revoke-role', { role: 'MANAGER' }, bSession)]);
    expect(results.filter(result => result.status === 204)).toHaveLength(1);
    expect(results.map(result => result.status).every(status => [204, 403, 409].includes(status))).toBe(true);
    const active = await db.account.findMany({ where: { enabled: true, roles: { some: { role: 'MANAGER' } } } });
    expect(active).toHaveLength(1);
    const isA = active[0].id === a.id;
    const winner = isA ? a : b;
    const winnerSession = isA ? aSession : bSession;
    expect((await post('/staff/' + winner.id + '/disable', { confirmSelf: true }, winnerSession)).status).toBe(409);
    if (isA) {
      await get('/me', bSession).expect(401);
      expect((await post('/staff/' + b.id + '/enable', {}, aSession)).status).toBe(204);
      await get('/me', bSession).expect(401);
    }
    expect(await db.accountRole.count({ where: { accountId: b.id, role: 'MEMBER' } })).toBe(1);
  });
});

it('claims notification emails persistently across job instances and skips stale reminders and unauthorized offers', async () => {
  const { runAccountNotificationJob } = await import('../server/account-notifications.js');
  const { runExpiryReminderJob } = await import('../server/expiry-reminders.js');
  const { runWaitlistJob } = await import('../server/waitlist.js');
  const { activateSubscription } = await import('../server/subscriptions.js');
  const now = new Date('2027-01-02T10:00:00Z');
  const member = await account(address('member'), ['MEMBER']);
  const other = await account(address('not-allowed'), ['MEMBER']);
  const instructor = await account(address('staff'), ['INSTRUCTOR']);
  const service = await db.service.create({ data: { name: 'Pilates demo', type: 'GROUP', durationMinutes: 50 } });
  const room = await db.room.create({ data: { name: 'Sala demo' } });
  const occurrence = await db.classOccurrence.create({ data: {
    roomId: room.id, serviceId: service.id, instructorId: instructor.id, capacity: 4, durationMinutes: 50,
    startsAt: new Date('2027-01-02T11:00:00Z'), endsAt: new Date('2027-01-02T11:50:00Z'),
  } });
  const plan = await db.subscriptionPlan.create({ data: {
    serviceId: service.id, name: 'Plan demo', type: 'UNLIMITED', price: 100, source: 'NOR',
    currency: 'RON', validityUnit: 'DAY', validityValue: 4, freezeEligible: true,
  } });
  const valid = await activateSubscription(db, member.id, plan.id, new Date('2027-01-01T10:00:00Z'));
  await activateSubscription(db, other.id, plan.id, now);
  await db.waitlistEntry.createMany({ data: [member.id, other.id].map(memberId => ({
    occurrenceId: occurrence.id, memberId, signupKey: randomUUID(), signedUpAt: now,
  })) });
  const queue = { queueEmail: true };
  expect(await runWaitlistJob(db, () => now, queue)).toBe(2);
  expect(await runExpiryReminderJob(db, now, queue)).toBe(1);
  // A reminder made stale by a later subscription change must be discarded.
  await db.expiryReminder.create({ data: {
    subscriptionId: valid.id, effectiveExpiry: new Date('2027-01-03'), leadDays: 1, generatedAt: now, emailPending: true,
  } });
  const jobs = () => ({
    origin, mail: { available: true, allows: email => allowed.has(email),
      async send(message) { sent.push(message); return false; } },
  });
  await Promise.all([runAccountNotificationJob(db, jobs(), () => now), runAccountNotificationJob(db, jobs(), () => now)]);
  await runAccountNotificationJob(db, jobs(), () => now);
  expect(sent.map(message => message.to)).toEqual([member.email, member.email]);
  expect(sent.map(message => message.subject).sort()).toEqual(['Abonamentul expiră · AMA Pilates', 'Loc disponibil · AMA Pilates']);
  expect(await db.waitlistEntry.count({ where: { status: 'OFFERED' } })).toBe(2);
  expect(await db.expiryReminder.count()).toBe(2);
});

it('stores hashes only and rejects expired verification and reset links', async () => {
  const { hashToken } = await import('../server/authorization.js');
  const email = address('member');
  expect((await post('/register', { ...details, email })).status).toBe(202);
  const verification = linkToken();
  const link = await db.accountLink.findFirstOrThrow();
  expect(link.tokenHash).toBe(hashToken(verification));
  expect(link.expiresAt.getTime() - Date.now()).toBeGreaterThan(59 * 60_000);
  await db.accountLink.updateMany({ data: { expiresAt: new Date(0) } });
  expect((await post('/verify-email', { token: verification })).status).toBe(409);
  expect((await post('/resend-verification', { email })).status).toBe(202);
  expect((await post('/verify-email', { token: linkToken() })).status).toBe(204);
  expect((await post('/forgot-password', { email })).status).toBe(202);
  const reset = linkToken();
  const request = await db.accountLink.findFirstOrThrow();
  expect(request.tokenHash).toBe(hashToken(reset));
  expect(request.expiresAt.getTime() - Date.now()).toBeGreaterThan(29 * 60_000);
  await db.accountLink.updateMany({ data: { expiresAt: new Date(0) } });
  expect((await post('/reset-password', { token: reset, password: newPassword, confirmation: newPassword })).status).toBe(409);
  await login(email);
});

it('rotates an invitation token, allows revocation, and leaves the target role unchanged', async () => {
  const manager = await account(address('manager-a'), ['MANAGER']);
  const session = await login(manager.email);
  const { body: invite, status } = await post('/staff/invitations', { email: address('staff'), role: 'MANAGER' }, session);
  expect(status).toBe(201);
  const original = linkToken();
  expect(new Date(invite.expiresAt).getTime() - new Date(invite.issuedAt).getTime()).toBeCloseTo(48 * 60 * 60_000, -3);
  expect((await post('/staff/invitations/' + invite.id + '/reissue', {}, session)).status).toBe(200);
  const replacement = linkToken();
  expect(replacement).not.toBe(original);
  expect((await post('/staff/invitations/accept', { ...details, token: original })).status).toBe(409);
  expect((await post('/staff/invitations/' + invite.id + '/revoke', {}, session)).status).toBe(204);
  expect((await post('/staff/invitations/accept', { ...details, token: replacement })).status).toBe(409);
  expect(await db.account.findUnique({ where: { email: address('staff') } })).toBeNull();
});

it('warns about future classes and bars new allocations without cancelling classes after instructor revocation', async () => {
  const manager = await account(address('manager-a'), ['MANAGER']);
  const instructor = await account(address('staff'), ['INSTRUCTOR', 'MEMBER'], { firstName: 'Demo', lastName: 'Instructor' });
  const session = await login(manager.email);
  const instructorSession = await login(instructor.email);
  const service = await db.service.create({ data: { name: 'Pilates demo', type: 'GROUP', durationMinutes: 50 } });
  const room = await db.room.create({ data: { name: 'Sala de realocare' } });
  const startsAt = new Date(Date.now() + 86400000);
  const row = await db.classOccurrence.create({ data: {
    roomId: room.id, serviceId: service.id, instructorId: instructor.id, capacity: 4, durationMinutes: 50,
    startsAt, endsAt: new Date(startsAt.getTime() + 50 * 60_000),
  } });
  const reservation = await db.reservation.create({ data: {
    occurrenceId: row.id, memberId: instructor.id, createdById: manager.id, operationKey: randomUUID(), createdAt: new Date(),
  } });
  expect((await post('/me/active-role', { role: 'INSTRUCTOR' }, instructorSession)).status).toBe(200);
  const roster = await get('/classes/' + row.id + '/attendance', instructorSession).expect(200);
  expect(roster.body.reservations[0]).toMatchObject({ firstName: 'Demo', lastName: 'Instructor' });
  const managerRoster = await get('/classes/' + row.id + '/attendance', session).expect(200);
  expect(managerRoster.body.reservations[0]).not.toHaveProperty('firstName');
  const before = await get('/staff', session).expect(200);
  expect(before.body.staff.find(item => item.id === instructor.id).futureClasses).toBe(1);
  expect((await post('/staff/' + instructor.id + '/revoke-role', { role: 'INSTRUCTOR' }, session)).status).toBe(204);
  const options = await get('/schedule-options', session).expect(200);
  expect(options.body.instructors).not.toContainEqual(expect.objectContaining({ id: instructor.id }));
  expect(await db.classOccurrence.findUnique({ where: { id: row.id } })).toMatchObject({
    cancelledAt: null, instructorId: instructor.id,
  });
  expect(await db.reservation.findUnique({ where: { id: reservation.id } })).toMatchObject({ cancelledAt: null });
  const roles = await get('/me/roles', instructorSession).expect(200);
  expect(roles.body.roles).toEqual(['MEMBER']);
});

it('allows confirmed self-disable only when another manager remains active', async () => {
  const manager = await account(address('manager-a'), ['MANAGER']);
  const other = await account(address('manager-b'), ['MANAGER']);
  const session = await login(manager.email);
  const path = '/staff/' + manager.id + '/disable';
  expect((await post(path, {}, session)).status).toBe(400);
  expect((await post('/staff/' + manager.id.toUpperCase() + '/disable', {}, session)).status).toBe(400);
  expect((await post(path, { confirmSelf: true }, session)).status).toBe(204);
  await get('/me', session).expect(401);
  await login(other.email);
});
