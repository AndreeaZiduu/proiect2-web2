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

it('keeps opposite differences and leaves recognition unresolved (Q-020)', async () => {
  const { source, current } = await adapted();
  await convert(current, eight, '2027-04-21');
  const old = await snapshot();
  const { body } = await preview(source).expect(200);
  expect(body.effects.settlementChanges.map(c => c.difference)).toEqual(['120.00', '-120.00']);
  expect(body.effects).toMatchObject({ mixedSigns: true, economicDecisionRequired: true });
  expect(body.effects).not.toHaveProperty('additionalRefundObligations');
  expect(body.effects).not.toHaveProperty('additionalCollectionsRequired');
  expect(body.corrected.financialPosition).toBeNull();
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
