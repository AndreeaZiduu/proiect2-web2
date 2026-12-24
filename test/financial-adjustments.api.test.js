import { consumeSession } from '../server/session-credits.js';
import pg from 'pg';
import { readFileSync, readdirSync } from 'node:fs';
import { portfolio } from '../server/subscriptions.js';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { createApp } from '../server/app.js';
import { hashToken } from '../server/authorization.js';
import { migrateTestDatabase } from './migrate.js';
import { seedCatalog } from '../scripts/seed-catalog.js';
import { seedAcademicCatalog } from '../scripts/seed-academic-catalog.js';
import { activateSubscription } from '../server/subscriptions.js';

const origin = 'http://localhost:3000';
const authSecret = randomBytes(32).toString('hex');
const client = db => request(createApp({ db, origin, authSecret }));
// The API commits purchases across connections. Keep its catalog private even
// while other suites seed and count all NOR products in the default schema.
const schema = 'reconstruction_' + randomUUID().replaceAll('-', '');
let four, eight, twelve, unlimited;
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
  await seedCatalog(db);
  await seedAcademicCatalog(db);
  const group = await db.subscriptionPlan.findMany({ where: { type: 'PACKAGE', service: { type: 'GROUP' } } });
  unlimited = await db.subscriptionPlan.findFirstOrThrow({ where: { type: 'UNLIMITED', service: { type: 'GROUP' } } });
  twelve = group.find(p => p.sessionLimit === 12);
  eight = group.find(p => p.sessionLimit === 8);
  four = group.find(p => p.sessionLimit === 4);
}, 30000);

afterAll(async () => {
  if (!db) return;
  try {
    await db.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
  } finally {
    await db.$disconnect();
  }
});


const route = '/api/financial-reconciliations';
const clock = date => vi.setSystemTime(new Date(date + 'T09:00:00Z'));
beforeEach(async () => {
  member = await session('MEMBER');
  vi.useFakeTimers({ toFake: ['Date'] });
  clock('2027-03-19');
});
afterEach(() => vi.useRealTimers());

function post(path, body, actor = manager) {
  return api.post(path).set('Cookie', actor.cookie + '; ' + csrf.headers['set-cookie'][0].split(';')[0])
    .set('Origin', origin).set('X-CSRF-Token', csrf.body.token).set('Idempotency-Key', randomUUID()).send(body);
}
const input = subscriptionId => ({ action: 'PREVIEW_RETROACTIVE', subscriptionId,
  startDate: '2027-04-01', endExclusive: '2027-04-05', reason: 'Missing interval' });
const preview = (id, fields = {}) => post(route, { ...input(id), ...fields });
const freeze = (id, startDate, endExclusive) => post('/api/subscriptions/' + id + '/freezes',
  { startDate, endExclusive, reason: 'historical request' });

async function buy(plan) {
  const sub = await activateSubscription(db, member.id, plan.id, new Date());
  await db.financialEntry.create({ data: { subscriptionId: sub.id, operatorId: desk.id, kind: 'COLLECTION',
    currency: 'RON', amount: plan.price, occurredAt: new Date(), recordedAt: new Date(), operationKey: randomUUID() } });
  return sub.id;
}
async function convert(id, target, date) {
  clock(date);
  const path = '/api/subscriptions/' + id + '/conversions';
  const targetPlanId = target.id;
  const { body } = await post(path + '/preview', { targetPlanId }).expect(200);
  const result = await post(path, { targetPlanId, acceptedDifference: body.difference,
    previewVersion: body.previewVersion, ...(body.financialAction === 'COLLECT' ? { paymentReceived: true } : {}) }).expect(201);
  return result.body.destination.id;
}
async function snapshot() {
  const models = ['subscription', 'subscriptionConversion', 'sessionCreditEntry', 'subscriptionFreeze',
    'financialEntry', 'financialAdjustment', 'refundObligation'];
  return Promise.all(models.map(m => db[m].findMany({ orderBy: { id: 'asc' } })));
}
async function adapted() {
  const root = await buy(four);
  const source = await convert(root, eight, '2027-03-20');
  const current = await convert(source, unlimited, '2027-04-11');
  return { source, current };
}

it('limits simulation to the authorized active manager and requires CSRF', async () => {
  const data = input(randomUUID());
  await api.post(route).send(data).expect(401);
  await api.post(route).set('Cookie', manager.cookie).send(data).expect(403);
  for (const actor of [desk, member, await session('INSTRUCTOR'), await session('MEMBER', ['MEMBER', 'MANAGER'])]) {
    await post(route, data, actor).expect(403);
  }
  await post(route, data).expect(404);
});

it('rejects overrides of server facts and does not expose approval', async () => {
  const id = await buy(four);
  clock('2027-04-12');
  const old = await snapshot();
  for (const invalid of [{ action: 'APPROVE_RETROACTIVE' }, { amount: '1.00' }, { reason: ' ' },
    { startDate: '2027-02-29' }, { overrideAnnualLimit: 'true' }, { before: {} }, { operatorId: manager.id },
    { subscriptionId: 'invalid' }, { startDate: '2027-04-12', endExclusive: '2027-04-20' }]) {
    await preview(id, invalid).expect(400);
  }
  expect(await snapshot()).toEqual(old);
});

it('simulates positive adapted Unlimited without exposing historical audit or writing', async () => {
  const { source } = await adapted();
  const old = await snapshot();
  const { body } = await preview(source).expect(200);
  expect(body.effects).toMatchObject({ additionalCollectionsRequired: '120.00', additionalRefundObligations: '0.00',
    settlementChanges: [expect.objectContaining({ before: '100.00', corrected: '220.00', difference: '120.00' })] });
  expect(body.corrected.financialPosition).toEqual(body.before.financialPosition);
  expect(body.corrected.subscriptions.at(-1)).toMatchObject({ grantedUnits: 24, effectiveExpiryDate: '2027-05-05' });
  for (const key of ['snapshot', 'operationKey', 'tokenHash', 'evidence', 'operatorId']) {
    expect(JSON.stringify(body)).not.toContain('"' + key + '"');
  }
  expect(await snapshot()).toEqual(old);
});

it('keeps opposite differences with one zero adjustment (D-061)', async () => {
  const { source, current } = await adapted();
  await convert(current, eight, '2027-04-21');
  const old = await snapshot();
  const { body } = await preview(source).expect(200);
  expect(body.effects.settlementChanges.map(c => c.difference)).toEqual(['120.00', '-120.00']);
  expect(body.effects).toMatchObject({ mixedSigns: true, economicDecisionRequired: false,
    economicDifference: '0.00', additionalRefundObligations: '0.00', additionalCollectionsRequired: '0.00' });
  expect(body.corrected.financialPosition).toEqual(body.before.financialPosition);
  expect(body.corrected.subscriptions.at(-1).effectiveExpiryDate).toBe('2027-05-05');
  expect(await snapshot()).toEqual(old);
});

it('reconstructs the negative successor case but never reopens a replaced source', async () => {
  const source = await convert(await buy(four), unlimited, '2027-04-01');
  await convert(source, eight, '2027-04-21');
  const old = await snapshot();
  const { body } = await preview(source, { startDate: '2027-04-05', endExclusive: '2027-04-09' }).expect(200);
  expect(body.effects.additionalRefundObligations).toBe('120.00');
  expect(body.corrected.financialPosition.netCashFlow).toBe(body.before.financialPosition.netCashFlow);
  expect(body.corrected.financialPosition.netFinancialBalance).toBe('980.00');
  await freeze(source, '2027-04-05', '2027-04-09').expect(409);
  await post('/api/subscriptions/' + source + '/conversions/preview', { targetPlanId: eight.id }).expect(409);
  expect((await preview(source, { endExclusive: '2027-04-22' }).expect(422)).body.code).toBe('SUBSCRIPTION_FROZEN');
  expect(await snapshot()).toEqual(old);
});

it('preserves session rights and extends a successor at zero difference', async () => {
  const source = await convert(await buy(four), eight, '2027-03-20');
  await convert(source, twelve, '2027-04-11');
  const { body } = await preview(source).expect(200);
  expect(body.effects.settlementChanges[0].difference).toBe('0.00');
  expect(body.corrected.subscriptions.at(-1)).toMatchObject({ remainingUnits: 12, effectiveExpiryDate: '2027-05-05' });
});

it('propagates corrected residue through the next real conversion', async () => {
  clock('2027-03-01');
  const id = await buy(unlimited);
  const next = await convert(id, eight, '2027-03-15');
  await convert(next, twelve, '2027-03-22');
  const { body } = await preview(id, { startDate: '2027-03-03', endExclusive: '2027-03-07' }).expect(200);
  const [a, b] = body.corrected.conversions;
  expect(a.exactBani.remainder).not.toEqual(body.before.conversions[0].exactBani.remainder);
  expect(b.exactBani.previousRemainder).toEqual(a.exactBani.remainder);
  expect(b.settlement).toBe(body.before.conversions[1].settlement);
  expect(b.exactBani.remainder).not.toEqual(body.before.conversions[1].exactBani.remainder);
  expect(body.before.conversions[1].exactBani.previousRemainder).toEqual(body.before.conversions[0].exactBani.remainder);
});

it('signs the relevant state stably, including contractual time and annual usage', async () => {
  const { source } = await adapted();
  const version = async fields => (await preview(source, fields).expect(200)).body.previewVersion;
  const initial = await version();
  expect(initial).toBeTruthy();
  vi.setSystemTime(new Date(Date.now() + 500));
  expect(await version()).toBe(initial);
  expect(await version({ reason: 'second reason' })).not.toBe(initial);
  expect(await version({ overrideAnnualLimit: true })).not.toBe(initial);
  expect(await version({ endExclusive: '2027-04-06' })).not.toBe(initial);
  const other = await buy(eight);
  expect(await version()).toBe(initial);
  await db.subscriptionPlan.update({ where: { id: eight.id }, data: { price: '510.00' } });
  try {
    expect(await version()).toBe(initial);
  } finally {
    await db.subscriptionPlan.update({ where: { id: eight.id }, data: { price: eight.price } });
  }
  await freeze(other, '2027-04-12', '2027-04-16').expect(201);
  const revised = await version();
  expect(revised).not.toBe(initial);
  clock('2027-04-12');
  expect(await version()).not.toBe(revised);
});

it('counts transferred periods once, preserves adjacency and rejects overlap', async () => {
  const id = await buy(eight);
  await freeze(id, '2027-04-15', '2027-04-20').expect(201);
  await convert(id, twelve, '2027-04-11');
  const { body } = await preview(id).expect(200);
  expect(body.corrected.annualFreezeUsage[0].usedDays).toBe(9);
  expect(body.corrected.subscriptions[1].freezes).toHaveLength(1);
  const other = await buy(eight);
  await freeze(other, '2027-04-16', '2027-04-20').expect(201);
  clock('2027-04-24');
  await preview(other, { startDate: '2027-04-12', endExclusive: '2027-04-16' }).expect(200);
  await preview(other, { startDate: '2027-04-13', endExclusive: '2027-04-17' }).expect(409);
});

it('splits the annual limit at local New Year and enforces manager overrides', async () => {
  clock('2026-12-10');
  const id = await buy(eight);
  clock('2027-01-08');
  const input = { startDate: '2026-12-30', endExclusive: '2027-01-03' };
  const { body } = await preview(id, input).expect(200);
  expect(body.corrected.annualFreezeUsage.map(y => y.usedDays)).toEqual([2, 2]);
  await preview(id, { ...input, endExclusive: '2027-01-01' }).expect(409);
  await preview(id, { ...input, endExclusive: '2027-01-01', overrideMinimumDuration: true }).expect(200);
});

it('protects exercised rights through both C-008 and the simulation', async () => {
  const id = await buy(eight);
  clock('2027-04-10');
  const first = (await preview(id).expect(200)).body.previewVersion;
  const debit = classStart => db.sessionCreditEntry.create({ data: { id: randomUUID(), reservationId: randomUUID(),
    kind: 'USE', subscriptionId: id, serviceId: eight.serviceId, classStart: new Date(classStart), createdById: member.id } });
  await debit('2027-03-26T09:00:00Z');
  expect((await preview(id).expect(200)).body.previewVersion).not.toBe(first);
  await debit('2027-04-02T09:00:00Z');
  const old = await snapshot();
  expect((await preview(id).expect(422)).body.code).toBe('AMBIGUOUS_ACCESS');
  expect((await freeze(id, '2027-04-01', '2027-04-05').expect(422)).body.code).toBe('AMBIGUOUS_ACCESS');
  expect(await snapshot()).toEqual(old);
});

it('refuses prior adjustments that do not prove corrected rights', async () => {
  const id = await buy(eight);
  clock('2027-04-10');
  const entry = await db.financialEntry.findFirstOrThrow({ where: { subscriptionId: id } });
  await db.financialAdjustment.create({ data: { subscriptionId: id, amount: '-10', operatorId: manager.id,
    originalEntryId: entry.id, currency: 'RON', reason: 'insufficient', operationKey: randomUUID(),
    snapshot: { action: 'RETROACTIVE', before: { settlement: '0.00' }, corrected: { settlement: '-10.00' } } } });
  const old = await snapshot();
  expect((await preview(id).expect(422)).body.code).toBe('UNVERIFIED_PRIOR_ADJUSTMENT');
  expect(await snapshot()).toEqual(old);
});

it('uses one consistent snapshot even when another connection commits during preview', async () => {
  const id = await buy(eight);
  clock('2027-04-10');
  const initial = (await preview(id).expect(200)).body;
  let committed = false;
  const concurrent = client(db.$extends({ query: { subscription: {
    async findMany({ args, query }) {
      if (!committed) {
        await freeze(id, '2027-04-12', '2027-04-16').expect(201);
        committed = true;
      }
      return query(args);
    },
  } } }));
  const during = await concurrent.post(route).set('Cookie', manager.cookie + '; ' + csrf.headers['set-cookie'][0].split(';')[0])
    .set('Origin', origin).set('X-CSRF-Token', csrf.body.token).send(input(id)).expect(200);
  expect(committed).toBe(true);
  expect(during.body).toEqual(initial);
  expect((await preview(id).expect(200)).body.previewVersion).not.toBe(initial.previewVersion);
});

it('does not reintroduce a cancelled extension after the first reset', async () => {
  const root = await buy(twelve);
  await freeze(root, '2027-05-13', '2027-05-17').expect(201);
  await convert(root, four, '2027-04-11');
  const { body } = await preview(root).expect(200);
  expect(body.corrected.conversions[0].cancelled).toHaveLength(1);
  expect(body.corrected.subscriptions[1].freezes).toEqual([]);
  expect(body.corrected.annualFreezeUsage[0].usedDays).toBe(4);
});

it('allows a demonstrated reversal and preserves independent purchases', async () => {
  const id = await buy(eight);
  const other = await buy(twelve);
  const data = { reservationId: randomUUID(), subscriptionId: id, serviceId: eight.serviceId,
    classStart: new Date('2027-04-02T10:00:00Z'), createdById: member.id };
  const use = await db.sessionCreditEntry.create({ data: { ...data, id: randomUUID(), kind: 'USE' } });
  await db.sessionCreditEntry.create({ data: { ...data, id: randomUUID(), kind: 'REFUND', reversalOfId: use.id,
    originalKind: 'USE', cancelledAt: new Date('2027-03-30T10:00:00Z') } });
  clock('2027-04-10');
  const before = await snapshot();
  const response = await preview(id).expect(200);
  expect(response.body.corrected.subscriptions[0].remainingUnits).toBe(8);
  expect(JSON.stringify(response.body)).not.toContain(other);
  expect(await snapshot()).toEqual(before);
});

it.each([
  ['early', 86400001, {}, true],
  ['exact threshold', 86400000, {}, true],
  ['late by one millisecond', 86399999, {}, false],
  ['different class instant', 90000000, { classStart: new Date('2027-04-02T11:00:00Z') }, false],
  ['different service', 90000000, { serviceId: randomUUID() }, false],
])('checks historical reversal in both freeze routes: %s', async (_, lead, changes, valid) => {
  const id = await buy(eight);
  const data = { reservationId: randomUUID(), subscriptionId: id, serviceId: eight.serviceId,
    classStart: new Date('2027-04-02T10:00:00Z'), createdById: member.id };
  const use = await db.sessionCreditEntry.create({ data: { ...data, id: randomUUID(), kind: 'USE' } });
  await db.sessionCreditEntry.create({ data: { ...data, ...changes, id: randomUUID(), kind: 'REFUND',
    reversalOfId: use.id, originalKind: 'USE', cancelledAt: new Date(+data.classStart - lead) } });
  clock('2027-04-10');
  const before = await snapshot();
  const simulation = await preview(id);
  expect(await snapshot()).toEqual(before);
  const registration = await freeze(id, '2027-04-01', '2027-04-05');
  if (valid) {
    expect(simulation.status).toBe(200);
    expect(simulation.body.corrected.subscriptions[0].remainingUnits).toBe(8);
    expect(registration.status).toBe(201);
  } else {
    for (const response of [simulation, registration]) {
      expect(response.status).toBe(422);
      expect(response.body.code).toBe('AMBIGUOUS_ACCESS');
    }
    expect(await snapshot()).toEqual(before);
  }
});

async function approval(id, fields = {}) {
  const { body } = await preview(id, fields).expect(200);
  return { ...input(id), ...fields, action: 'APPROVE_RETROACTIVE', previewVersion: body.previewVersion };
}
const approve = (data, key = randomUUID(), actor = manager) => post(route, data, actor).set('Idempotency-Key', key);

it('D-048 reset cannot restore a cancelled extension through an earlier omitted freeze', async () => {
  const id = await buy(twelve);
  await freeze(id, '2027-05-13', '2027-05-17').expect(201);
  await convert(id, four, '2027-04-11');
  const { body } = await preview(id).expect(200);
  expect(body.before.conversions[0].cancelled).toEqual(body.corrected.conversions[0].cancelled);
  expect(body.corrected.conversions[0].cancelled).toHaveLength(1);
});

it('approves once under concurrent retries and rejects changes to the accepted request', async () => {
  const id = await buy(eight);
  clock('2027-04-10');
  const data = await approval(id), key = randomUUID();
  await approve(data, key, desk).expect(403);
  await approve({ ...data, amount: '0.00' }, key).expect(400);
  const responses = await Promise.all([approve(data, key), approve(data, key)]);
  for (const r of responses) expect(r.status).toBe(201);
  expect(responses[0].body).toEqual(responses[1].body);
  expect(responses[0].body.amount).toBe('0.00');
  expect((await approve({ ...data, reason: 'different' }, key).expect(409)).body.code).toBe('KEY_CONFLICT');
  expect(await db.subscriptionFreeze.count({ where: { subscriptionId: id } })).toBe(1);
  expect(await db.financialAdjustment.count({ where: { subscriptionId: id } })).toBe(1);
  expect(await db.financialEntry.count({ where: { subscriptionId: id } })).toBe(1);
});

it('refuses stale approval without writing', async () => {
  const id = await buy(eight);
  clock('2027-04-10');
  const data = await approval(id);
  await freeze(id, '2027-04-14', '2027-04-18').expect(201);
  const before = await snapshot();
  expect((await approve(data).expect(409)).body.code).toBe('PREVIEW_STALE');
  expect(await snapshot()).toEqual(before);
});

it('settles a negative successor correction once through C-016 and preserves earlier conversions', async () => {
  const root = await buy(four);
  const source = await convert(root, unlimited, '2027-04-01');
  await convert(source, eight, '2027-04-21');
  clock('2027-04-22');
  const data = await approval(source, { startDate: '2027-04-05', endExclusive: '2027-04-09' });
  const original = await snapshot(), key = randomUUID();
  const { body } = await approve(data, key).expect(201);
  expect(body).toMatchObject({ amount: '-120.00', dueDate: '2027-05-01' });
  expect((await snapshot())[1]).toEqual(original[1]);
  await post('/api/refunds/' + body.adjustmentId + '/settle', {}).expect(201);
  expect((await approve(data, key).expect(201)).body).toEqual(body);
  const next = await preview(source, { startDate: '2027-04-11', endExclusive: '2027-04-15' }).expect(200);
  expect(next.body.before.financialPosition.netFinancialBalance).toBe('980.00');
  expect(next.body.effects.economicDifference).toBe('-120.00');
});

it('uses corrected Unlimited after SETTLE then reconstructs a second correction across a conversion', async () => {
  const { source, current } = await adapted();
  clock('2027-04-12');
  const data = await approval(source);
  const { body } = await approve(data).expect(201);
  expect(body.amount).toBe('120.00');
  const path = '/api/subscriptions/' + current + '/conversions/preview';
  expect((await post(path, { targetPlanId: eight.id }).expect(422)).body.code).toBe('UNPAID_POSITIVE_ADJUSTMENT');
  const receipt = { action: 'SETTLE', subscriptionId: body.rootSubscriptionId, adjustmentId: body.adjustmentId,
    amount: '120.00', currency: 'RON', evidence: randomUUID(), occurredAt: new Date().toISOString() };
  const key = randomUUID();
  await post(route, receipt).set('Idempotency-Key', key).expect(201);
  await convert(current, eight, '2027-04-21');
  await post(route, receipt).set('Idempotency-Key', key).expect(201);
  clock('2027-04-23');
  const next = await approval(current, { startDate: '2027-04-13', endExclusive: '2027-04-17' });
  const second = await approve(next).expect(201);
  expect(second.body.amount).toBe('-120.00');
  const rows = await db.contractCorrection.findMany({ where: { rootSubscriptionId: body.rootSubscriptionId } });
  expect(rows.find(r => r.adjustmentId === second.body.adjustmentId).previousAdjustmentId).toBe(body.adjustmentId);
});

it('waits for the member lock and authorizes again after revocation', async () => {
  const id = await buy(eight), actor = await session('MANAGER');
  clock('2027-04-10');
  const data = await approval(id), before = await snapshot();
  let pending;
  await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${member.id}::text, 1))`;
    pending = approve(data, randomUUID(), actor).then(r => r);
    await expect.poll(async () => (await tx.$queryRaw`SELECT count(*)::int AS n FROM pg_locks
      WHERE NOT granted AND locktype='advisory' AND pg_backend_pid()=ANY(pg_blocking_pids(pid))`)[0].n,
    { timeout: 3000 }).toBeGreaterThan(0);
    await tx.account.update({ where: { id: actor.id }, data: { enabled: false } });
  });
  expect((await pending).status).toBe(403);
  expect(await snapshot()).toEqual(before);
});

it('migrates a populated prior schema with a confirmed conversion and preserves immutability', async () => {
  const root = await buy(four);
  await convert(root, eight, '2027-04-04');
  const name = 'before_' + randomUUID().replaceAll('-', '');
  const url = new URL(process.env.DATABASE_URL);
  expect(url.pathname).toBe('/app_test');
  const conn = new pg.Client({ connectionString: url.href });
  await conn.connect();
  try {
    await conn.query(`CREATE SCHEMA "${name}"`);
    await conn.query(`SET search_path TO "${name}"`);
    const all = readdirSync('prisma/migrations').filter(n => /^\d/.test(n)).sort();
    const apply = n => conn.query(readFileSync('prisma/migrations/' + n + '/migration.sql', 'utf8'));
    const boundary = all.indexOf('20261220020000_contract_corrections');
    expect(boundary).toBeGreaterThan(0);
    for (const n of all.slice(0, boundary)) await apply(n);
    for (const [table, filter] of [
      ['Account', ''], ['Service', ''], ['SubscriptionPlan', ''],
      ['Subscription', 'WHERE "rootSubscriptionId"=$1'], ['SubscriptionConversion', 'WHERE "rootSubscriptionId"=$1'],
      ['FinancialEntry', 'WHERE "subscriptionId" IN (SELECT id FROM "Subscription")'],
    ]) {
      await conn.query(`INSERT INTO "${table}" SELECT (json_populate_record(NULL::"${table}",row_to_json(x))).*
        FROM "${schema}"."${table}" x ${filter}`, filter.includes('$1') ? [root] : []);
    }
    const read = async () => (await conn.query(`SELECT row_to_json(s) AS grant, row_to_json(c) AS sale,
      row_to_json(e) AS receipt FROM "Subscription" s LEFT JOIN "SubscriptionConversion" c ON c."sourceId"=s.id
      JOIN "FinancialEntry" e ON e."subscriptionId"=s.id ORDER BY e.id`)).rows;
    const before = await read();
    expect(before.some(row => row.sale && row.receipt)).toBe(true);
    await apply(all[boundary]);
    expect(await read()).toEqual(before);
    expect((await conn.query('SELECT * FROM "ContractCorrection"')).rowCount).toBe(0);
    for (const table of ['SubscriptionConversion', 'FinancialEntry']) {
      await expect(conn.query(`UPDATE "${table}" SET id=id`)).rejects.toMatchObject({ code: '23514' });
    }
  } finally {
    await conn.query('ROLLBACK');
    await conn.query(`DROP SCHEMA "${name}" CASCADE`);
    await conn.end();
  }
}, 30000);

it('rolls back both inserts on a snapshot mismatch and keeps the key reusable', async () => {
  const id = await buy(eight);
  clock('2027-04-10');
  const data = await approval(id), key = randomUUID(), before = await snapshot();
  let attempted = false;
  const fault = client(db.$extends({ query: { contractCorrection: {
    async create({ args, query }) {
      attempted = true;
      return query({ ...args, data: { ...args.data, contractNumerator: '1' } });
    },
  } } }));
  await fault.post(route).set('Cookie', manager.cookie + '; ' + csrf.headers['set-cookie'][0].split(';')[0])
    .set('Origin', origin).set('X-CSRF-Token', csrf.body.token).set('Idempotency-Key', key).send(data).expect(500);
  expect(attempted).toBe(true);
  expect(await snapshot()).toEqual(before);
  expect(await db.contractCorrection.count({ where: { rootSubscriptionId: id } })).toBe(0);
  const { body } = await approve(data, key).expect(201);
  for (const [model, where, change] of [
    ['contractCorrection', { adjustmentId: body.adjustmentId }, { contractNumerator: '1' }],
    ['financialAdjustment', { id: body.adjustmentId }, { reason: 'replacement' }],
    ['subscriptionFreeze', { id: body.freezeId }, { endExclusive: new Date('2027-04-07') }],
  ]) {
    await expect(db[model].update({ where, data: change })).rejects.toThrow(/immutable/i);
    await expect(db[model].delete({ where })).rejects.toThrow(/immutable/i);
  }
});

it('serializes competing managers and keeps one factual correction', async () => {
  const id = await buy(eight);
  clock('2027-04-10');
  const data = await approval(id), other = await session('MANAGER');
  const responses = await Promise.all([approve(data), approve(data, randomUUID(), other)]);
  expect(responses.map(r => r.status).sort()).toEqual([201, 409]);
  expect(responses.find(r => r.status === 409).body.code).toBe('FREEZE_OVERLAP');
  expect(await db.contractCorrection.count({ where: { rootSubscriptionId: id } })).toBe(1);
});

it('propagates a changed fractional remainder and corrected expiry into subsequent operations', async () => {
  const root = await buy(unlimited);
  const target = await convert(root, eight, '2027-04-11');
  clock('2027-04-12');
  const { body } = await approve(await approval(root)).expect(201);
  const row = await db.contractCorrection.findUniqueOrThrow({ where: { adjustmentId: body.adjustmentId } });
  const original = await db.subscriptionConversion.findUniqueOrThrow({ where: { targetId: target } });
  expect(row.remainderNumerator.mul(original.remainderDenominator)
    .equals(original.remainderNumerator.mul(row.remainderDenominator))).toBe(false);
  await convert(target, twelve, '2027-04-15');
  const next = await db.subscriptionConversion.findUniqueOrThrow({ where: { sourceId: target } });
  expect(next.previousNumerator.mul(row.remainderDenominator)
    .equals(row.remainderNumerator.mul(next.previousDenominator))).toBe(true);
  expect(next.snapshot.correctionId).toBe(body.adjustmentId);
});

it('applies a zero mixed correction to the portfolio and history without cash or reopening replaced grants', async () => {
  const { source, current } = await adapted();
  const end = await convert(current, eight, '2027-04-21');
  clock('2027-04-22');
  const data = await approval(source);
  const before = await snapshot();
  const { body } = await approve(data).expect(201);
  expect(body.amount).toBe('0.00');
  const after = await snapshot();
  for (const index of [0, 1, 2, 4, 6]) expect(after[index]).toEqual(before[index]);
  const portfolioRows = await db.$transaction(tx => portfolio(tx, member.id, '2027-05-03'));
  expect(portfolioRows.find(s => s.id === end)).toMatchObject({ state: 'ACTIVE', effectiveExpiry: '2027-05-05' });
  expect(portfolioRows.find(s => s.id === source).state).toBe('REPLACED');
  const history = await api.get('/api/me/subscriptions/' + source + '/conversions').set('Cookie', member.cookie).expect(200);
  expect(history.body.subscriptions.at(-1).effectiveExpiry).toBe('2027-05-05');
  for (const value of ['requestFingerprint', 'snapshot', 'operationKey', data.reason, data.previewVersion]) {
    expect(JSON.stringify(history.body)).not.toContain(value);
  }
  await freeze(end, '2027-05-02', '2027-05-06').expect(201);
});

it('C-011 consumes the active corrected grant after its original expiry', async () => {
  const { source, current } = await adapted();
  const end = await convert(current, eight, '2027-04-21');
  clock('2027-04-22');
  await approve(await approval(source)).expect(201);
  const context = { roles: ['MEMBER'], activeRole: 'MEMBER', accountId: member.id,
    tokenHash: hashToken(member.cookie.split('=')[1]) };
  const durationMinutes = (await db.service.findUniqueOrThrow({ where: { id: eight.serviceId },
    select: { durationMinutes: true } })).durationMinutes;
  const consume = selectedId => db.$transaction(tx => consumeSession(tx, context, {
    reservationId: randomUUID(), id: randomUUID(), serviceId: eight.serviceId, selectedId,
    classStart: new Date('2027-05-03T11:00:00Z'), durationMinutes,
  }));
  expect((await consume(null)).subscriptionId).toBe(end);
  expect((await consume(end)).subscriptionId).toBe(end);
});

it('applies two successive approvals on one grant and invalidates the old conversion quote', async () => {
  const root = await buy(eight);
  clock('2027-04-15');
  const path = '/api/subscriptions/' + root + '/conversions';
  const targetPlanId = twelve.id;
  const { body: quote } = await post(path + '/preview', { targetPlanId }).expect(200);
  const first = await approve(await approval(root)).expect(201);
  const second = await approve(await approval(root, { startDate: '2027-04-06', endExclusive: '2027-04-10' })).expect(201);
  expect(first.body.amount).toBe('0.00');
  expect(second.body.amount).toBe('0.00');
  const stale = await post(path, { targetPlanId, acceptedDifference: quote.difference,
    previewVersion: quote.previewVersion, paymentReceived: true }).expect(409);
  expect(stale.body.code).toBe('PREVIEW_STALE');
  await convert(root, twelve, '2027-04-16');
  const change = await db.subscriptionConversion.findUniqueOrThrow({ where: { sourceId: root } });
  expect(change.snapshot.correctionId).toBe(second.body.adjustmentId);
});

it('rejects a forged predecessor version in the conversion trigger and rolls back replacement', async () => {
  const root = await buy(unlimited);
  const target = await convert(root, eight, '2027-04-11');
  clock('2027-04-12');
  await approve(await approval(root)).expect(201);
  clock('2027-04-15');
  const path = '/api/subscriptions/' + target + '/conversions', targetPlanId = twelve.id;
  const { body } = await post(path + '/preview', { targetPlanId }).expect(200);
  const before = await snapshot();
  let attempted = false;
  const fault = client(db.$extends({ query: { subscriptionConversion: {
    async create({ args, query }) {
      attempted = true;
      args.data.snapshot.correctionId = null;
      return query(args);
    },
  } } }));
  await fault.post(path).set('Cookie', manager.cookie + '; ' + csrf.headers['set-cookie'][0].split(';')[0])
    .set('Origin', origin).set('X-CSRF-Token', csrf.body.token).set('Idempotency-Key', randomUUID())
    .send({ targetPlanId, previewVersion: body.previewVersion, acceptedDifference: body.difference,
      ...(body.financialAction === 'COLLECT' ? { paymentReceived: true } : {}) }).expect(500);
  expect(attempted).toBe(true);
  expect(await snapshot()).toEqual(before);
});

// Put the real writer first in PostgreSQL's member-lock queue; both requests
// must be waiting before we release it. No timing assumption about HTTP.
async function raceWriter(write, data, status = 409, code = 'PREVIEW_STALE') {
  let first, second;
  await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${member.id}::text, 1))`;
    const waiting = async () => (await tx.$queryRaw`SELECT count(*)::int AS n FROM pg_locks
      WHERE NOT granted AND locktype='advisory' AND pg_backend_pid()=ANY(pg_blocking_pids(pid))`)[0].n;
    first = write().then(r => r);
    await expect.poll(waiting, { timeout: 3000 }).toBe(1);
    second = approve(data).then(r => r);
    await expect.poll(waiting, { timeout: 3000 }).toBe(2);
  }, { timeout: 8000 });
  const [written, refused] = await Promise.all([first, second]);
  if (written.status !== undefined) expect(written.status).toBe(201);
  expect(refused.status).toBe(status);
  expect(refused.body.code).toBe(code);
}

it('reconstructs after a concurrent C-014 confirmation', async () => {
  const root = await buy(eight);
  clock('2027-04-15');
  const data = await approval(root), targetPlanId = twelve.id;
  const path = '/api/subscriptions/' + root + '/conversions';
  const { body } = await post(path + '/preview', { targetPlanId }).expect(200);
  await raceWriter(() => post(path, { targetPlanId, acceptedDifference: body.difference,
    previewVersion: body.previewVersion, paymentReceived: true }), data);
  expect(await db.contractCorrection.count({ where: { rootSubscriptionId: root } })).toBe(0);
});

it('rechecks the annual total after a concurrent C-008 on another purchase', async () => {
  const root = await buy(eight), other = await buy(twelve);
  clock('2027-04-10');
  const data = await approval(root);
  await raceWriter(() => freeze(other, '2027-04-11', '2027-04-16'), data);
  expect(await db.subscriptionFreeze.count({ where: { subscriptionId: root } })).toBe(0);
});

it('observes concurrent C-016 payment without losing or doubling the existing debt', async () => {
  const root = await buy(four);
  const source = await convert(root, unlimited, '2027-04-01');
  await convert(source, eight, '2027-04-21');
  clock('2027-04-22');
  const initial = await approval(source, { startDate: '2027-04-05', endExclusive: '2027-04-09' });
  const { body } = await approve(initial).expect(201);
  const next = await approval(source, { startDate: '2027-04-11', endExclusive: '2027-04-15' });
  await raceWriter(() => post('/api/refunds/' + body.adjustmentId + '/settle', {}), next);
  expect(await db.contractCorrection.count({ where: { rootSubscriptionId: root } })).toBe(1);
  expect(await db.financialEntry.count({ where: { subscriptionId: root, kind: 'REFUND' } })).toBe(1);
});

it('observes concurrent C-018 collection before attempting a second approval', async () => {
  const { source } = await adapted();
  clock('2027-04-13');
  const { body } = await approve(await approval(source)).expect(201);
  const next = await approval(source, { startDate: '2027-04-06', endExclusive: '2027-04-10' });
  await raceWriter(() => post(route, { subscriptionId: body.rootSubscriptionId, adjustmentId: body.adjustmentId,
    action: 'SETTLE', amount: '120.00', currency: 'RON', evidence: randomUUID(),
    occurredAt: new Date().toISOString() }), next);
  expect(await db.contractCorrection.count({ where: { rootSubscriptionId: body.rootSubscriptionId } })).toBe(1);
});

it('protects the debit committed by a waiting C-011 writer before approval', async () => {
  const id = await buy(eight);
  clock('2027-04-10');
  const data = await approval(id);
  const context = { roles: ['MEMBER'], activeRole: 'MEMBER', accountId: member.id,
    tokenHash: hashToken(member.cookie.split('=')[1]) };
  const durationMinutes = (await db.service.findUniqueOrThrow({ where: { id: eight.serviceId },
    select: { durationMinutes: true } })).durationMinutes;
  const write = async () => {
    const use = await db.$transaction(tx => consumeSession(tx, context, {
      reservationId: randomUUID(), id: randomUUID(), serviceId: eight.serviceId, selectedId: id,
      classStart: new Date('2027-04-03T11:00:00Z'), durationMinutes,
    }));
    expect(use.subscriptionId).toBe(id);
    return use;
  };
  await raceWriter(write, data, 422, 'AMBIGUOUS_ACCESS');
  expect(await db.subscriptionFreeze.count({ where: { subscriptionId: id } })).toBe(0);
  expect(await db.sessionCreditEntry.count({ where: { subscriptionId: id } })).toBe(1);
});

it('rejects a concurrent excess over 30 days and records only the explicitly approved excess', async () => {
  const root = await buy(eight), other = await buy(twelve);
  clock('2027-04-10');
  const data = await approval(root);
  await raceWriter(() => freeze(other, '2027-04-11', '2027-05-08'), data, 409, 'ANNUAL_LIMIT_EXCEEDED');
  expect(await db.subscriptionFreeze.count({ where: { subscriptionId: root } })).toBe(0);
  const revised = await approval(root, { overrideAnnualLimit: true });
  const { body } = await approve(revised).expect(201);
  expect(await db.subscriptionFreeze.findUniqueOrThrow({ where: { id: body.freezeId } }))
    .toMatchObject({ overrideAnnualLimit: true, excessDays: 1 });
});

it('keeps negative approvals separate across a local day boundary and invalidates yesterday’s due date', async () => {
  const root = await buy(four);
  const source = await convert(root, unlimited, '2027-04-01');
  await convert(source, eight, '2027-04-21');
  const fields = { startDate: '2027-04-05', endExclusive: '2027-04-09' };
  vi.setSystemTime(new Date('2027-04-21T20:59:59.999Z'));
  const yesterday = await approval(source, fields);
  vi.setSystemTime(new Date('2027-04-21T21:00:00.000Z'));
  expect((await approve(yesterday).expect(409)).body.code).toBe('PREVIEW_STALE');
  const first = await approve(await approval(source, fields)).expect(201);
  expect(first.body.dueDate).toBe('2027-05-01');
  const second = await approve(await approval(source, {
    startDate: '2027-04-11', endExclusive: '2027-04-15',
  })).expect(201);
  expect(second.body.financialPosition.netFinancialBalance).toBe('860.00');
  const result = await api.get('/api/refunds').query({ memberId: member.id }).set('Cookie', manager.cookie).expect(200);
  const pending = result.body.refunds.filter(r => r.origin === 'RETROACTIVE');
  expect(pending.map(r => r.id).sort()).toEqual([first.body.adjustmentId, second.body.adjustmentId].sort());
  expect(pending.every(r => r.amount === '120.00' && r.status === 'PENDING')).toBe(true);
});

it('D-054 explains an approved omitted freeze to its owner without exposing internal evidence', async () => {
  const id = await buy(eight);
  clock('2027-04-10');
  const data = await approval(id, { reason: 'Internal manager note for audit only' });
  const key = randomUUID();
  const { body: accepted } = await approve(data, key).expect(201);
  const path = '/api/me/subscriptions/' + id + '/conversions';
  const { body } = await api.get(path).set('Cookie', member.cookie).expect(200);
  expect(body.adjustments).toMatchObject([{ id: accepted.adjustmentId,
    explanation: 'Recalculare determinată de înregistrarea unei perioade de suspendare omise.' }]);
  for (const privateValue of [data.reason, data.previewVersion, key, manager.id, 'requestFingerprint',
    'operatorId', 'operationKey', 'snapshot', 'evidence', 'financialDeficit']) {
    expect(JSON.stringify(body)).not.toContain(privateValue);
  }
  const other = await session('MEMBER');
  await api.get(path).set('Cookie', other.cookie).expect(404);
});

it('rejects REPORT referencing a successful retroactive approval even without a cash entry', async () => {
  const subscriptionId = await buy(eight);
  clock('2027-04-10');
  const data = await approval(subscriptionId);
  const key = randomUUID();
  const { body } = await approve(data, key).expect(201);
  expect(body.amount).toBe('0.00');
  const before = await snapshot();
  await post(route, { action: 'REPORT', subscriptionId, originalOperationKey: key,
    amount: '50.00', currency: 'RON', evidence: randomUUID(), reason: 'Failed conversion',
    occurredAt: new Date().toISOString() }).expect(409, { code: 'KEY_CONFLICT' });
  expect(await snapshot()).toEqual(before);
  expect((await approve(data, key).expect(201)).body).toEqual(body);
});

it('P35-TW13 integrates a ten-day freeze, a paid upgrade and an independent ten-session pack', async () => {
  const ten = await db.subscriptionPlan.findUniqueOrThrow({ where: { catalogKey: 'ACADEMIC-GROUP-PACKAGE-10' } });
  const buyAndPay = async (plan, amount) => {
    const key = randomUUID();
    const payment = { amount, currency: 'RON' };
    const { body: { subscription } } = await post('/api/members/' + member.id + '/subscriptions',
      { planId: plan.id, payment }, desk).set('Idempotency-Key', key).expect(201);
    await post('/api/subscriptions/' + subscription.id + '/collections', payment, desk).set('Idempotency-Key', key).expect(201);
    return subscription;
  };
  const monthly = await buyAndPay(four, '270.00');
  vi.setSystemTime(new Date('2027-03-19T09:01:00Z'));
  const pack = await buyAndPay(ten, '620.00');
  const mine = '/api/me/subscriptions';
  const read = path => api.get(path).set('Cookie', member.cookie).expect(200);
  const credits = async sub => (await read(mine + '/' + sub.id + '/credits')).body;
  const durationMinutes = (await db.service.findUniqueOrThrow({ where: { id: four.serviceId },
    select: { durationMinutes: true } })).durationMinutes;
  const context = { roles: ['MEMBER'], activeRole: 'MEMBER', accountId: member.id,
    tokenHash: hashToken(member.cookie.split('=')[1]) };
  const use = (date, selectedId) => db.$transaction(tx => consumeSession(tx, context, {
    reservationId: randomUUID(), id: randomUUID(), serviceId: four.serviceId, selectedId,
    classStart: new Date(date + 'T09:00:00Z'), durationMinutes,
  }));
  expect(monthly.originalExpiryDate).toBe('2027-04-19');
  expect(pack.originalExpiryDate).toBe('2027-05-07');
  const { body: frozen } = await freeze(monthly.id, '2027-03-23', '2027-04-02').expect(201);
  expect(frozen).toMatchObject({ freeze: { days: 10 }, effectiveExpiry: '2027-04-29' });

  const path = '/api/subscriptions/' + monthly.id + '/conversions';
  const targetPlanId = unlimited.id;
  clock('2027-03-25');
  const suspended = await post(path + '/preview', { targetPlanId }, desk);
  expect(suspended.body).toMatchObject({ eligible: false, reasons: ['SUBSCRIPTION_FROZEN'] });
  expect((await use('2027-03-25')).subscriptionId).toBe(pack.id);
  clock('2027-04-03');
  expect((await use('2027-04-03', monthly.id)).subscriptionId).toBe(monthly.id);

  clock('2027-04-08');
  const { body: quote } = await post(path + '/preview', { targetPlanId }, desk).expect(200);
  expect(quote).toMatchObject({ eligible: true, direction: 'UPGRADE', consumedUnits: 1,
    grantedUnits: 4, unusedValue: '202.50', difference: '697.50', financialAction: 'COLLECT',
    sourceExpiry: '2027-04-29', targetExpiry: '2027-05-08', validityResetApplied: true });
  const { body: confirmed } = await post(path, { targetPlanId, previewVersion: quote.previewVersion,
    acceptedDifference: '697.50', paymentReceived: true }, desk).expect(201);
  expect(confirmed.destination).toMatchObject({ originalExpiryDate: '2027-05-08', planType: 'UNLIMITED' });
  const destination = confirmed.destination;

  clock('2027-04-09');
  expect((await use('2027-04-09')).subscriptionId).toBe(destination.id);
  const policy = value => {
    const req = api.put('/api/settings/consumption').set('Cookie', manager.cookie + '; ' + csrf.headers['set-cookie'][0].split(';')[0]);
    return req.set('Origin', origin).set('X-CSRF-Token', csrf.body.token)
      .send({ simultaneous: true, policy: value }).expect(200);
  };
  await policy('PACKAGE_FIRST');
  try {
    clock('2027-04-10');
    expect((await use('2027-04-10')).subscriptionId).toBe(pack.id);
    expect((await use('2027-04-10', destination.id)).subscriptionId).toBe(destination.id);
  } finally {
    await policy('UNLIMITED_FIRST');
  }
  expect(await credits(monthly)).toMatchObject({ state: 'REPLACED', consumed: 1, remaining: 3, available: 0 });
  expect(await credits(pack)).toMatchObject({ state: 'ACTIVE', consumed: 2, remaining: 8,
    available: 8, effectiveExpiry: '2027-05-07' });
  expect(await credits(destination)).toMatchObject({ state: 'ACTIVE', consumed: 2, effectiveExpiry: '2027-05-08' });

  const { body: chain } = await read(mine + '/' + monthly.id + '/conversions');
  expect(chain.subscriptions.map(sub => sub.id)).toEqual([monthly.id, destination.id]);
  expect(chain.conversions).toMatchObject([{ sourceId: monthly.id, targetId: destination.id, direction: 'UPGRADE' }]);
  expect(chain.entries.map(entry => entry.amount)).toEqual(['270.00', '697.50']);
  expect(chain.obligations).toEqual([]);

  const { body: finance } = await api.get('/api/members/' + member.id + '/financial-history')
    .set('Cookie', manager.cookie).expect(200);
  expect(finance.chains).toHaveLength(2);
  expect(finance.chains).toEqual(expect.arrayContaining([
    expect.objectContaining({ rootSubscriptionId: monthly.id, collected: '270.00',
      totalCollected: '967.50', netCashFlow: '967.50', totalRefundObligations: '0.00' }),
    expect.objectContaining({ rootSubscriptionId: pack.id, collected: '620.00',
      totalCollected: '620.00', netCashFlow: '620.00', totalRefundObligations: '0.00' }),
  ]));
  expect(finance.entries.map(entry => entry.amount)).toEqual(['270.00', '620.00', '697.50']);
  expect(finance.obligations).toEqual([]);

  clock('2027-05-07');
  expect(await credits(pack)).toMatchObject({ state: 'EXPIRED', remaining: 8, available: 0 });
  expect(await credits(destination)).toMatchObject({ state: 'ACTIVE' });
  clock('2027-05-08');
  expect(await credits(destination)).toMatchObject({ state: 'EXPIRED' });
});
