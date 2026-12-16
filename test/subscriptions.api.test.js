import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createApp } from '../server/app.js';
import { hashToken } from '../server/authorization.js';
import { connectDatabase } from '../server/database.js';
import { studioDate } from '../server/subscriptions.js';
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
  const adapter = new PrismaPg({ connectionString, options: '-c search_path=' + schema }, { schema });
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
    await post(actor, randomUUID()).send({ planId }).expect(403);
  }
  for (const actor of [desk, instructor, manager]) await api.get(mine).set('Cookie', actor.cookie).expect(403);
});

it('checks origin, CSRF, UUIDs, size and strict fields before writing', async () => {
  await post(manager).unset('Origin').send({ planId }).expect(403);
  await post(manager).unset('X-CSRF-Token').send({ planId }).expect(403);
  await post(manager, 'bad').send({ planId }).expect(400);
  await post(manager, member.id, 'bad').send({ planId }).expect(400);
  await post(manager).send({ planId: 'x'.repeat(5000) }).expect(413);
  for (const data of [{}, { planId: [planId] }, { planId, price: 1 }, { planId, startDate: '2000-01-01' }]) {
    await post(manager).send(data).expect(400);
  }
  await post(manager, randomUUID()).send({ planId }).expect(404);
  await post(manager).send({ planId: randomUUID() }).expect(404);
  await post(manager, instructor.id).send({ planId }).expect(409);
  await post(manager).send({ planId: single }).expect(409);
  expect(await db.subscription.count({ where: { accountId: member.id } })).toBe(0);
});

it('deduplicates concurrent retries but accepts a second purchase', async () => {
  const key = randomUUID();
  const buy = () => post(desk, member.id, key).send({ planId });
  const [a, b] = await Promise.all([buy(), buy()]);
  expect(a.status).toBe(201);
  expect(b.status).toBe(201);
  expect(await db.subscription.count({ where: { accountId: member.id } })).toBe(1);
  expect(b.body).toEqual(a.body);
  expect(a.body.subscription).toMatchObject({ planId, purchasePrice: '270.00', initialSessionLimit: 4,
    startDate: studioDate(new Date()), state: 'ACTIVE' });
  await post(desk, other.id, key).send({ planId }).expect(409);
  await post(desk, member.id, key).send({ planId: academic }).expect(409);
  await post(desk).send({ planId }).expect(201);
  expect(await db.subscription.count({ where: { accountId: member.id } })).toBe(2);
});

it('supports academic activation and isolates member histories', async () => {
  const owner = await session('MEMBER');
  const { body } = await post(manager, owner.id).send({ planId: academic }).expect(201);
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
  await post(actor, other.id, randomUUID(), guarded).send({ planId }).expect(403);
  expect(await db.subscription.count({ where: { accountId: other.id } })).toBe(0);
});

it('rejects a replay after the member is disabled', async () => {
  const owner = await session('MEMBER');
  const key = randomUUID();
  await post(manager, owner.id, key).send({ planId }).expect(201);
  await db.account.update({ where: { id: owner.id }, data: { enabled: false } });
  await post(manager, owner.id, key).send({ planId }).expect(409);
  await api.get(path(owner.id)).set('Cookie', manager.cookie).expect(409);
});

it('rejects missing and malformed keys without creating a purchase', async () => {
  const owner = await session('MEMBER');
  await post(manager, owner.id).unset('Idempotency-Key').send({ planId }).expect(400);
  for (const key of ['', 'invalid', randomUUID() + ',' + randomUUID()]) {
    await post(manager, owner.id, key).send({ planId }).expect(400);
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
  const a = await post(manager, first.id, key).send({ planId }).expect(201);
  const b = await post(desk, second.id, key).send({ planId }).expect(201);
  expect(b.body.subscription.id).not.toBe(a.body.subscription.id);
  await post(manager, first.id, key.toUpperCase()).send({ planId }).expect(201, a.body);
  const denied = await post(second, first.id, key).send({ planId }).expect(403);
  expect(denied.body).not.toHaveProperty('subscription');
  expect(await db.subscription.count({ where: { accountId: first.id } })).toBe(1);
});

it('commits only one of two concurrent operations sharing an operator key', async () => {
  const owner = await session('MEMBER');
  const key = randomUUID();
  const results = await Promise.all([planId, academic].map(id =>
    post(manager, owner.id, key).send({ planId: id })));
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
