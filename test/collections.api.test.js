import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createApp } from '../server/app.js';
import { hashToken } from '../server/authorization.js';
import { migrateTestDatabase } from './migrate.js';

const origin = 'http://localhost:3000';
const authSecret = randomBytes(32).toString('hex');
const client = db => request(createApp({ db, origin, authSecret }));
// The API commits purchases across connections. Keep its catalog private even
// while other suites seed and count all NOR products in the default schema.
const schema = 'api_' + randomUUID().replaceAll('-', '');
const serviceId = randomUUID();
const planId = randomUUID();
const path = id => '/api/members/' + id + '/subscriptions';
let db, api, csrf, manager, desk, member, instructor;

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
  const connectionString = migrateTestDatabase(schema);
  // Prisma qualifies generated queries. Raw SQL also needs the same search path.
  const adapter = new PrismaPg({ connectionString, options: '-c timezone=UTC -c search_path=' + schema }, { schema });
  db = new PrismaClient({ adapter });
  api = client(db);
  csrf = await api.get('/api/csrf').expect(200);
  manager = await session('MANAGER');
  desk = await session('RECEPTIONIST');
  member = await session('MEMBER');
  instructor = await session('INSTRUCTOR', ['INSTRUCTOR', 'MANAGER']);
  const terms = { type: 'PACKAGE', source: 'NOR', currency: 'RON', price: 270, sessionLimit: 4,
    validityUnit: 'MONTH', validityValue: 1 };
  await db.service.create({ data: {
    id: serviceId, name: 'Group', type: 'GROUP', durationMinutes: 50,
    plans: { create: [
      { ...terms, id: planId, name: 'Four' },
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

const reconcile = '/api/financial-reconciliations';
const history = actor => api.get('/api/members/' + member.id + '/financial-history').set('Cookie', actor.cookie);
const collect = id => '/api/subscriptions/' + id + '/collections';
const payment = { amount: '270.00', currency: 'RON' };
function write(actor, url, body, key = randomUUID(), app = api) {
  return app.post(url).set('Cookie', actor.cookie + '; ' + csrf.headers['set-cookie'][0].split(';')[0])
    .set('Origin', origin).set('X-CSRF-Token', csrf.body.token).set('Idempotency-Key', key).send(body);
}
async function purchase() {
  return (await post(desk).send({ planId }).expect(201)).body.subscription.id;
}
async function basis(id) {
  return (await history(manager).expect(200)).body.chains.find(c => c.subscriptionId === id);
}

it('separates activation, partial receipts and full funding per purchase', async () => {
  const id = await purchase(), other = await purchase();
  expect(await basis(id)).toMatchObject({ collected: '0.00', fullyPaid: false, refundable: null });
  await write(desk, collect(id), { ...payment, amount: '0.01' }).expect(201);
  expect(await basis(id)).toMatchObject({ collected: '0.01', fullyPaid: false, refundable: null });
  await write(manager, collect(id), payment).expect(422);
  await write(manager, collect(id), { ...payment, amount: '269.99' }).expect(201);
  expect(await basis(id)).toMatchObject({ fullyPaid: true, refundable: '270.00' });
  expect(await basis(other)).toMatchObject({ fullyPaid: false, refundable: null });
  const { requireFinancialBasis } = await import('../server/collections.js');
  await expect(requireFinancialBasis(db, id, 27000n)).resolves.toBe(27000n);
  await expect(requireFinancialBasis(db, id, 27001n)).rejects.toThrow('INSUFFICIENT_BASIS');
  await expect(requireFinancialBasis(db, other, 0n)).rejects.toThrow('INSUFFICIENT_BASIS');
});

it('serializes retries and rejects incompatible replays and duplicate references', async () => {
  const id = await purchase(), key = randomUUID();
  const body = { ...payment, evidence: randomUUID() };
  const submit = () => write(desk, collect(id), body, key).expect(201);
  const [a,b] = await Promise.all([submit(), submit()]);
  expect(a.body).toEqual(b.body);
  expect(a.body.entry).toMatchObject({ ...body, operatorId: desk.id, kind: 'COLLECTION' });
  await write(desk, collect(id), payment, key).expect(409);
  await write(manager, collect(await purchase()), body).expect(409);
  expect(await db.financialEntry.count({ where: { subscriptionId: id } })).toBe(1);
  const url = collect(await purchase());
  const results = await Promise.all([write(manager, url, payment), write(desk, url, payment)]);
  expect(results.map(r => r.status).sort()).toEqual([201,422]);
});

it('requires active commercial role, CSRF, UUID, exact positive amounts and matching currency', async () => {
  const url = collect(await purchase());
  await api.get('/api/members/' + member.id + '/financial-history').expect(401);
  for (const actor of [instructor, member]) {
    await history(actor).expect(403);
    await write(actor, url, payment).expect(403);
  }
  await history(desk).expect(200);
  await write(manager, url, payment).unset('X-CSRF-Token').expect(403);
  await write(desk, url, payment, 'bad').expect(400);
  for (const amount of [270, '0.00', '1.001', '-2.00', '1e2']) {
    await write(desk, url, { ...payment, amount }).expect(400);
  }
  await write(manager, url, { ...payment, currency: 'EUR' }).expect(422);
  await write(manager, collect(randomUUID()), payment).expect(404);
});

it('requires manager evidence for history and never reconstructs missing contracts', async () => {
  const legacy = await db.subscription.create({ data: { accountId: member.id, planId,
    startDate: new Date('2025-01-01'), originalExpiryDate: new Date('2025-02-01') } });
  const url = collect(legacy.id);
  const body = { ...payment, occurredAt: '2025-01-01T10:00:00.000Z', evidence: randomUUID() };
  await write(desk, url, body).expect(403);
  await write(manager, url, { ...body, evidence: '' }).expect(400);
  await write(manager, url, body).expect(422);
  await db.subscription.update({ where: { id: legacy.id }, data: { purchasePrice: '270', currency: 'RON',
    serviceId, planType: 'PACKAGE', initialSessionLimit: 4, serviceType: 'GROUP', durationMinutes: 50 } });
  await write(desk, url, payment).expect(422);
  const { body: { entry } } = await write(manager, url, body).expect(201);
  expect(entry.occurredAt).toBe(body.occurredAt);
  expect(entry.recordedAt > entry.occurredAt).toBe(true);
  expect(await basis(legacy.id)).toMatchObject({ refundable: null });
});

it('isolates failed physical collections and records only documented real returns once', async () => {
  const id = await purchase();
  const body = { ...payment, subscriptionId: id, action: 'REPORT', reason: 'conversion failed',
    originalOperationKey: randomUUID(), evidence: randomUUID(), occurredAt: new Date().toISOString() };
  await write(desk, reconcile, body).expect(403);
  const key = randomUUID();
  const a = await write(manager, reconcile, body, key).expect(201);
  expect((await write(manager, reconcile, body, key).expect(201)).body).toEqual(a.body);
  await write(manager, reconcile, { ...body, evidence: randomUUID() }).expect(409);
  expect(await basis(id)).toMatchObject({ collected: '0.00', refundable: null });
  const adjustmentId = a.body.adjustmentId;
  expect((await history(desk)).body.adjustments).toContainEqual(expect.objectContaining({ id: adjustmentId, settlementId: null }));
  const settle = { ...payment, subscriptionId: id, action: 'SETTLE', adjustmentId,
    evidence: randomUUID(), occurredAt: new Date().toISOString() };
  await write(manager, reconcile, { ...settle, amount: '1.00' }).expect(422);
  const k = randomUUID();
  const done = await write(manager, reconcile, settle, k).expect(201);
  expect(done.body.entry.kind).toBe('REFUND');
  expect((await write(manager, reconcile, settle, k).expect(201)).body).toEqual(done.body);
  await write(manager, reconcile, { ...settle, evidence: randomUUID() }).expect(409);
  await write(manager, reconcile, body, key).expect(201);
  expect(await basis(id)).toMatchObject({ collected: '0.00', refundable: null });
  await write(desk, collect(id), payment, body.originalOperationKey).expect(409);
  await write(desk, collect(id), payment, key).expect(201);
  await write(manager, reconcile, { ...body, originalOperationKey: key, evidence: randomUUID() }).expect(409);
  expect(await basis(id)).toMatchObject({ refundable: '270.00' });
});

it('checks transferred value and each movement, reserving refunds exactly once even after payment', async () => {
  const { chainBasis } = await import('../server/collections.js');
  const { Prisma } = await import('@prisma/client');
  const dec = n => new Prisma.Decimal(n);
  const grant = (id, price) => ({ id, rootSubscriptionId: 'a', currency: 'RON', planType: 'PACKAGE',
    initialSessionLimit: 4, referencePrice: dec(price), purchasePrice: dec(price),
    contractNumerator: dec(price * 100), contractDenominator: dec(1), adjustments: [], financialEntries: [] });
  const a = grant('a', 270), b = grant('b', 500), c = grant('c', 270);
  const movement = (kind, amount, conversionId = null) => ({ kind, amount: dec(amount), currency: 'RON',
    conversionId, adjustments: [] });
  a.financialEntries.push(movement('COLLECTION', 270));
  const conversion = (source, target, amount) => ({ id: target.id, sourceId: source.id, targetId: target.id,
    currency: 'RON', settlement: dec(amount), grantedUnits: 4, consumedUnits: 0,
    sourceReferencePrice: source.referencePrice, targetReferencePrice: target.referencePrice,
    differenceNumerator: dec(amount * 100), differenceDenominator: dec(1),
    remainderNumerator: dec(0), remainderDenominator: dec(1) });
  a.outgoing = conversion(a,b,230);
  b.outgoing = conversion(b,c,-230);
  b.outgoing.refund = { amount: dec(230), currency: 'RON', settlementId: null };
  const read = () => chainBasis([c,a,b]).refundable;
  expect(read()).toBeNull();
  a.outgoing.movement = movement('COLLECTION', 230, 'b');
  b.financialEntries.push(a.outgoing.movement);
  expect(read()).toBe('270.00');
  b.outgoing.refund.settlementId = 'returned';
  b.outgoing.movement = { ...movement('REFUND', 230, 'c'), id: 'returned' };
  c.financialEntries.push(b.outgoing.movement);
  expect(read()).toBe('270.00');
  c.contractNumerator = dec(99999);
  expect(read()).toBeNull();
});

it('rejects invalid proof, a currency mismatch and duplicate concurrent incident reports', async () => {
  const id = await purchase();
  const report = { action: 'REPORT', originalOperationKey: randomUUID(), subscriptionId: id,
    reason: 'failed confirmation', occurredAt: new Date().toISOString(), evidence: randomUUID(), ...payment };
  await write(manager, reconcile, { ...report, occurredAt: '2999-01-01T00:00:00.000Z' }).expect(400);
  await write(manager, reconcile, { ...report, currency: 'EUR' }).expect(422);
  const responses = await Promise.all([write(manager, reconcile, report),
    write(manager, reconcile, { ...report, evidence: randomUUID() })]);
  expect(responses.map(r => r.status).sort()).toEqual([201,409]);
  expect(await db.financialEntry.count({ where: { subscriptionId: id } })).toBe(1);
  expect(await db.financialAdjustment.count({ where: { subscriptionId: id } })).toBe(1);
});

it('rechecks the active role before replay and does not change subscription rights', async () => {
  const actor = await session('RECEPTIONIST', ['RECEPTIONIST','INSTRUCTOR']);
  const id = await purchase(), key = randomUUID();
  const before = await db.subscription.findUnique({ where: { id } });
  await write(actor, collect(id), payment, key).expect(201);
  await db.session.updateMany({ where: { accountId: actor.id }, data: { activeRole: 'INSTRUCTOR' } });
  await write(actor, collect(id), payment, key).expect(403);
  expect(await db.subscription.findUnique({ where: { id } })).toEqual(before);
});

it('rolls back the receipt when the incident cannot be saved and allows a safe retry', async () => {
  const id = await purchase(), key = randomUUID();
  const report = { action: 'REPORT', originalOperationKey: randomUUID(), subscriptionId: id,
    reason: 'failed confirmation', occurredAt: new Date().toISOString(), evidence: randomUUID(), ...payment };
  let attempted = false;
  const failing = client(db.$extends({ query: { financialAdjustment: {
    create() {
      attempted = true;
      throw new Error('test failure after receipt');
    },
  } } }));
  const failure = await write(manager, reconcile, report, key, failing).expect(500);
  expect(attempted).toBe(true);
  expect(failure.text).not.toContain('test failure');
  expect(await db.financialEntry.count({ where: { subscriptionId: id } })).toBe(0);
  expect(await db.financialAdjustment.count({ where: { subscriptionId: id } })).toBe(0);
  await write(manager, reconcile, report, key).expect(201);
  expect(await db.financialEntry.count({ where: { subscriptionId: id } })).toBe(1);
  expect(await db.financialAdjustment.count({ where: { subscriptionId: id } })).toBe(1);
});
