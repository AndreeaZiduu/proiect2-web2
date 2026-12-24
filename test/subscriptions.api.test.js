import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createApp } from '../server/app.js';
import { hashToken } from '../server/authorization.js';
import { connectDatabase } from '../server/database.js';
import { calculateOriginalExpiry, studioDate } from '../server/subscriptions.js';
import { migrateTestDatabase } from './migrate.js';

const origin = 'http://localhost:3000';
const authSecret = randomBytes(32).toString('hex');
const client = db => request(createApp({ db, origin, authSecret }));
// The API commits purchases across connections. Keep its catalog private even
// while other suites seed and count all NOR products in the default schema.
const schema = 'api_' + randomUUID().replaceAll('-', '');
const serviceId = randomUUID();
const planId = randomUUID();
const single = randomUUID();
const academic = randomUUID();
const mine = '/api/me/subscriptions';
const path = id => '/api/members/' + id + '/subscriptions';
let sharedUrl, db, api, csrf, manager, desk, member, other, instructor;

async function session(activeRole, roles = [activeRole], expiresAt = new Date(Date.now() + 600000)) {
  const id = randomUUID();
  const token = randomBytes(32).toString('hex');
  await db.account.create({ data: {
    id, email: id + '@example.test', passwordHash: 'disabled',
    roles: { create: roles.map(role => ({ role })) },
    sessions: { create: { activeRole, expiresAt, tokenHash: hashToken(token) } },
  } });
  return { id, cookie: '__Host-p35-session=' + token };
}

beforeAll(async () => {
  sharedUrl = migrateTestDatabase();
  const connectionString = migrateTestDatabase(schema);
  // Prisma qualifies generated queries. Raw SQL also needs the same search path.
  const adapter = new PrismaPg({ connectionString, options: '-c timezone=UTC -c search_path=' + schema }, { schema });
  db = new PrismaClient({ adapter });
  api = client(db);
  csrf = await api.get('/api/csrf').expect(200);
  manager = await session('MANAGER');
  desk = await session('RECEPTIONIST');
  member = await session('MEMBER');
  other = await session('MEMBER');
  instructor = await session('INSTRUCTOR', ['INSTRUCTOR', 'MANAGER']);
  const terms = { type: 'PACKAGE', source: 'NOR', currency: 'RON', price: 270, sessionLimit: 4,
    validityUnit: 'MONTH', validityValue: 1 };
  await db.service.create({ data: {
    id: serviceId, name: 'Group', type: 'GROUP', durationMinutes: 50,
    plans: { create: [
      { ...terms, id: planId, name: 'Four' },
      { ...terms, id: single, name: 'One', sessionLimit: 1, validityUnit: null, validityValue: null },
      { ...terms, id: academic, name: 'Academic', source: 'ACADEMIC', type: 'UNLIMITED', sessionLimit: null },
    ] },
  } });
}, 30000);

afterAll(async () => {
  if (!db) return;
  try {
    // The identifier is generated locally from a UUID, never from user input.
    await db.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
  } finally {
    await db.$disconnect();
  }
});

const fullPayment = { amount: '270.00', currency: 'RON' };

function post(actor, id = member.id, key = randomUUID(), app = api) {
  return app.post(path(id)).set('Cookie', actor.cookie + '; ' + csrf.headers['set-cookie'][0].split(';')[0])
    .set('Origin', origin).set('X-CSRF-Token', csrf.body.token).set('Idempotency-Key', key);
}

it('only exposes public terms, including pending NOR products', async () => {
  const { body } = await api.get('/api/catalog').expect(200);
  const service = body.services.find(s => s.id === serviceId);
  expect(service).toEqual({ id: serviceId, name: 'Group', type: 'GROUP', durationMinutes: 50,
    plans: expect.any(Array) });
  expect(service.plans).toHaveLength(2);
  expect(service.plans.find(p => p.id === planId)).toEqual({ id: planId, name: 'Four',
    type: 'PACKAGE', price: '270.00', currency: 'RON', sessionLimit: 4, validityUnit: 'MONTH',
    validityValue: 1, canActivate: true });
  expect(service.plans).toContainEqual(expect.objectContaining({ id: single, canActivate: false }));
  expect(JSON.stringify(body)).not.toContain(academic);
});

it('requires a current session and correct active role before looking up targets', async () => {
  await api.get(mine).expect(401);
  await api.post(path(member.id)).expect(401);
  const expired = await session('MEMBER', ['MEMBER'], new Date(0));
  await api.get(mine).set('Cookie', expired.cookie).expect(401);
  for (const actor of [member, instructor, await session(null, ['MANAGER', 'MEMBER'])]) {
    await api.get(path(other.id)).set('Cookie', actor.cookie).expect(403);
    await post(actor, randomUUID()).send({ planId, payment: fullPayment }).expect(403);
  }
  for (const actor of [desk, instructor, manager]) await api.get(mine).set('Cookie', actor.cookie).expect(403);
});

it('checks origin, CSRF, UUIDs, size and strict fields before writing', async () => {
  await post(manager).unset('Origin').send({ planId, payment: fullPayment }).expect(403);
  await post(manager).unset('X-CSRF-Token').send({ planId, payment: fullPayment }).expect(403);
  await post(manager, 'bad').send({ planId, payment: fullPayment }).expect(400);
  await post(manager, member.id, 'bad').send({ planId, payment: fullPayment }).expect(400);
  await post(manager).send({ planId: 'x'.repeat(5000) }).expect(413);
  for (const data of [{}, { planId: [planId] }, { planId, price: 1 }, { planId, startDate: '2000-01-01' }]) {
    await post(manager).send(data).expect(400);
  }
  await post(manager, randomUUID()).send({ planId, payment: fullPayment }).expect(404);
  await post(manager).send({ planId: randomUUID(), payment: fullPayment }).expect(404);
  await post(manager, instructor.id).send({ planId, payment: fullPayment }).expect(409);
  await post(manager).send({ planId: single, payment: fullPayment }).expect(409);
  expect(await db.subscription.count({ where: { accountId: member.id } })).toBe(0);
});

it('deduplicates concurrent retries but accepts a second purchase', async () => {
  const key = randomUUID();
  const buy = () => post(desk, member.id, key).send({ planId, payment: fullPayment });
  const [a, b] = await Promise.all([buy(), buy()]);
  expect(a.status).toBe(201);
  expect(b.status).toBe(201);
  expect(await db.subscription.count({ where: { accountId: member.id } })).toBe(1);
  expect(b.body).toEqual(a.body);
  expect(a.body.subscription).toMatchObject({ planId, purchasePrice: '270.00', initialSessionLimit: 4,
    startDate: studioDate(new Date()), state: 'ACTIVE' });
  await post(desk, other.id, key).send({ planId, payment: fullPayment }).expect(409);
  await post(desk, member.id, key).send({ planId: academic, payment: fullPayment }).expect(409);
  await post(desk).send({ planId, payment: fullPayment }).expect(201);
  expect(await db.subscription.count({ where: { accountId: member.id } })).toBe(2);
});

it('supports academic activation and isolates member histories', async () => {
  const owner = await session('MEMBER');
  const { body } = await post(manager, owner.id).send({ planId: academic, payment: fullPayment }).expect(201);
  expect(body.subscription.initialSessionLimit).toBeNull();
  const result = await api.get(mine).set('Cookie', owner.cookie).expect('Cache-Control', 'no-store').expect(200);
  expect(result.body).toEqual({ asOf: studioDate(new Date()), subscriptions: [body.subscription] });
  for (const field of ['accountId', 'email', 'history', 'passwordHash']) expect(body.subscription).not.toHaveProperty(field);
  for (const actor of [desk, manager]) {
    await api.get(path(owner.id)).set('Cookie', actor.cookie).expect(200, result.body);
    await api.get(path(randomUUID())).set('Cookie', actor.cookie).expect(404);
  }
  await api.get(mine + '?memberId=' + owner.id).set('Cookie', other.cookie).expect(400);
  expect((await api.get(mine).set('Cookie', other.cookie).expect(200)).body.subscriptions).toEqual([]);
});

it('rechecks a revoked grant before inserting', async () => {
  const actor = await session('MANAGER');
  const guarded = client({ $queryRaw: db.$queryRaw.bind(db), $transaction: async fn => {
    await db.accountRole.deleteMany({ where: { accountId: actor.id } });
    return db.$transaction(fn);
  } });
  await post(actor, other.id, randomUUID(), guarded).send({ planId, payment: fullPayment }).expect(403);
  expect(await db.subscription.count({ where: { accountId: other.id } })).toBe(0);
});

it('rejects a replay after the member is disabled', async () => {
  const owner = await session('MEMBER');
  const key = randomUUID();
  await post(manager, owner.id, key).send({ planId, payment: fullPayment }).expect(201);
  await db.account.update({ where: { id: owner.id }, data: { enabled: false } });
  await post(manager, owner.id, key).send({ planId, payment: fullPayment }).expect(409);
  await api.get(path(owner.id)).set('Cookie', manager.cookie).expect(409);
});

it('rejects missing and malformed keys without creating a purchase', async () => {
  const owner = await session('MEMBER');
  await post(manager, owner.id).unset('Idempotency-Key').send({ planId, payment: fullPayment }).expect(400);
  for (const key of ['', 'invalid', randomUUID() + ',' + randomUUID()]) {
    await post(manager, owner.id, key).send({ planId, payment: fullPayment }).expect(400);
  }
  expect(await db.subscription.count({ where: { accountId: owner.id } })).toBe(0);
});

it('returns legacy and frozen history without private freeze metadata', async () => {
  const owner = await session('MEMBER');
  const data = { accountId: owner.id, planId, startDate: new Date('2000-01-01') };
  await db.subscription.create({ data: { ...data, originalExpiryDate: new Date('2000-02-01') } });
  await db.subscription.create({ data: { ...data, startDate: new Date('2020-01-01'),
    originalExpiryDate: new Date('2050-01-01'), freezes: { create: { startDate: new Date('2021-01-01'),
      endExclusive: new Date('2040-01-01'), createdById: manager.id, reason: 'private' } } } });
  const { body } = await api.get(mine).set('Cookie', owner.cookie).expect(200);
  expect(body.subscriptions).toMatchObject([{ state: 'FROZEN', purchasePrice: null },
    { state: 'EXPIRED', serviceId: null }]);
  expect(JSON.stringify(body)).not.toContain('private');
  expect(JSON.stringify(body)).not.toContain(manager.id);
});

it('returns an empty public catalog when no NOR plans are available', async () => {
  const rollback = new Error('rollback catalog fixture');
  await expect(db.$transaction(async tx => {
    await tx.subscriptionPlan.updateMany({ where: { source: 'NOR' }, data: { source: null } });
    await client(tx).get('/api/catalog').expect(200, { services: [] });
    throw rollback;
  })).rejects.toBe(rollback);
});

it('isolates retry keys by operator and never gives a member a staff receipt', async () => {
  const key = randomUUID();
  const first = await session('MEMBER');
  const second = await session('MEMBER');
  const a = await post(manager, first.id, key).send({ planId, payment: fullPayment }).expect(201);
  const b = await post(desk, second.id, key).send({ planId, payment: fullPayment }).expect(201);
  expect(b.body.subscription.id).not.toBe(a.body.subscription.id);
  await post(manager, first.id, key.toUpperCase()).send({ planId, payment: fullPayment }).expect(201, a.body);
  const denied = await post(second, first.id, key).send({ planId, payment: fullPayment }).expect(403);
  expect(denied.body).not.toHaveProperty('subscription');
  expect(await db.subscription.count({ where: { accountId: first.id } })).toBe(1);
});

it('commits only one of two concurrent operations sharing an operator key', async () => {
  const owner = await session('MEMBER');
  const key = randomUUID();
  const results = await Promise.all([planId, academic].map(id =>
    post(manager, owner.id, key).send({ planId: id, payment: fullPayment })));
  expect(results.map(r => r.status).sort()).toEqual([201, 409]);
  expect(results.find(r => r.status === 409).body).not.toHaveProperty('subscription');
  expect(await db.subscription.count({ where: { accountId: owner.id } })).toBe(1);
});

it('keeps API fixtures invisible to parallel catalog readers in the shared test schema', async () => {
  const reader = connectDatabase(sharedUrl);
  try {
    const where = { source: 'NOR', id: { in: [planId, single] } };
    expect(await db.subscriptionPlan.count({ where })).toBe(2);
    expect(await reader.subscriptionPlan.count({ where })).toBe(0);
  } finally {
    await reader.$disconnect();
  }
});

const freezePath = id => '/api/subscriptions/' + id + '/freezes';
const ownHistory = id => mine + '/' + id + '/freezes';
const staffHistory = (owner, id) => path(owner.id) + '/' + id + '/freezes';
const dates = (startDate, endExclusive) => ({ startDate, endExclusive });
const four = dates('2090-01-02', '2090-01-06');
const ten = dates('2090-01-02', '2090-01-12');
const long = dates('2090-01-02', '2090-02-11');
const exception = { overrideAnnualLimit: true, reason: 'Derogare individuală' };

async function purchase(owner, start = '2090-01-01', eligible = true, credits = 4) {
  const { activateSubscription } = await import('../server/subscriptions.js');
  const plan = await db.subscriptionPlan.create({ data: {
    name: 'Policy', serviceId, source: 'ACADEMIC', type: 'PACKAGE', sessionLimit: credits,
    price: 250, currency: 'RON', validityUnit: 'MONTH', validityValue: 1, freezeEligible: eligible,
  } });
  // D-041 excludes one-off bookings from activation. Exercise the original
  // freeze and last-credit cases against a pre-existing one-credit snapshot.
  if (credits === 1) {
    return db.subscription.create({ data: {
      accountId: owner.id, planId: plan.id, startDate: new Date(start),
      originalExpiryDate: new Date(calculateOriginalExpiry(start, plan.validityValue, plan.validityUnit)),
      serviceId, serviceType: 'GROUP', durationMinutes: 50, planType: plan.type,
      initialSessionLimit: credits, freezeEligible: eligible, purchasePrice: plan.price, currency: plan.currency,
    } });
  }
  return activateSubscription(db, owner.id, plan.id, new Date(start + 'T12:00:00Z'));
}

function freeze(actor, id, key = randomUUID(), app = api) {
  return app.post(freezePath(id)).set('Cookie', actor.cookie + '; ' + csrf.headers['set-cookie'][0].split(';')[0])
    .set('Origin', origin).set('X-CSRF-Token', csrf.body.token).set('Idempotency-Key', key);
}

it('enforces four days, adjacency, overlap and the purchased eligibility snapshot', async () => {
  const owner = await session('MEMBER');
  const { id, planId } = await purchase(owner);
  await db.subscriptionPlan.update({ where: { id: planId }, data: { freezeEligible: false } });
  await freeze(owner, id).send({ ...four, endExclusive: '2090-01-05' }).expect(409).expect({ code: 'MINIMUM_DURATION_NOT_MET' });
  const a = await freeze(owner, id).send(four).expect(201);
  expect(a.body).toMatchObject({ effectiveExpiry: '2090-02-05', originalExpiryDate: '2090-02-01',
    freeze: { ...four, days: 4 } });
  await freeze(desk, id).send(ten).expect(409).expect({ code: 'FREEZE_OVERLAP' });
  await freeze(desk, id).send(dates('2090-01-06', '2090-01-11')).expect(201);
  const result = await api.get(ownHistory(id)).set('Cookie', owner.cookie).expect(200);
  expect(result.body.freezes).toHaveLength(2);
  expect(result.body.effectiveExpiry).toBe('2090-02-10');
  const list = await api.get(mine).set('Cookie', owner.cookie).expect(200);
  expect(list.body.subscriptions[0].effectiveExpiry).toBe('2090-02-10');
});

it('does not disclose or mutate another member’s subscription', async () => {
  const owner = await session('MEMBER');
  const { id } = await purchase(owner);
  await api.post(freezePath(id)).expect(401);
  await freeze(other, id).send(four).expect(404);
  await freeze(instructor, id).send(four).expect(403);
  await api.get(ownHistory(id)).set('Cookie', other.cookie).expect(404);
  await api.get(staffHistory(other, id)).set('Cookie', desk.cookie).expect(404);
  await api.get(staffHistory(owner, id)).set('Cookie', instructor.cookie).expect(403);
  await api.get(staffHistory(owner, id)).set('Cookie', owner.cookie).expect(403);
  await freeze(owner, id).unset('Origin').send(four).expect(403);
  await freeze(owner, id).unset('X-CSRF-Token').send(four).expect(403);
  await freeze(owner, id).unset('Idempotency-Key').send(four).expect(400);
  await freeze(owner, id, 'bad').send(four).expect(400);
  for (const bad of [{ createdById: manager.id }, { maxDays: 99 }, { overrideAnnualLimit: 'true' },
    { startDate: '2090-02-29' }, { endExclusive: four.startDate }]) {
    await freeze(owner, id).send({ ...four, ...bad }).expect(400);
  }
  expect(await db.subscriptionFreeze.count({ where: { subscriptionId: id } })).toBe(0);
});

it('blocks unknown, ineligible and one-credit terms, even for an annual override', async () => {
  const owner = await session('MEMBER');
  for (const eligible of [null, false, true]) {
    const row = await purchase(owner, '2090-01-01', eligible, eligible ? 1 : 4);
    await freeze(manager, row.id).send({ ...long, ...exception }).expect(409).expect({ code: 'INELIGIBLE' });
  }
});

it('counts parallel subscriptions separately and accepts exactly thirty days', async () => {
  const owner = await session('MEMBER');
  const a = await purchase(owner);
  const b = await purchase(owner);
  await Promise.all([a, b].map(s => freeze(owner, s.id).send(ten).expect(201)));
  const last = await freeze(desk, a.id).send(dates('2090-01-12', '2090-01-22')).expect(201);
  expect(last.body.annualUsage).toContainEqual({ year: 2090, usedDays: 30, remainingDays: 0 });
  await freeze(manager, b.id).send(dates('2090-01-12', '2090-01-16')).expect(409);
  expect(last.body.effectiveExpiry).toBe('2090-02-21');
});

it('allocates the entire four-day minimum across years and rejects a breach in either year', async () => {
  const owner = await session('MEMBER');
  const a = await purchase(owner, '2090-12-01');
  const b = await purchase(owner, '2091-01-01');
  const split = dates('2090-12-31', '2091-01-04');
  const result = await freeze(owner, a.id).send(split).expect(201);
  expect(result.body.annualUsage).toEqual(expect.arrayContaining([
    { year: 2090, usedDays: 1, remainingDays: 29 }, { year: 2091, usedDays: 3, remainingDays: 27 },
  ]));
  expect(result.body.effectiveExpiry).toBe('2091-01-05');
  await freeze(desk, b.id).send(dates('2091-01-01', '2091-01-29')).expect(409);
  await freeze(desk, b.id).send(dates('2091-01-01', '2091-01-28')).expect(201);
  const c = await purchase(owner, '2090-12-01');
  await freeze(owner, c.id).send(split).expect(409);
  expect(await db.subscriptionFreeze.count({ where: { subscriptionId: c.id } })).toBe(0);
});

it('requires explicit manager authority and records only newly exceptional days', async () => {
  const owner = await session('MEMBER');
  const a = await purchase(owner);
  const b = await purchase(owner);
  await freeze(owner, a.id).send(ten).expect(201);
  for (const actor of [owner, desk]) await freeze(actor, b.id).send({ ...long, ...exception }).expect(403);
  await freeze(manager, b.id).send({ ...long, reason: 'test' }).expect(409);
  await freeze(manager, b.id).send({ ...long, overrideAnnualLimit: true, reason: '  ' }).expect(400);
  await freeze(manager, b.id).send({ ...four, endExclusive: '2090-01-05', ...exception }).expect(409);
  const result = await freeze(manager, b.id).send({ ...long, ...exception }).expect(201);
  expect(result.body.annualUsage).toContainEqual({ year: 2090, usedDays: 50, remainingDays: 0 });
  const staff = await api.get(staffHistory(owner, b.id)).set('Cookie', manager.cookie).expect(200);
  expect(staff.body.freezes[0]).toMatchObject({ ...long, ...exception, createdById: manager.id,
    createdAt: expect.any(String), excessDays: 20 });
  const personal = await api.get(ownHistory(b.id)).set('Cookie', owner.cookie).expect(200);
  expect(JSON.stringify(personal.body)).not.toContain(manager.id);
  expect(JSON.stringify(personal.body)).not.toContain(exception.reason);
  await freeze(owner, a.id).send(dates('2090-01-12', '2090-01-16')).expect(409);
  const extra = await freeze(manager, a.id).send({ ...dates('2090-01-12', '2090-01-16'), ...exception }).expect(201);
  expect(extra.body.freeze.excessDays).toBe(4);
});

it('requires separate authority for retrospective dates and excess days', async () => {
  const owner = await session('MEMBER');
  const a = await purchase(owner, '2020-01-01');
  const retro = dates('2020-01-01', '2020-01-05');
  for (const actor of [desk, owner]) await freeze(actor, a.id).send({ ...retro, reason: 'test' }).expect(403);
  await freeze(manager, a.id).send(retro).expect(400);
  await freeze(manager, a.id).send({ ...retro, reason: 'Corecție' }).expect(201);
  const extended = { ...dates('2020-01-05', '2020-02-10'), reason: 'Corecție' };
  await freeze(manager, a.id).send(extended).expect(409);
  await freeze(manager, a.id).send({ ...extended, overrideAnnualLimit: true }).expect(201);
  await freeze(manager, a.id).send({ ...four, ...exception }).expect(409);
});

it('serializes competing writes on different plans and rejects the second over budget', async () => {
  const owner = await session('MEMBER');
  const rows = await Promise.all([purchase(owner), purchase(owner)]);
  const results = await Promise.all(rows.map(s => freeze(owner, s.id).send(dates('2090-01-01', '2090-01-17'))));
  expect(results.map(r => r.status).sort()).toEqual([201, 409]);
  expect(results.find(r => r.status === 409).body.code).toBe('ANNUAL_LIMIT_EXCEEDED');
  expect(await db.subscriptionFreeze.count({ where: { subscription: { accountId: owner.id } } })).toBe(1);
});

it('replays concurrent freezes once and binds the key to the operation', async () => {
  const owner = await session('MEMBER');
  const { id } = await purchase(owner);
  const key = randomUUID();
  const results = await Promise.all([1, 2].map(() => freeze(owner, id, key).send(four).expect(201)));
  expect(results[0].body).toEqual(results[1].body);
  await freeze(owner, id, key).send(ten).expect(409).expect({ code: 'KEY_CONFLICT' });
  await freeze(owner, id, key).send({ ...four, reason: 'changed' }).expect(409);
  await freeze(owner, (await purchase(owner)).id, key).send(four).expect(409);
  expect(await db.subscriptionFreeze.count({ where: { subscriptionId: id } })).toBe(1);
});

it('rechecks permission after authentication before a freeze', async () => {
  const actor = await session('RECEPTIONIST');
  const owner = await session('MEMBER');
  const { id } = await purchase(owner);
  const guarded = client({ $queryRaw: db.$queryRaw.bind(db), $transaction: async fn => {
    await db.accountRole.deleteMany({ where: { accountId: actor.id } });
    return db.$transaction(fn);
  } });
  await freeze(actor, id, randomUUID(), guarded).send(four).expect(403);
  expect(await db.subscriptionFreeze.count({ where: { subscriptionId: id } })).toBe(0);
});

it('denies access to audit data if staff access is revoked before the history snapshot', async () => {
  const actor = await session('RECEPTIONIST');
  const owner = await session('MEMBER');
  const { id } = await purchase(owner);
  await freeze(manager, id).send({ ...long, ...exception }).expect(201);
  const guarded = client({ $queryRaw: db.$queryRaw.bind(db), $transaction: async (fn, options) => {
    await db.accountRole.deleteMany({ where: { accountId: actor.id } });
    return db.$transaction(fn, options);
  } });
  await guarded.get(staffHistory(owner, id)).set('Cookie', actor.cookie).expect(403);
});

it('reports the current freeze through C-007 and preserves the original expiry', async () => {
  const owner = await session('MEMBER');
  const today = studioDate(new Date());
  const { id, originalExpiryDate } = await purchase(owner, today);
  const end = new Date(today);
  end.setUTCDate(end.getUTCDate() + 4);
  const result = await freeze(owner, id).send(dates(today, end.toISOString().slice(0, 10))).expect(201);
  const { body } = await api.get(mine).set('Cookie', owner.cookie).expect(200);
  expect(body.subscriptions[0]).toMatchObject({ state: 'FROZEN', id,
    originalExpiryDate: originalExpiryDate.toISOString().slice(0, 10),
    effectiveExpiry: result.body.effectiveExpiry });
});

it('requires explicit manager approval for short freezes and audits retries once', async () => {
  const owner = await session('MEMBER');
  const { id } = await purchase(owner);
  const key = randomUUID();
  const short = { ...dates('2090-01-02', '2090-01-03'), overrideMinimumDuration: true, reason: 'Excepție' };
  for (const actor of [owner, desk, instructor]) await freeze(actor, id).send(short).expect(403);
  for (const reason of [undefined, '  ']) await freeze(manager, id).send({ ...short, reason }).expect(400);
  await freeze(manager, id).send({ ...short, overrideMinimumDuration: 'true' }).expect(400);
  await freeze(manager, id).send({ ...short, endExclusive: short.startDate }).expect(400);
  const standard = { ...short, overrideMinimumDuration: false };
  await freeze(manager, id).send(standard).expect(409).expect({ code: 'MINIMUM_DURATION_NOT_MET' });
  const first = await freeze(manager, id, key).send(short).expect(201);
  const retry = await freeze(manager, id, key).send(short).expect(201);
  expect(retry.body).toEqual(first.body);
  await freeze(manager, id, key).send(standard).expect(409).expect({ code: 'KEY_CONFLICT' });
  await freeze(manager, id).send(short).expect(409).expect({ code: 'FREEZE_OVERLAP' });
  const staff = await api.get(staffHistory(owner, id)).set('Cookie', desk.cookie).expect(200);
  expect(staff.body.freezes).toMatchObject([{ ...short, days: 1, excessDays: 0, overrideAnnualLimit: false,
    createdById: manager.id, createdAt: expect.any(String) }]);
  const personal = await api.get(ownHistory(id)).set('Cookie', owner.cookie).expect(200);
  for (const field of ['overrideMinimumDuration', 'reason', 'createdAt', 'createdById']) {
    expect(personal.body.freezes[0]).not.toHaveProperty(field);
  }
});

it('requires both overrides when three days exceed the annual budget', async () => {
  const owner = await session('MEMBER');
  const a = await purchase(owner);
  const b = await purchase(owner);
  await freeze(owner, a.id).send(dates('2090-01-01', '2090-01-30')).expect(201);
  const short = { ...dates('2090-01-02', '2090-01-05'), reason: exception.reason };
  await freeze(manager, b.id).send({ ...short, ...exception }).expect(409).expect({ code: 'MINIMUM_DURATION_NOT_MET' });
  const minimum = { ...short, overrideMinimumDuration: true };
  await freeze(manager, b.id).send(minimum).expect(409).expect({ code: 'ANNUAL_LIMIT_EXCEEDED' });
  const both = { ...minimum, ...exception };
  const result = await freeze(manager, b.id).send(both).expect(201);
  expect(result.body.annualUsage).toContainEqual({ year: 2090, usedDays: 32, remainingDays: 0 });
  const staff = await api.get(staffHistory(owner, b.id)).set('Cookie', manager.cookie).expect(200);
  expect(staff.body.freezes).toMatchObject([{ ...both, excessDays: 2 }]);
});

// 3A uses persisted fixtures only, independently of selection and consumption.
it('reads purchased credits without reconstructing operations and protects staff metadata', async () => {
  const owner = await session('MEMBER');
  const { body: { subscription } } = await post(manager, owner.id).send({ planId, payment: fullPayment }).expect(201);
  const suffix = '/' + subscription.id + '/credits';
  const read = actor => api.get(mine + suffix).set('Cookie', actor.cookie);
  const initial = await read(owner).expect(200);
  expect(initial.body).toMatchObject({ purchased: 4, available: 4, history: [] });
  await read(other).expect(404);
  await read(instructor).expect(403);
  await api.get(mine + suffix).expect(401);
  const entry = { id: randomUUID(), subscriptionId: subscription.id, reservationId: randomUUID(),
    kind: 'USE', createdById: manager.id, classStart: new Date(), serviceId, selectedId: null };
  await db.sessionCreditEntry.create({ data: entry });
  const result = await read(owner).expect(200);
  expect(result.body).toMatchObject({ remaining: 3, history: [{ kind: 'USE' }] });
  for (const hidden of [entry.id, manager.id, 'createdById', 'reversalOfId']) {
    expect(JSON.stringify(result.body)).not.toContain(hidden);
  }
  for (const actor of [manager, desk]) {
    const { body } = await api.get(path(owner.id) + suffix).set('Cookie', actor.cookie).expect(200);
    expect(body.history[0].createdById).toBe(manager.id);
  }
  await api.get(path(owner.id) + suffix).set('Cookie', instructor.cookie).expect(403);
  for (const change of [{ reservationId: randomUUID() }, { subscriptionId: randomUUID() }]) {
    await expect(db.sessionCreditEntry.create({ data: { ...entry, ...change, id: randomUUID(),
      kind: 'REFUND', cancelledAt: new Date(), originalKind: 'USE', reversalOfId: entry.id } })).rejects.toThrow();
  }
});

// 3B uses the same isolated HTTP schema as C-006 and C-008.
const settingsPath = '/api/settings/consumption';
function configure(actor, simultaneous, policy = 'UNLIMITED_FIRST') {
  return api.put(settingsPath).set('Cookie', actor.cookie + '; ' + csrf.headers['set-cookie'][0].split(';')[0])
    .set('Origin', origin).set('X-CSRF-Token', csrf.body.token).send({ simultaneous, policy });
}

it('limits persistent settings to the active manager role', async () => {
  await api.get(settingsPath).set('Cookie', manager.cookie).expect(200)
    .expect({ simultaneous: true, policy: 'UNLIMITED_FIRST' });
  for (const actor of [other, instructor, desk]) {
    await configure(actor, false).expect(403);
    await api.get(settingsPath).set('Cookie', actor.cookie).expect(403);
  }
  await configure(manager, true, 'unknown').expect(400);
  await configure(manager, 'false').expect(400);
  await configure(manager, true).unset('Origin').expect(403);
  await configure(manager, true).unset('X-CSRF-Token').expect(403);
});

it('serializes competing purchases, preserves receipts and existing rights when disabled', async () => {
  const owner = await session('MEMBER');
  const key = randomUUID();
  await post(manager, owner.id, key).send({ planId, payment: fullPayment }).expect(201);
  await post(manager, owner.id).send({ planId, payment: fullPayment }).expect(201);
  await configure(manager, false).expect(200);
  try {
    await post(manager, owner.id, key).send({ planId, payment: fullPayment }).expect(201);
    await post(manager, owner.id).send({ planId, payment: fullPayment }).expect(409);
    expect(await db.subscription.count({ where: { accountId: owner.id } })).toBe(2);
    const fresh = await session('MEMBER');
    await purchase(fresh, '2020-01-01');
    const results = await Promise.all([desk, manager].map(actor => post(actor, fresh.id).send({ planId, payment: fullPayment })));
    expect(results.map(r => r.status).sort()).toEqual([201, 409]);
  } finally { await configure(manager, true).expect(200); }
});

it('waits for a concurrent setting change before deciding on a new activation', async () => {
  const owner = await session('MEMBER');
  await post(manager, owner.id).send({ planId, payment: fullPayment }).expect(201);
  let activation;
  try {
    await db.$transaction(async tx => {
      await tx.$executeRaw`UPDATE "ConsumptionSettings" SET simultaneous = false`;
      activation = post(desk, owner.id).send({ planId, payment: fullPayment }).then(r => r.status);
      await expect.poll(async () => {
        const [row] = await tx.$queryRaw`SELECT count(*)::int AS n FROM pg_stat_activity
          WHERE pid <> pg_backend_pid() AND pg_backend_pid() = ANY(pg_blocking_pids(pid))`;
        return row.n;
      }).toBeGreaterThan(0);
    });
    expect(await activation).toBe(409);
  } finally { await configure(manager, true).expect(200); }
});

async function operations(owner) {
  const { sessionContext } = await import('../server/authorization.js');
  const { consumeSession, refundSession } = await import('../server/session-credits.js');
  const context = await sessionContext(db, owner.cookie.split('=')[1]);
  const run = (fn, input) => db.$transaction(tx => fn(tx, context, input));
  const durationMinutes = (await db.service.findUniqueOrThrow({ where: { id: serviceId },
    select: { durationMinutes: true } })).durationMinutes;
  const booking = { id: randomUUID(), reservationId: randomUUID(), serviceId,
    classStart: new Date('2090-01-05T12:00:00Z'), durationMinutes };
  return { booking, use: input => run(consumeSession, input),
    refund: input => run(refundSession, input), context, consumeSession };
}

it('protects the last credit, retry identity, cancellation boundary and unique refund', async () => {
  const owner = await session('MEMBER');
  const sub = await purchase(owner, '2090-01-01', false, 1);
  const { booking, use, refund } = await operations(owner);
  const requests = [booking, { ...booking, id: randomUUID(), reservationId: randomUUID() }];
  const results = await Promise.allSettled(requests.map(use));
  expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
  expect(results.find(r => r.status === 'rejected').reason.message).toBe('INELIGIBLE');
  const won = requests[results.findIndex(r => r.status === 'fulfilled')];
  const retry = await use(won);
  expect((await use({ ...won, id: randomUUID() })).id).toBe(retry.id);
  await expect(use({ ...won, reservationId: randomUUID() })).rejects.toThrow('KEY_CONFLICT');
  const cancel = { id: randomUUID(), reservationId: won.reservationId, cancelledAt: new Date('2090-01-04T12:00:00Z') };
  await expect(refund({ ...cancel, reservationId: randomUUID() })).rejects.toThrow('USE_NOT_FOUND');
  await purchase(owner);
  const refunds = await Promise.all([refund(cancel), refund({ ...cancel, id: randomUUID() })]);
  expect(refunds[0].id).toBe(refunds[1].id);
  expect(refunds[0]).toMatchObject({ subscriptionId: sub.id, reversalOfId: retry.id });
  expect(await db.sessionCreditEntry.count({ where: { subscriptionId: sub.id } })).toBe(2);
});

it('integrates both policies, ten frozen days, manual choice and independent expiry', async () => {
  const owner = await session('MEMBER');
  const pack = await purchase(owner, '2090-01-01', true, 10);
  const { activateSubscription } = await import('../server/subscriptions.js');
  await db.subscriptionPlan.update({ where: { id: academic }, data: { freezeEligible: true } });
  const monthly = await activateSubscription(db, owner.id, academic, new Date('2090-01-01'));
  const { use, booking, refund } = await operations(owner);
  await freeze(owner, monthly.id).send(ten).expect(201);
  await expect(use({ ...booking, selectedId: monthly.id })).rejects.toThrow('INELIGIBLE');
  expect((await use(booking)).subscriptionId).toBe(pack.id);
  expect(await refund({ reservationId: booking.reservationId, id: randomUUID(),
    cancelledAt: new Date('2090-01-04T12:00:01Z') })).toBeNull();
  const next = day => ({ ...booking, id: randomUUID(), reservationId: randomUUID(), classStart: new Date(day) });
  expect((await use(next('2090-01-12'))).subscriptionId).toBe(monthly.id);
  await configure(manager, true, 'PACKAGE_FIRST').expect(200);
  try {
    expect((await use(next('2090-01-13'))).subscriptionId).toBe(pack.id);
    expect((await use({ ...next('2090-01-14'), selectedId: monthly.id })).subscriptionId).toBe(monthly.id);
    expect((await use(next('2090-02-01'))).subscriptionId).toBe(monthly.id);
    await expect(use(next('2090-02-11'))).rejects.toThrow('INELIGIBLE');
    const { body } = await api.get(mine + '/' + pack.id + '/credits').set('Cookie', owner.cookie).expect(200);
    expect(body).toMatchObject({ remaining: 8, effectiveExpiry: '2090-02-01' });
  } finally { await configure(manager, true).expect(200); }
});

it('rolls back together with the caller and serializes repeated requests', async () => {
  const owner = await session('MEMBER');
  const sub = await purchase(owner);
  const { consumeSession, booking, context, use } = await operations(owner);
  await expect(db.$transaction(async tx => {
    await consumeSession(tx, context, booking);
    throw new Error('ROLLBACK');
  })).rejects.toThrow('ROLLBACK');
  expect(await db.sessionCreditEntry.count({ where: { subscriptionId: sub.id } })).toBe(0);
  await Promise.all([use(booking), use(booking), use({ ...booking, id: randomUUID() })]);
  expect(await db.sessionCreditEntry.count({ where: { subscriptionId: sub.id } })).toBe(1);
  await db.accountRole.deleteMany({ where: { accountId: owner.id } });
  await expect(use(booking)).rejects.toThrow('ACCESS_DENIED');
});

it('rejects autocommit and stale snapshots before using credits or checking simultaneous activation', async () => {
  const owner = await session('MEMBER');
  await purchase(owner);
  const { consumeSession, booking, context } = await operations(owner);
  await expect(consumeSession(db, context, booking)).rejects.toThrow('TRANSACTION_REQUIRED');
  const { activateSubscription } = await import('../server/subscriptions.js');
  for (const action of [tx => consumeSession(tx, context, booking),
    tx => activateSubscription(tx, owner.id, planId, new Date())]) {
    await expect(db.$transaction(action, { isolationLevel: 'RepeatableRead' })).rejects.toThrow('READ_COMMITTED_REQUIRED');
  }
});

it('blocks activation while frozen but allows a new purchase after exhaustion', async () => {
  const owner = await session('MEMBER');
  const today = studioDate(new Date());
  const sub = await purchase(owner, today);
  const end = new Date(today);
  end.setUTCDate(end.getUTCDate() + 4);
  await freeze(owner, sub.id).send(dates(today, end.toISOString().slice(0, 10))).expect(201);
  const exhausted = await session('MEMBER');
  await purchase(exhausted, today, false, 1);
  const { use, booking } = await operations(exhausted);
  await use({ ...booking, classStart: new Date() });
  await configure(manager, false).expect(200);
  try {
    await post(manager, owner.id).send({ planId, payment: fullPayment }).expect(409);
    await post(manager, exhausted.id).send({ planId, payment: fullPayment }).expect(201);
    const { body } = await api.get(mine + '/' + sub.id + '/credits').set('Cookie', owner.cookie).expect(200);
    expect(body).toMatchObject({ remaining: 4, available: 0, state: 'FROZEN' });
  } finally { await configure(manager, true).expect(200); }
});

it('rechecks the freeze committed while consumption was waiting for the member', async () => {
  const owner = await session('MEMBER');
  const sub = await purchase(owner);
  const { use, booking } = await operations(owner);
  let result;
  await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${owner.id}::text, 1))`;
    result = use(booking).catch(error => error.message);
    await tx.subscriptionFreeze.create({ data: { subscriptionId: sub.id, createdById: owner.id,
      startDate: new Date(ten.startDate), endExclusive: new Date(ten.endExclusive) } });
  });
  expect(await result).toBe('INELIGIBLE');
});

it('keeps concurrent refund and use consistent, including a manual package override', async () => {
  const owner = await session('MEMBER');
  const pack = await purchase(owner);
  const { activateSubscription } = await import('../server/subscriptions.js');
  await activateSubscription(db, owner.id, academic, new Date('2090-01-01'));
  const { use, refund, booking } = await operations(owner);
  const selected = { ...booking, selectedId: pack.id };
  expect((await use(selected)).subscriptionId).toBe(pack.id);
  await Promise.all([use({ ...selected, id: randomUUID(), reservationId: randomUUID() }),
    refund({ id: randomUUID(), reservationId: booking.reservationId, cancelledAt: new Date('2090-01-02') })]);
  const { body } = await api.get(mine + '/' + pack.id + '/credits').set('Cookie', owner.cookie).expect(200);
  expect(body).toMatchObject({ remaining: 3, debited: 2, refunded: 1 });
});

it('rejects a changed cancellation instant and a debit belonging to another member', async () => {
  const owner = await session('MEMBER');
  const pack = await purchase(owner, '2020-01-01');
  const { booking, use, refund } = await operations(owner);
  await use({ ...booking, classStart: new Date('2020-01-05') });
  const input = { id: randomUUID(), reservationId: booking.reservationId, cancelledAt: new Date('2020-01-02') };
  await expect((await operations(other)).refund(input)).rejects.toThrow('KEY_CONFLICT');
  await refund(input);
  await expect(refund({ ...input, cancelledAt: new Date('2020-01-03') })).rejects.toThrow('KEY_CONFLICT');
  const { body } = await api.get(mine + '/' + pack.id + '/credits').set('Cookie', owner.cookie).expect(200);
  expect(body).toMatchObject({ remaining: 4, available: 0, state: 'EXPIRED' });
});

it('checks the composite reference with otherwise valid reservation and subscription IDs', async () => {
  const owner = await session('MEMBER');
  const original = await purchase(owner);
  const second = await purchase(owner);
  const { booking, use } = await operations(owner);
  const debit = await use({ ...booking, selectedId: original.id });
  for (const change of [{ reservationId: randomUUID() }, { subscriptionId: second.id }]) {
    const data = { id: randomUUID(), reservationId: change.reservationId ?? booking.reservationId,
      serviceId: booking.serviceId, classStart: booking.classStart, createdById: owner.id,
      kind: 'REFUND', originalKind: 'USE',
      reversalOfId: debit.id, subscriptionId: original.id, cancelledAt: new Date('2090-01-01'), ...change };
    await expect(db.sessionCreditEntry.create({ data })).rejects.toMatchObject({ code: 'P2003' });
  }
});
