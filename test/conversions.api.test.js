import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { randomBytes, randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createApp } from '../server/app.js';
import { hashToken } from '../server/authorization.js';
import { migrateTestDatabase } from './migrate.js';
import { seedCatalog } from '../scripts/seed-catalog.js';
import { seedAcademicCatalog } from '../scripts/seed-academic-catalog.js';
import { activateSubscription, studioDate } from '../server/subscriptions.js';

const origin = 'http://localhost:3000';
const authSecret = randomBytes(32).toString('hex');
const client = db => request(createApp({ db, origin, authSecret }));
// The API commits purchases across connections. Keep its catalog private even
// while other suites seed and count all NOR products in the default schema.
const schema = 'api_' + randomUUID().replaceAll('-', '');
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
  await seedCatalog(db);
  await seedAcademicCatalog(db);
  for (const plan of await db.subscriptionPlan.findMany({ include: { service: true } })) {
    const key = [plan.service.type, plan.type, plan.sessionLimit].join('/');
    plans.set(key, plan);
    if (plan.sessionLimit === 1) continue;
    if (plan.type === 'OFF_PEAK') await db.offPeakWindow.create({ data: {
      planId: plan.id, weekday: 1, startMinute: 600, endMinute: 660,
    } });
    sources.set(key, await purchase(plan));
  }
}, 30000);

afterAll(async () => {
  if (!db) return;
  try {
    await db.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
  } finally {
    await db.$disconnect();
  }
});

const plans = new Map(), sources = new Map();
const four = 'GROUP/PACKAGE/4', eight = 'GROUP/PACKAGE/8', twelve = 'GROUP/PACKAGE/12';
const off = 'GROUP/OFF_PEAK/4';
const today = studioDate(new Date());
const day = n => new Date(+new Date(today) + n * 86400000);
async function purchase(plan, paid = true) {
  const sub = await activateSubscription(db, member.id, plan.id, new Date());
  if (paid) await db.financialEntry.create({ data: {
    operatorId: desk.id, subscriptionId: sub.id, operationKey: randomUUID(), kind: 'COLLECTION',
    currency: plan.currency, amount: plan.price, occurredAt: new Date(),
  } });
  return sub;
}

const path = sub => '/api/subscriptions/' + sub.id + '/conversions/preview';
function preview(sub, target, actor = member, extra = {}) {
  return api.post(path(sub)).set('Cookie', actor.cookie + '; ' + csrf.headers['set-cookie'][0].split(';')[0])
    .set('Origin', origin).set('X-CSRF-Token', csrf.body.token).send({ targetPlanId: target.id, ...extra });
}

const products = ['PACKAGE/4','PACKAGE/8','PACKAGE/12','PACKAGE/10','OFF_PEAK/4','OFF_PEAK/8','OFF_PEAK/12','UNLIMITED/'];
const pairs = ['GROUP','INDIVIDUAL'].flatMap(service => products.flatMap(a =>
  products.filter(b => b !== a).map(b => [service + '/' + a, service + '/' + b])));
it.each(pairs)('previews %s → %s from purchased and current terms', async (a,b) => {
  const from = plans.get(a), to = plans.get(b);
  const { body } = await preview(sources.get(a), to, desk).expect(200);
  const down = from.price.gt(to.price);
  expect(body).toMatchObject({ eligible: true, sourceOrigin: from.source, targetOrigin: to.source,
    direction: down ? 'DOWNGRADE' : 'UPGRADE', managerApprovalRequired: down, validityResetApplied: true,
    difference: to.price.minus(from.price).toFixed(2), targetSessionLimit: to.sessionLimit,
    sourceReferencePrice: from.price.toFixed(2), targetReferencePrice: to.price.toFixed(2),
    financialAction: down ? 'REFUND' : 'COLLECT', previewVersion: expect.any(String) });
});

it('checks owner, active role, CSRF and rejects client calculations', async () => {
  const sub = sources.get(four), target = plans.get(eight);
  await api.post(path(sub)).send({ targetPlanId: target.id }).expect(401);
  await preview(sub,target,await session('MEMBER')).expect(404);
  await preview(sub,target,instructor).expect(403);
  await preview(sub,target).unset('X-CSRF-Token').expect(403);
  await preview(sub,target,desk,{ mode: 'MONTHLY' }).expect(400);
  await preview(sub,{ id: 'bad' }).expect(400);
  await preview(sub,{ id: randomUUID() }).expect(404);
  await preview(sub,target,manager).expect(200);
});

it.each([[four,'SAME_PRODUCT'],['INDIVIDUAL/PACKAGE/8','INCOMPATIBLE_SERVICE'],
  ['GROUP/PACKAGE/1','SINGLE_SESSION_NOT_CONVERTIBLE'],['GROUP/OFF_PEAK/1','SINGLE_SESSION_NOT_CONVERTIBLE']])(
  'rejects %s', async (key,code) => {
    expect((await preview(sources.get(four),plans.get(key)).expect(422)).body).toMatchObject({ eligible: false, code });
  });

it('keeps simulations stable and read-only, revising the version for catalog and freeze changes', async () => {
  const sub = await purchase(plans.get(twelve)), target = plans.get(four);
  const read = async () => (await preview(sub,target).expect(200)).body;
  const before = await db.subscription.count();
  const first = await read();
  expect(await read()).toEqual(first);
  expect(await db.subscription.count()).toBe(before);
  expect(await db.subscriptionConversion.count()).toBe(0);
  expect(await db.financialEntry.count({ where: { subscriptionId: sub.id } })).toBe(1);
  const where = { id: target.id };
  await db.subscriptionPlan.update({ where, data: { price: '275' } });
  try {
    expect((await read()).previewVersion).not.toBe(first.previewVersion);
  } finally {
    await db.subscriptionPlan.update({ where, data: { price: target.price } });
  }
  for (const n of [2,45]) await db.subscriptionFreeze.create({ data: {
    subscriptionId: sub.id, createdById: manager.id, startDate: day(n), endExclusive: day(n+4),
  } });
  const result = await read();
  expect(result.previewVersion).not.toBe(first.previewVersion);
  expect(result.freezesToKeep).toHaveLength(1);
  expect(result.freezesToCancel).toHaveLength(1);
  expect(await db.subscriptionFreeze.count({ where: { subscriptionId: sub.id, processedAt: null } })).toBe(2);
});

it('does not pool receipts, bypass a freeze or accept unknown terms', async () => {
  const target = plans.get(eight);
  const unpaid = await purchase(plans.get(four),false);
  expect((await preview(unpaid,target).expect(422)).body.code).toBe('UNVERIFIED_FINANCIAL_BASIS');
  const sub = await purchase(plans.get(four));
  await db.subscriptionFreeze.create({ data: {
    subscriptionId: sub.id, createdById: manager.id, startDate: day(0), endExclusive: day(4),
  } });
  expect((await preview(sub,target).expect(422)).body.code).toBe('SUBSCRIPTION_FROZEN');
  const legacy = await db.subscription.create({ data: { accountId: member.id, planId: sub.planId,
    startDate: day(0), originalExpiryDate: day(30) } });
  expect((await preview(legacy,target).expect(422)).body.code).toBe('UNKNOWN_CONTRACT_TERMS');
});

it('prices net sessions, including a downgrade with payment, and rejects exhaustion', async () => {
  const sub = await purchase(plans.get(eight));
  for (let i=1; i<=8; i++) {
    await db.sessionCreditEntry.create({ data: { id: randomUUID(), reservationId: randomUUID(),
      subscriptionId: sub.id, serviceId: sub.serviceId, kind: 'USE', classStart: new Date(), createdById: member.id } });
    if (i===3) expect((await preview(sub,plans.get(twelve)).expect(200)).body).toMatchObject({
      unitValue:'62.50', consumedValue:'187.50', unusedValue:'312.50', difference:'427.50' });
    if (i===4) expect((await preview(sub,plans.get(four),desk).expect(200)).body).toMatchObject({
      difference:'20.00', managerApprovalRequired:true, direction:'DOWNGRADE' });
  }
  expect((await preview(sub,plans.get(four)).expect(422)).body.code).toBe('SUBSCRIPTION_EXHAUSTED');
});

it('excludes unconfigured destinations but preserves previously purchased windows', async () => {
  const plan = plans.get(off);
  await db.offPeakWindow.deleteMany({ where: { planId: plan.id } });
  expect((await preview(sources.get(four),plan).expect(422)).body.code).toBe('OFF_PEAK_NOT_CONFIGURED');
  await preview(sources.get(off),plans.get(four)).expect(200);
});

it('requires a manager for refunds even for an equivalent reference price', async () => {
  const { needsManager } = await import('../server/conversions.js');
  for (const direction of ['UPGRADE','DOWNGRADE','EQUIVALENT']) {
    for (const settlement of [-1n,0n,1n]) {
      expect(needsManager(direction, settlement)).toBe(direction === 'DOWNGRADE' || settlement < 0n);
    }
  }
});

it('blocks unresolved future reservations and ambiguous same-day Unlimited usage', async () => {
  for (const [key, classStart] of [[four,day(1)],['GROUP/UNLIMITED/',new Date()]]) {
    const sub = await purchase(plans.get(key));
    await db.sessionCreditEntry.create({ data: { id: randomUUID(), reservationId: randomUUID(),
      subscriptionId: sub.id, serviceId: sub.serviceId, kind: 'USE', classStart, createdById: member.id } });
    expect((await preview(sub,plans.get(twelve)).expect(422)).body.code).toBe('AMBIGUOUS_ACCESS');
  }
});

it('debits a selected off-peak purchase using its snapshot after catalog windows change', async () => {
  const { sessionContext } = await import('../server/authorization.js');
  const { consumeSession } = await import('../server/session-credits.js');
  const context = await sessionContext(db, member.cookie.split('=')[1]);
  const sub = sources.get(off);
  const monday = day(8 - day(0).getUTCDay());
  const booking = { serviceId: sub.serviceId, selectedId: sub.id };
  const use = time => db.$transaction(tx => consumeSession(tx, context, {
    ...booking, id: randomUUID(), reservationId: randomUUID(), classStart: time,
  }));
  const start = new Date(monday.toISOString().slice(0,10) + 'T10:10:00Z');
  // Convert the synthetic Monday 10:10 local start using that Monday's UTC offset.
  const localHour = new Intl.DateTimeFormat('sv-SE', { hour: '2-digit', timeZone: 'Europe/Bucharest' });
  const offset = Number(localHour.format(start)) - start.getUTCHours();
  start.setUTCHours(10 - offset);
  await expect(use(new Date(+start + 1))).rejects.toThrow('INELIGIBLE');
  expect((await use(start)).subscriptionId).toBe(sub.id);
});

it('checks prior funding and retains expiry on a second same-day conversion to adapted Unlimited', async () => {
  const root = await purchase(plans.get(four));
  const next = await purchase(plans.get(eight),false);
  await db.subscription.update({ where: { id: next.id }, data: { rootSubscriptionId: root.id } });
  await db.subscription.update({ where: { id: root.id }, data: { replacedAt: next.activatedAt } });
  const change = await db.subscriptionConversion.create({ data: {
    operatorId: desk.id, operatorRole: 'RECEPTIONIST', operationKey: randomUUID(), accountId: member.id,
    rootSubscriptionId: root.id, serviceId: root.serviceId, sourceId: root.id, targetId: next.id,
    resetApplied: true, confirmedAt: next.activatedAt, effectiveDate: next.startDate,
    sourceExpiry: root.originalExpiryDate, targetExpiry: next.originalExpiryDate, direction: 'UPGRADE',
    sourceReferencePrice: '270', targetReferencePrice: '500', currency: 'RON', grantedUnits: 4, consumedUnits: 0,
    differenceNumerator: '23000', differenceDenominator: '1', previousNumerator: '0', previousDenominator: '1',
    remainderNumerator: '0', remainderDenominator: '1', settlement: '230', snapshot: { acceptedDifference: '230.00' },
  } });
  const target = plans.get('GROUP/UNLIMITED/');
  await preview(root,target).expect(409);
  expect((await preview(next,target).expect(422)).body.code).toBe('UNVERIFIED_FINANCIAL_BASIS');
  await db.financialEntry.create({ data: { operatorId: desk.id, subscriptionId: next.id,
    conversionId: change.id, operationKey: randomUUID(), kind: 'COLLECTION', amount: '230',
    currency: 'RON', occurredAt: next.activatedAt } });
  const { body } = await preview(next,target).expect(200);
  expect(body).toMatchObject({ validityResetApplied: false, targetActiveDays: 42,
    targetExpiry: next.originalExpiryDate.toISOString().slice(0,10), direction: 'UPGRADE' });
  const value = body.exactBani.targetContractValue;
  expect(BigInt(value.numerator)*BigInt(body.targetReferenceDays)).toBe(90000n*42n*BigInt(value.denominator));
});

it('changes version for consumption but not for independent purchases or a new source tariff', async () => {
  const sub = await purchase(plans.get(four));
  const read = async () => (await preview(sub,plans.get(twelve)).expect(200)).body;
  const before = await read();
  await purchase(plans.get(eight));
  const where = { id: sub.planId };
  await db.subscriptionPlan.update({ where, data: { price: '800' } });
  try {
    expect(await read()).toEqual(before);
    await db.sessionCreditEntry.create({ data: { id: randomUUID(), reservationId: randomUUID(),
      subscriptionId: sub.id, serviceId: sub.serviceId, kind: 'USE', classStart: new Date(), createdById: member.id } });
    expect((await read()).previewVersion).not.toBe(before.previewVersion);
  } finally {
    await db.subscriptionPlan.update({ where, data: { price: '270' } });
  }
});

it('rejects expired sources and malformed historical off-peak windows', async () => {
  const sub = await activateSubscription(db, member.id, plans.get(four).id, day(-80));
  expect((await preview(sub,plans.get(twelve)).expect(422)).body.code).toBe('SUBSCRIPTION_EXPIRED');
  const source = sources.get('GROUP/OFF_PEAK/12');
  await db.subscription.update({ where: { id: source.id }, data: { offPeakWindows: [{}] } });
  expect((await preview(source,plans.get(twelve)).expect(422)).body.code).toBe('OFF_PEAK_NOT_CONFIGURED');
});

it('preserves reset and manager approval on a zero downgrade using net credits', async () => {
  const sub = await purchase(plans.get(eight));
  const where = { id: plans.get(four).id };
  await db.subscriptionPlan.update({ where, data: { price: '250' } });
  try {
    for (let n = 0; n < 5; n++) {
      const row = { reservationId: randomUUID(), subscriptionId: sub.id, serviceId: sub.serviceId,
        classStart: n ? new Date() : day(4), createdById: member.id };
      const use = await db.sessionCreditEntry.create({ data: { ...row, id: randomUUID(), kind: 'USE' } });
      if (!n) await db.sessionCreditEntry.create({ data: { ...row, id: randomUUID(), kind: 'REFUND',
        originalKind: 'USE', reversalOfId: use.id, cancelledAt: new Date() } });
    }
    expect((await preview(sub,plans.get(four),desk).expect(200)).body).toMatchObject({
      consumedUnits: 4, difference: '0.00', financialAction: 'NONE', direction: 'DOWNGRADE',
      managerApprovalRequired: true, validityResetApplied: true,
    });
  } finally {
    await db.subscriptionPlan.update({ where, data: { price: '270' } });
  }
});
