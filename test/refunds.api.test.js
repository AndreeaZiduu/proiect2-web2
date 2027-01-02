import pg from 'pg';
import { readFileSync, readdirSync } from 'node:fs';
import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient } from '@prisma/client';
import { randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { createApp } from '../server/app.js';
import { hashToken } from '../server/authorization.js';
import { migrateTestDatabase } from './migrate.js';
import { seedCatalog } from '../scripts/seed-catalog.js';
import { seedAcademicCatalog } from '../scripts/seed-academic-catalog.js';
import { activateSubscription, lockMember } from '../server/subscriptions.js';

const origin = 'http://localhost:3000';
const authSecret = randomBytes(32).toString('hex');
const client = db => request(createApp({ db, origin, authSecret }));
// The API commits purchases across connections. Keep its catalog private even
// while other suites seed and count all NOR products in the default schema.
const schema = 'refunds_' + randomUUID().replaceAll('-', '');
let plan, target;
let db, api, csrf, manager, desk, member;

async function session(activeRole, roles = [activeRole], expiresAt = new Date(Date.now() + 400 * 86400000)) {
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
  await seedCatalog(db);
  await seedAcademicCatalog(db);
  const group = await db.subscriptionPlan.findMany({ where: { type: 'PACKAGE', service: { type: 'GROUP' } } });
  plan = group.find(p => p.sessionLimit === 8);
  target = group.find(p => p.sessionLimit === 4);
}, 30000);

afterAll(async () => {
  if (!db) return;
  try {
    await db.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
  } finally {
    await db.$disconnect();
  }
});

async function purchase(owner = member) {
  const purchasedAt = new Date(Date.now() - 15 * 86400000);
  const sub = await activateSubscription(db, owner.id, plan.id, purchasedAt);
  await db.financialEntry.create({ data: {
    operatorId: desk.id, subscriptionId: sub.id, operationKey: randomUUID(), kind: 'COLLECTION',
    currency: plan.currency, amount: plan.price, evidence: randomUUID(), occurredAt: purchasedAt,
  } });
  return sub;
}

function post(url, actor, key, body) {
  return api.post(url).set('Cookie', actor.cookie + '; ' + csrf.headers['set-cookie'][0].split(';')[0])
    .set('Origin', origin).set('X-CSRF-Token', csrf.body.token).set('Idempotency-Key', key).send(body);
}

async function correction(tx, sub, from, to, ago = 0, id = randomUUID()) {
  const receipt = await tx.financialEntry.findFirstOrThrow({ where: { subscriptionId: sub.id } });
  const state = settlement => ({ units: sub.initialSessionLimit, referencePrice: receipt.amount.toFixed(2), settlement });
  const amount = new Prisma.Decimal(to).minus(from);
  return tx.financialAdjustment.create({ data: {
    id, originalEntryId: receipt.id, subscriptionId: sub.id, operatorId: manager.id,
    operationKey: randomUUID(), reason: 'internal only', currency: 'RON', amount,
    snapshot: { action: 'RETROACTIVE', originalEntryId: receipt.id, before: state(from),
      corrected: state(to), calculation: { difference: amount.toFixed(2) },
      approval: { role: 'MANAGER', operatorId: manager.id, approvedAt: new Date(Date.now() - ago * 86400000).toISOString() } },
  } });
}

async function offer(sub, product) {
  const url = '/api/subscriptions/' + sub.id + '/conversions';
  const { body } = await post(url + '/preview', manager, randomUUID(), { targetPlanId: product.id }).expect(200);
  const key = randomUUID();
  return () => post(url, manager, key, {
    targetPlanId: product.id, previewVersion: body.previewVersion, acceptedDifference: body.difference,
    ...(body.financialAction === 'COLLECT' ? { paymentReceived: true } : {}),
  });
}

function state(tx, sub) {
  return tx.subscription.findMany({ where: { rootSubscriptionId: sub.id }, orderBy: { id: 'asc' }, include: {
    adjustments: { orderBy: { id: 'asc' } }, financialEntries: { orderBy: { id: 'asc' } },
    outgoing: { include: { refund: true } }, freezes: { orderBy: { id: 'asc' } }, creditEntries: true,
  } });
}

async function position(sub) {
  const { body } = await api.get('/api/members/' + member.id + '/financial-history')
    .set('Cookie', manager.cookie).expect(200);
  return body.chains.find(c => c.rootSubscriptionId === sub.id);
}


const registry = '/api/refunds';
const reconcile = '/api/financial-reconciliations';
const url = id => registry + '/' + id + '/settle';
const get = (query = {}, actor = manager) => api.get(registry).set('Cookie', actor.cookie).query(query);
const pay = (id, body = {}, key = randomUUID(), actor = manager) => post(url(id), actor, key, body);
const past = (evidence = randomUUID()) => ({ occurredAt: new Date(Date.now() - 60000).toISOString(),
  evidence, reason: 'internal refund justification' });
const change = (sub, amount = '-50.00', days = 2) => correction(db, sub, '0.00', amount, days);
const rows = async query => (await get(query).expect(200)).body.refunds;
const find = async id => (await rows({})).find(r => r.id === id);
const report = (sub, evidence = randomUUID()) => ({ ...past(evidence), subscriptionId: sub.id,
  action: 'REPORT', originalOperationKey: randomUUID(), amount: '50.00', currency: 'RON' });
const settle = (sub, adjustmentId) => ({ subscriptionId: sub.id, action: 'SETTLE', adjustmentId,
  amount: '50.00', currency: 'RON', evidence: randomUUID(), occurredAt: new Date().toISOString() });
async function conversion() {
  const sub = await purchase();
  const result = await (await offer(sub, target))().expect(201);
  return { sub, id: result.body.financial.obligationId };
}

it('limits the register to an active manager and validates both filters', async () => {
  await api.get(registry).expect(401);
  for (const actor of [member, desk, await session('INSTRUCTOR'), await session('MEMBER', ['MANAGER', 'MEMBER'])]) {
    await get({}, actor).expect(403);
  }
  for (const query of [{ status: 'UNKNOWN' }, { memberId: 'bad' }, { extra: 'x' }]) await get(query).expect(400);
});

it('requires manager access, CSRF and a UUID key before settlement', async () => {
  const { id } = await conversion();
  await api.post(url(id)).send({}).expect(401);
  for (const actor of [member, desk, await session('INSTRUCTOR'), await session('MEMBER', ['MEMBER', 'MANAGER'])]) {
    await pay(id, {}, randomUUID(), actor).expect(403);
  }
  await api.post(url(id)).set('Cookie', manager.cookie).send({}).expect(403);
  await pay(id, {}, 'bad').expect(400);
  expect((await find(id)).status).toBe('PENDING');
});

it('combines both origins without merging independent purchases or members', async () => {
  const { id, sub } = await conversion();
  const other = await change(await purchase());
  const foreign = await change(await purchase(await session('MEMBER')));
  const list = await rows({ memberId: member.id, status: 'PENDING' });
  expect(list.find(r => r.id === id)).toMatchObject({ origin: 'CONVERSION', amount: '230.00',
    rootSubscriptionId: sub.id, currency: 'RON' });
  expect(list.find(r => r.id === other.id)).toMatchObject({ origin: 'RETROACTIVE', amount: '50.00' });
  expect(list.some(r => r.id === foreign.id)).toBe(false);
  expect((await rows({ memberId: member.id, status: 'SETTLED' })).some(r => r.id === id)).toBe(false);
});

it('uses Bucharest calendar days across DST and gives SETTLED precedence', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    vi.setSystemTime(new Date('2027-03-20T22:30:00Z'));
    const { id } = await conversion();
    const item = await change(await purchase(), '-50.00', 0);
    vi.setSystemTime(new Date('2027-03-30T20:59:59.999Z'));
    for (const key of [id, item.id]) expect(await find(key)).toMatchObject({ dueDate: '2027-03-30', status: 'PENDING' });
    vi.setSystemTime(new Date('2027-03-30T21:00:00Z'));
    expect((await rows({ status: 'OVERDUE' })).map(r => r.id)).toEqual(expect.arrayContaining([id, item.id]));
    await pay(id).expect(201);
    expect((await find(id)).status).toBe('SETTLED');
  } finally { vi.useRealTimers(); }
});

it('keeps audit data private and the manager deficit separate after payment', async () => {
  const sub = await purchase();
  const { id } = await change(sub, '-700.00');
  const body = past();
  const result = await pay(id, body).expect(201);
  const item = await find(id);
  expect(item).toMatchObject({ financialDeficit: '200.00', status: 'SETTLED', paidAt: body.occurredAt });
  const history = await api.get('/api/members/' + member.id + '/financial-history').set('Cookie', desk.cookie).expect(200);
  expect(JSON.stringify(history.body)).not.toContain('financialDeficit');
  const owner = await api.get('/api/me/subscriptions/' + sub.id + '/conversions').set('Cookie', member.cookie).expect(200);
  for (const data of [result.body, item, history.body, owner.body]) {
    for (const secret of [body.reason, body.evidence, 'operationKey', 'snapshot', 'internal only']) {
      expect(JSON.stringify(data)).not.toContain(secret);
    }
  }
});

it('settles the full deficit obligation of a disabled holder without reactivation', async () => {
  const owner = await session('MEMBER');
  const sub = await purchase(owner);
  const { id } = await change(sub, '-700.00');
  await db.account.update({ where: { id: owner.id }, data: { enabled: false } });
  expect((await find(id)).financialDeficit).toBe('200.00');
  await pay(id).expect(201);
  const item = await db.financialAdjustment.findUnique({ where: { id }, include: { settlement: true } });
  expect(item.settlement.amount.toFixed(2)).toBe('700.00');
  expect(item.settlement.kind).toBe('REFUND');
  expect((await find(id)).financialDeficit).toBe('200.00');
  expect((await db.account.findUnique({ where: { id: owner.id } })).enabled).toBe(false);
});

it('distinguishes approval, payment across a year boundary and later audit', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    vi.setSystemTime(new Date('2027-01-03T10:00:00Z'));
    const sub = await purchase();
    const { id } = await change(sub, '-50.00', 5);
    const body = { ...past(), occurredAt: '2026-12-31T22:00:00.000Z' };
    await pay(id, body).expect(201);
    const item = await db.financialAdjustment.findUnique({ where: { id }, include: { settlement: true } });
    expect(item.reason).toBe('internal only');
    expect(item.settlement).toMatchObject({ ...body, occurredAt: new Date(body.occurredAt), recordedAt: new Date() });
    vi.setSystemTime(new Date('2026-12-31T21:59:59.999Z'));
    expect(await position(sub)).toMatchObject({ outstandingRefunds: '50.00', netCashFlow: '500.00' });
    vi.setSystemTime(new Date(body.occurredAt));
    expect(await position(sub)).toMatchObject({ outstandingRefunds: '0.00', netCashFlow: '450.00' });
  } finally { vi.useRealTimers(); }
});

it('rejects invalid chronology, missing audit and client overrides without writes', async () => {
  const sub = await purchase();
  const { id } = await change(sub);
  const before = await state(db, sub);
  for (const body of [{ ...past(), reason: ' ' }, { ...past(), evidence: '' }, { reason: 'x' },
    { ...past(), occurredAt: 'bad' }, { ...past(), occurredAt: '2000-01-01T00:00:00.000Z' },
    { ...past(), occurredAt: '2099-01-01T00:00:00.000Z' }, { amount: '1.00' }, { currency: 'EUR' },
    { memberId: member.id }, { recordedAt: new Date() }]) await pay(id, body).expect(400);
  expect(await state(db, sub)).toEqual(before);
});

it('replays the original historical response and rejects changed identity or payload', async () => {
  const { id } = await change(await purchase());
  const other = await change(await purchase());
  const body = past(), key = randomUUID();
  const result = await pay(id, body, key).expect(201);
  expect((await pay(id, body, key).expect(201)).body).toEqual(result.body);
  for (const [targetId, data] of [[id, {}], [id, { ...body, reason: 'changed' }], [other.id, body]]) {
    expect((await pay(targetId, data, key).expect(409)).body.code).toBe('KEY_CONFLICT');
  }
});

async function waitForLock(tx, count = 1) {
  await expect.poll(async () => {
    const [row] = await tx.$queryRaw`SELECT count(*)::int AS waiting FROM pg_locks
      WHERE locktype = 'advisory' AND NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))`;
    return row.waiting;
  }, { timeout: 3000 }).toBeGreaterThanOrEqual(count);
}

it.each([true, false])('serializes adjustment refunds, same operator and key = %s', async same => {
  const sub = await purchase();
  const { id } = await change(sub);
  const key = randomUUID();
  const actor = same ? manager : await session('MANAGER');
  let pending;
  await db.$transaction(async tx => {
    await lockMember(tx, member.id);
    pending = Promise.all([pay(id, {}, key), pay(id, {}, same ? key : randomUUID(), actor)]);
    await waitForLock(tx, same ? 1 : 2);
  }, { timeout: 6000 });
  const result = await pending;
  expect(result.map(r => r.status).sort()).toEqual(same ? [201, 201] : [201, 409]);
  if (same) expect(result[0].body).toEqual(result[1].body);
  else expect(result.find(r => r.status === 409).body.code).toBe('REFUND_ALREADY_SETTLED');
  const payments = await db.financialEntry.findMany({ where: { subscriptionId: sub.id, kind: 'REFUND' } });
  expect(payments).toHaveLength(1);
  expect((await find(id)).settlementId).toBe(payments[0].id);
  expect(await position(sub)).toMatchObject({ netFinancialBalance: '450.00', totalRefunded: '50.00' });
}, 10000);

it('rechecks access after waiting for the member lock', async () => {
  const actor = await session('MANAGER');
  const { id } = await change(await purchase());
  let pending;
  await db.$transaction(async tx => {
    await lockMember(tx, member.id);
    pending = pay(id, {}, randomUUID(), actor).then(r => r);
    await waitForLock(tx);
    await tx.account.update({ where: { id: actor.id }, data: { enabled: false } });
  }, { timeout: 6000 });
  const result = await pending;
  expect(result.status).toBe(403);
  expect(result.body.code).toBe('ACCESS_DENIED');
  expect((await find(id)).settlementId).toBeNull();
}, 10000);

it('rolls back the movement when linking fails and accepts a clean retry', async () => {
  const { sub, id } = await conversion();
  const before = await state(db, sub);
  const key = randomUUID();
  await db.$executeRawUnsafe('ALTER TABLE "RefundObligation" ADD CONSTRAINT refuse_link CHECK ("settlementId" IS NULL) NOT VALID');
  try {
    await pay(id, {}, key).expect(500);
    expect(await state(db, sub)).toEqual(before);
    expect(await db.financialEntry.count({ where: { operationKey: key } })).toBe(0);
  } finally {
    await db.$executeRawUnsafe('ALTER TABLE "RefundObligation" DROP CONSTRAINT refuse_link');
  }
  await pay(id, {}, key).expect(201);
  expect(await db.financialEntry.count({ where: { operationKey: key } })).toBe(1);
});

it('prevents both fresh C-018 settlement and replay of a C-016 adjustment refund', async () => {
  const sub = await purchase();
  const { id } = await change(sub);
  const data = settle(sub, id), key = randomUUID();
  await post(reconcile, manager, key, data).expect(409);
  expect((await find(id)).settlementId).toBeNull();
  await pay(id, { ...past(data.evidence), occurredAt: data.occurredAt }, key).expect(201);
  expect((await post(reconcile, manager, key, data).expect(409)).body.code).toBe('KEY_CONFLICT');
});

it('rejects incidents, zero, positive and unverifiable origins without inventing a balance', async () => {
  const sub = await purchase();
  const incident = (await post(reconcile, manager, randomUUID(), report(sub)).expect(201)).body.adjustmentId;
  const zero = await change(sub, '0.00');
  const positive = await change(await purchase(), '50.00');
  for (const id of [incident, zero.id, positive.id]) await pay(id).expect(404);
  await post(reconcile, manager, randomUUID(), settle(sub, zero.id)).expect(409);
  const broken = await change(await purchase());
  await db.financialAdjustment.update({ where: { id: broken.id }, data: { snapshot: { action: 'RETROACTIVE' } } });
  expect(await find(broken.id)).toMatchObject({ status: null, financialDeficit: null, dueDate: null });
  await pay(broken.id).expect(409);
  await post(reconcile, manager, randomUUID(), settle(sub, incident)).expect(201);
});

it('counts two equal refunds separately, only one of them contractual', async () => {
  const sub = await purchase();
  const { id } = await change(sub);
  const incident = (await post(reconcile, manager, randomUUID(), report(sub)).expect(201)).body.adjustmentId;
  const key = randomUUID(), data = settle(sub, incident);
  const first = await post(reconcile, manager, key, data).expect(201);
  expect((await post(reconcile, manager, key, data).expect(201)).body).toEqual(first.body);
  await pay(id).expect(201);
  expect(await position(sub)).toMatchObject({ totalCollected: '550.00', totalRefunded: '100.00',
    paidRefundObligations: '50.00', netFinancialBalance: '450.00', netCashFlow: '450.00' });
});

it('preserves JSON-looking text as evidence and keeps reason out of view()', async () => {
  const evidence = JSON.stringify({ version: 1, reason: 'literal', evidence: randomUUID() });
  const sub = await purchase();
  const result = await post(reconcile, manager, randomUUID(), report(sub, evidence)).expect(201);
  expect(result.body.entry.evidence).toBe(evidence);
  expect(result.body.entry).not.toHaveProperty('reason');
  const { id } = await change(await purchase());
  expect((await pay(id, past(evidence)).expect(409)).body.code).toBe('KEY_CONFLICT');
});

it('blocks duplicate evidence across reasons, obligations and reconciliation', async () => {
  const first = await change(await purchase()), second = await change(await purchase());
  const data = past();
  await pay(first.id, data).expect(201);
  const duplicate = { ...data, reason: 'different', evidence: ' ' + data.evidence + ' ' };
  expect((await pay(second.id, duplicate).expect(409)).body.code).toBe('KEY_CONFLICT');
  const body = report(await purchase(), data.evidence);
  expect((await post(reconcile, manager, randomUUID(), body).expect(409)).body.code).toBe('KEY_CONFLICT');
});

it('serializes the canonical document across different members and endpoints', async () => {
  const item = await change(await purchase());
  const other = await purchase(await session('MEMBER'));
  const ref = randomUUID();
  let pending;
  await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${'receipt:' + ref}::text, 0))`;
    pending = Promise.all([pay(item.id, past(' ' + ref)), post(reconcile, manager, randomUUID(), report(other, ref))]);
    await waitForLock(tx, 2);
  }, { timeout: 6000 });
  const results = await pending;
  expect(results.map(r => r.status).sort()).toEqual([201, 409]);
  expect(results.find(r => r.status === 409).body.code).toBe('KEY_CONFLICT');
  expect(await db.financialEntry.count({ where: { evidence: ref } })).toBe(1);
}, 10000);

it('preserves valid C-018 positive collection, replay and D-057 eligibility', async () => {
  const sub = await purchase();
  const { id } = await change(sub, '50.00');
  const data = settle(sub, id), key = randomUUID();
  const invalid = await purchase();
  const broken = await change(invalid, '50.00');
  await db.financialAdjustment.update({ where: { id: broken.id }, data: { snapshot: { action: 'RETROACTIVE' } } });
  await post(reconcile, manager, randomUUID(), settle(invalid, broken.id)).expect(422);
  const preview = () => post('/api/subscriptions/' + sub.id + '/conversions/preview', manager,
    randomUUID(), { targetPlanId: target.id });
  expect((await preview()).body.reasons).toContain('UNPAID_POSITIVE_ADJUSTMENT');
  await post(reconcile, manager, key, { ...data, occurredAt: '2000-01-01T00:00:00.000Z' }).expect(422);
  const result = await post(reconcile, manager, key, data).expect(201);
  expect(result.body.entry.kind).toBe('COLLECTION');
  expect((await post(reconcile, manager, key, data).expect(201)).body).toEqual(result.body);
  expect(await position(sub)).toMatchObject({ totalCollected: '550.00', netFinancialBalance: '550.00' });
  expect((await preview()).body.eligible).toBe(true);
});

it('refuses an ambiguous UUID across the two obligation tables without writing either payment', async () => {
  const { id, sub } = await conversion();
  const other = await purchase();
  await correction(db, other, '0.00', '-50.00', 1, id);
  const before = await Promise.all([state(db, sub), state(db, other)]);
  expect((await pay(id).expect(409)).body.code).toBe('AMBIGUOUS_REFUND');
  expect(await Promise.all([state(db, sub), state(db, other)])).toEqual(before);
});

it('upgrades populated financial history, preserving immutability and validating reason', async () => {
  const name = 'prior_' + randomUUID().replaceAll('-', '');
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query(`CREATE SCHEMA "${name}"`);
    await client.query(`SET search_path TO "${name}"`);
    const all = readdirSync('prisma/migrations').filter(n => /^\d/.test(n)).sort();
    const apply = n => client.query(readFileSync('prisma/migrations/' + n + '/migration.sql', 'utf8'));
    const boundary = all.indexOf('20261220010000_refund_reason');
    expect(boundary).toBeGreaterThan(0);
    for (const n of all.slice(0, boundary)) await apply(n);
    const sub = await purchase();
    const entry = await db.financialEntry.findFirstOrThrow({ where: { subscriptionId: sub.id } });
    await client.query(`INSERT INTO "Account" (id, email, "passwordHash", enabled)
      SELECT id, email, "passwordHash", enabled FROM "${schema}"."Account"`);
    await client.query(`INSERT INTO "Service" SELECT (json_populate_record(NULL::"Service",row_to_json(x))).* FROM "${schema}"."Service" x`);
    await client.query(`INSERT INTO "SubscriptionPlan" SELECT (json_populate_record(NULL::"SubscriptionPlan",row_to_json(x))).* FROM "${schema}"."SubscriptionPlan" x`);
    await client.query(`INSERT INTO "Subscription" SELECT (json_populate_record(NULL::"Subscription",row_to_json(x))).* FROM "${schema}"."Subscription" x WHERE id=$1`, [sub.id]);
    await client.query(`INSERT INTO "FinancialEntry" SELECT id,"operationKey","subscriptionId","operatorId",
      kind,amount,currency,"occurredAt","recordedAt",evidence,"conversionId" FROM "${schema}"."FinancialEntry" WHERE id=$1`, [entry.id]);
    const read = async () => (await client.query('SELECT * FROM "FinancialEntry"')).rows;
    const [before] = await read();
    await apply(all[boundary]);
    expect(await read()).toEqual([{ ...before, reason: null }]);
    for (const sql of ['UPDATE "FinancialEntry" SET reason=NULL', 'DELETE FROM "FinancialEntry"']) {
      await expect(client.query(sql)).rejects.toMatchObject({ code: '23514', message: 'Confirmed history is immutable' });
    }
    await expect(client.query(`INSERT INTO "FinancialEntry" SELECT $1,$2,"subscriptionId","operatorId",
      kind,amount,currency,"occurredAt","recordedAt",evidence,NULL,'   ' FROM "FinancialEntry"`,
    [randomUUID(), randomUUID()])).rejects.toMatchObject({ constraint: 'financial_entry_reason_nonempty' });
  } finally {
    await client.query('ROLLBACK');
    await client.query(`DROP SCHEMA "${name}" CASCADE`);
    await client.end();
  }
}, 30000);
