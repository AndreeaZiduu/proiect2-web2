import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient } from '@prisma/client';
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
  const durationMinutes = (await db.service.findUniqueOrThrow({ where: { id: sub.serviceId },
    select: { durationMinutes: true } })).durationMinutes;
  const booking = { serviceId: sub.serviceId, selectedId: sub.id };
  const use = time => db.$transaction(tx => consumeSession(tx, context, {
    ...booking, id: randomUUID(), reservationId: randomUUID(), classStart: time, durationMinutes,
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

// C-014 shares the isolated PostgreSQL catalog, sessions and HTTP client above.
function post(url, actor, key, body) {
  return api.post(url).set('Cookie', actor.cookie + '; ' + csrf.headers['set-cookie'][0].split(';')[0])
    .set('Origin', origin).set('X-CSRF-Token', csrf.body.token).set('Idempotency-Key', key).send(body);
}

async function offer(sub, product) {
  const { body: quote } = await preview(sub, plans.get(product)).expect(200);
  const { targetPlanId, previewVersion, difference: acceptedDifference } = quote;
  const body = { targetPlanId, previewVersion, acceptedDifference };
  if (quote.financialAction === 'COLLECT') body.paymentReceived = true;
  const key = randomUUID();
  const confirm = (actor = manager, changes = {}, operation = key, source = sub) =>
    post('/api/subscriptions/' + source.id + '/conversions', actor, operation, { ...body, ...changes });
  return { quote, confirm, key };
}

async function debit(sub, classStart = new Date()) {
  return db.sessionCreditEntry.create({ data: { id: randomUUID(), reservationId: randomUUID(), kind: 'USE',
    subscriptionId: sub.id, serviceId: sub.serviceId, classStart, createdById: member.id } });
}

async function freeze(sub, n) {
  return db.subscriptionFreeze.create({ data: { subscriptionId: sub.id, createdById: manager.id,
    startDate: day(n), endExclusive: day(n + 4) } });
}

it('C-014 validates credentials, request and acceptance without consuming the key or source', async () => {
  const sub = await purchase(plans.get(four));
  const { confirm } = await offer(sub, eight);
  const url = '/api/subscriptions/' + sub.id + '/conversions';
  await api.post(url).expect(401);
  await api.post(url).set('Cookie', manager.cookie).expect(403);
  for (const actor of [member, instructor]) await confirm(actor).expect(403);
  await confirm(desk, {}, 'invalid').expect(400);
  for (const changes of [{ effectiveDate: today }, { acceptedDifference: 230 }, { previewVersion: '' },
    { targetPlanId: 'invalid' }, { paymentReceived: 'true' }]) await confirm(desk, changes).expect(400);
  expect((await confirm(desk, { paymentReceived: false }).expect(422)).body.code).toBe('PAYMENT_CONFIRMATION_REQUIRED');
  expect((await confirm(desk, { acceptedDifference: '0.00' }).expect(409)).body)
    .toMatchObject({ code: 'PREVIEW_STALE', reason: 'ACCEPTED_DIFFERENCE_MISMATCH' });
  expect((await confirm(desk, { previewVersion: 'old' }).expect(409)).body.code).toBe('PREVIEW_STALE');
  expect((await db.subscription.findUnique({ where: { id: sub.id } })).replacedAt).toBeNull();
  await confirm(desk).expect(201);
});

it.each(['use','freeze','price','window','frozen','exhausted','basis'])('C-014 revalidates %s', async change => {
  const sub = await purchase(plans.get(four));
  const { confirm } = await offer(sub, change === 'window' ? 'GROUP/OFF_PEAK/8' : eight);
  const where = { id: plans.get(eight).id };
  let window;
  if (change === 'use') await debit(sub);
  if (change === 'exhausted') for (let i = 0; i < 4; i++) await debit(sub);
  if (change === 'freeze' || change === 'frozen') await freeze(sub, change === 'freeze' ? 3 : 0);
  if (change === 'basis') await db.financialEntry.create({ data: { subscriptionId: sub.id, operatorId: desk.id,
    kind: 'COLLECTION', amount: '1', currency: 'RON', operationKey: randomUUID(), occurredAt: new Date() } });
  if (change === 'price') await db.subscriptionPlan.update({ where, data: { price: '501' } });
  if (change === 'window') window = await db.offPeakWindow.create({ data: {
    planId: plans.get('GROUP/OFF_PEAK/8').id, weekday: 3, startMinute: 600, endMinute: 660 } });
  try {
    const reason = { frozen: 'SUBSCRIPTION_FROZEN', exhausted: 'SUBSCRIPTION_EXHAUSTED',
      basis: 'UNVERIFIED_FINANCIAL_BASIS' }[change];
    expect((await confirm().expect(reason ? 422 : 409)).body.code).toBe(reason ?? 'PREVIEW_STALE');
    expect(await db.subscriptionConversion.count({ where: { sourceId: sub.id } })).toBe(0);
  } finally {
    if (window) await db.offPeakWindow.delete({ where: { id: window.id } });
    if (change === 'price') await db.subscriptionPlan.update({ where, data: { price: plans.get(eight).price } });
  }
});

it('C-014 collects 427.50 once, replaces only the selected grant even with simultaneous disabled', async () => {
  const sub = await purchase(plans.get(eight));
  for (let i = 0; i < 3; i++) await debit(sub);
  const { confirm, key } = await offer(sub, twelve);
  const other = await purchase(plans.get('GROUP/PACKAGE/10'));
  const settings = simultaneous => db.consumptionSettings.update({ where: { id: 1 }, data: { simultaneous } });
  await settings(false);
  try {
    const [a,b] = await Promise.all([confirm(desk).expect(201), confirm(desk).expect(201)]);
    expect(a.body).toEqual(b.body);
    expect(a.body).toMatchObject({ destination: { state: 'ACTIVE', initialSessionLimit: 12 },
      financial: { difference: '427.50' } });
    const row = await db.subscriptionConversion.findUnique({ where: { sourceId: sub.id }, include: { movement: true } });
    expect(row.movement.amount.toFixed(2)).toBe('427.50');
    expect(row.movement.occurredAt).toEqual(row.confirmedAt);
    expect(+row.movement.recordedAt).toBeGreaterThanOrEqual(+row.confirmedAt);
    expect(await db.subscription.findUnique({ where: { id: other.id } })).toEqual(other);
    await confirm(desk, { targetPlanId: other.planId }).expect(409);
    await confirm(desk, {}, key, other).expect(409);
    expect((await confirm(desk, {}, randomUUID()).expect(409)).body.code).toBe('SUBSCRIPTION_REPLACED');
    const read = url => api.get(url).set('Cookie',member.cookie).expect(200);
    const list = (await read('/api/me/subscriptions')).body.subscriptions;
    expect(list.find(x => x.id === sub.id).state).toBe('REPLACED');
    expect(list.find(x => x.id === row.targetId).state).toBe('ACTIVE');
    expect((await read('/api/me/subscriptions/' + sub.id + '/credits')).body).toMatchObject({
      state: 'REPLACED', remaining: 5, available: 0 });
  } finally { await settings(true); }
});

it('C-014 uses the exact adapted Unlimited contract and carry across repeated conversions', async () => {
  const root = await purchase(plans.get(four));
  const first = await offer(root, eight);
  const b = (await first.confirm(desk).expect(201)).body.destination;
  const next = await offer(b, 'GROUP/UNLIMITED/');
  const c = (await next.confirm(desk).expect(201)).body.destination;
  const grant = await db.subscription.findUnique({ where: { id: c.id }, include: { incoming: { include: { movement: true } } } });
  expect(grant.purchasePrice.toFixed(2)).toBe('900.00');
  expect(grant.rootSubscriptionId).toBe(root.id);
  expect(grant.grantedActiveDays).toBe(42);
  expect(grant.incoming.resetApplied).toBe(false);
  const value = next.quote.exactBani.targetContractValue;
  expect(BigInt(value.numerator) * BigInt(grant.referenceDays)).toBe(90000n * 42n * BigInt(value.denominator));
  expect(grant.incoming.movement.amount.toFixed(2)).toBe(next.quote.difference);
  const back = await offer(c, four);
  expect(back.quote.exactBani.sourceContractValue).toEqual(value);
  expect(back.quote.exactBani.previousRemainder).toEqual(next.quote.exactBani.remainder);
  expect(back.quote.difference).toBe((-230 - Number(next.quote.difference)).toFixed(2));
  await back.confirm(desk).expect(403);
  const d = (await back.confirm().expect(201)).body.destination;
  const obligation = await db.refundObligation.findFirst({ where: { conversion: { sourceId: c.id } } });
  expect(obligation.dueDate).toEqual(day(9));
  expect(obligation.amount.toFixed(2)).toBe(back.quote.difference.slice(1));
  expect(obligation.settlementId).toBeNull();
  expect((await offer(d, eight)).quote.difference).toBe('230.00');
  expect((await first.confirm(desk).expect(201)).body.destination).toEqual(b);
  expect(await db.subscriptionConversion.count({ where: { rootSubscriptionId: root.id, resetApplied: true } })).toBe(1);
});

it.each(['250','270','500'])('C-014 separates direction and payment at %s', async price => {
  const sub = await purchase(plans.get(eight));
  for (let i = 0; i < (price === '500' ? 0 : 4); i++) await debit(sub);
  const where = { id: plans.get(four).id };
  await db.subscriptionPlan.update({ where, data: { price } });
  try {
    const { confirm } = await offer(sub, four);
    if (price !== '500') await confirm(desk).expect(403);
    const actor = price === '500' ? desk : manager;
    if (price !== '270') await confirm(actor, { paymentReceived: true }).expect(400);
    await confirm(actor).expect(201);
    const row = await db.subscriptionConversion.findUnique({ where: { sourceId: sub.id }, include: { movement: true, refund: true } });
    expect(Boolean(row.movement)).toBe(price === '270');
    expect(row.refund).toBeNull();
  } finally { await db.subscriptionPlan.update({ where, data: { price: plans.get(four).price } }); }
});

it('C-014 transfers once, cancels and releases future days without changing freeze history', async () => {
  const sub = await purchase(plans.get(twelve));
  const keep = await freeze(sub, 2), cancel = await freeze(sub, 45);
  const history = async s => (await api.get('/api/me/subscriptions/' + s.id + '/freezes')
    .set('Cookie', member.cookie).expect(200)).body;
  const total = h => h.annualUsage.reduce((sum, year) => sum + year.usedDays, 0);
  const before = total(await history(sub));
  const op = await offer(sub, four);
  const b = (await op.confirm().expect(201)).body.destination;
  const rows = await db.subscriptionFreeze.findMany({ where: { subscriptionId: sub.id } });
  expect(rows.find(x => x.id === keep.id).transferredToId).toBeTruthy();
  expect(rows.find(x => x.id === cancel.id).cancellationReason).toBeTruthy();
  expect((await history(sub)).freezes).toHaveLength(2);
  expect(total(await history(sub))).toBe(before - 4);
  expect((await history(b)).effectiveExpiry).toBe(op.quote.targetExpiry);
  const c = (await (await offer(b,eight)).confirm().expect(201)).body.destination;
  expect(total(await history(c))).toBe(before - 4);
  expect((await history(c)).effectiveExpiry).toBe(op.quote.targetExpiry);
  await post('/api/subscriptions/' + sub.id + '/freezes', manager, randomUUID(), {
    startDate: day(10).toISOString().slice(0,10), endExclusive: day(14).toISOString().slice(0,10),
  }).expect(409);
});

it('C-014 serializes competing keys, reauthorizes manager-only replay and blocks incident keys', async () => {
  const sub = await purchase(plans.get(eight));
  const actor = await session('MANAGER',['MANAGER','RECEPTIONIST']);
  const { confirm, key } = await offer(sub, four);
  const incident = randomUUID();
  await post('/api/financial-reconciliations', manager, randomUUID(), { action: 'REPORT', subscriptionId: sub.id,
    amount: '1.00', currency: 'RON', evidence: randomUUID(), occurredAt: new Date().toISOString(),
    reason: 'test', originalOperationKey: incident }).expect(201);
  await confirm(actor, {}, incident).expect(409);
  const second = randomUUID();
  const results = await Promise.all([confirm(actor), confirm(actor, {}, second)]);
  expect(results.map(x => x.status).sort()).toEqual([201,409]);
  await db.session.updateMany({ where: { accountId: actor.id }, data: { activeRole: 'RECEPTIONIST' } });
  await confirm(actor, {}, results[0].status === 201 ? key : second).expect(403);
  expect(await db.refundObligation.count({ where: { conversion: { sourceId: sub.id } } })).toBe(1);
});

it.each(['SubscriptionConversion','SubscriptionFreeze','FinancialEntry','RefundObligation'])(
  'C-014 rolls back every write on a real PostgreSQL %s failure', async table => {
    const refund = table === 'RefundObligation';
    const sub = await purchase(plans.get(refund ? eight : four));
    const interval = await freeze(sub, 2);
    const { confirm } = await offer(sub, refund ? four : eight);
    const state = async () => [
      await db.subscription.findMany({ where: { rootSubscriptionId: sub.id }, include: { outgoing: true } }),
      await db.subscriptionFreeze.findUnique({ where: { id: interval.id } }),
      await db.subscriptionFreeze.count(), await db.financialEntry.count(), await db.refundObligation.count(),
    ];
    const before = await state();
    // NOT VALID preserves existing rows but rejects the next insert/update in this private schema.
    await db.$executeRawUnsafe('ALTER TABLE "' + table + '" ADD CONSTRAINT test_abort CHECK (false) NOT VALID');
    try {
      await confirm().expect(500);
      expect(await state()).toEqual(before);
    } finally { await db.$executeRawUnsafe('ALTER TABLE "' + table + '" DROP CONSTRAINT test_abort'); }
    await confirm().expect(201);
  });

it.each(['settings','role','price','freeze','use','refund','activation','collection'])(
  'C-014 waits for concurrent %s and decides on the committed state', async change => {
    const { lockMember } = await import('../server/subscriptions.js');
    const { sessionContext } = await import('../server/authorization.js');
    const { consumeSession, refundSession } = await import('../server/session-credits.js');
    const context = await sessionContext(db, member.cookie.split('=')[1]);
    const sub = await purchase(plans.get(four));
    const actor = await session('RECEPTIONIST',['RECEPTIONIST','INSTRUCTOR']);
    const use = change === 'refund' ? await debit(sub) : null;
    const { confirm } = await offer(sub, eight);
    const where = { id: plans.get(eight).id };
    let pending;
    try {
      await db.$transaction(async tx => {
        if (change === 'settings') await tx.$executeRaw`UPDATE "ConsumptionSettings" SET simultaneous = false`;
        if (change === 'role') await tx.session.updateMany({ where: { accountId: actor.id }, data: { activeRole: 'INSTRUCTOR' } });
        if (change === 'price') await tx.subscriptionPlan.update({ where, data: { price: '501' } });
        if (change === 'activation') await activateSubscription(tx, member.id, plans.get(twelve).id, new Date());
        if (change === 'use') await consumeSession(tx, context, { id: randomUUID(), reservationId: randomUUID(),
          serviceId: sub.serviceId, selectedId: sub.id, classStart: new Date(), durationMinutes: sub.durationMinutes });
        if (change === 'refund') await refundSession(tx, context, { id: randomUUID(), reservationId: use.reservationId,
          cancelledAt: new Date(+use.classStart - 86400000) });
        if (change === 'freeze' || change === 'collection') {
          await lockMember(tx, member.id);
          if (change === 'freeze') await tx.subscriptionFreeze.create({ data: {
            subscriptionId: sub.id, createdById: manager.id, startDate: day(5), endExclusive: day(9) } });
          else await tx.financialEntry.create({ data: { subscriptionId: sub.id, operatorId: desk.id,
            kind: 'COLLECTION', amount: '1', currency: 'RON', operationKey: randomUUID(), occurredAt: new Date() } });
        }
        pending = confirm(actor).then(r => r.status);
        await expect.poll(async () => {
          const [row] = await tx.$queryRaw`SELECT count(*)::int AS n FROM pg_stat_activity
            WHERE pid <> pg_backend_pid() AND pg_backend_pid() = ANY(pg_blocking_pids(pid))`;
          return row.n;
        }, { timeout: 2000 }).toBeGreaterThan(0);
      });
      expect(await pending).toBe(({ settings: 201, activation: 201, role: 403, collection: 422 })[change] ?? 409);
    } finally {
      if (pending) await pending;
      if (change === 'price') await db.subscriptionPlan.update({ where, data: { price: plans.get(eight).price } });
      if (change === 'settings') await db.consumptionSettings.update({ where: { id: 1 }, data: { simultaneous: true } });
    }
  });

it('C-014 links contractual history while C-006 replays the original receipt', async () => {
  const key = randomUUID();
  const payment = { amount: '270.00', currency: 'RON' };
  const activate = () => post('/api/members/' + member.id + '/subscriptions', desk, key,
    { planId: plans.get(four).id, payment });
  const first = (await activate().expect(201)).body;
  const sub = first.subscription;
  await post('/api/subscriptions/' + sub.id + '/collections', desk, key, payment).expect(201);
  const target = (await (await offer(sub,eight)).confirm().expect(201)).body.destination;
  const list = (await api.get('/api/me/subscriptions').set('Cookie', member.cookie).expect(200)).body.subscriptions;
  expect(list.find(s => s.id === sub.id)).toMatchObject({ state: 'REPLACED', targetId: target.id });
  expect(list.find(s => s.id === target.id)).toMatchObject({ sourceId: sub.id, rootSubscriptionId: sub.id });
  expect((await activate().expect(201)).body).toEqual(first);
});

it('C-014 exposes freeze dispositions without exposing operator audit to a member', async () => {
  const sub = await purchase(plans.get(twelve));
  const first = await freeze(sub,3);
  const last = await freeze(sub,46);
  await (await offer(sub,four)).confirm().expect(201);
  const { body } = await api.get('/api/me/subscriptions/' + sub.id + '/freezes').set('Cookie',member.cookie).expect(200);
  expect(body.freezes).toMatchObject([{ id: first.id, transferredToId: expect.any(String) },
    { id: last.id, cancellationReason: 'OUTSIDE_VALIDITY' }]);
  expect(body.freezes[0]).not.toHaveProperty('createdById');
});

it('C-014 preserves credit history and rejects new operations on the replaced source', async () => {
  const { sessionContext } = await import('../server/authorization.js');
  const { consumeSession, refundSession } = await import('../server/session-credits.js');
  const context = await sessionContext(db, member.cookie.split('=')[1]);
  const sub = await purchase(plans.get(four));
  const use = await debit(sub);
  await (await offer(sub,eight)).confirm().expect(201);
  await expect(db.$transaction(tx => refundSession(tx, context, { id: randomUUID(), reservationId: use.reservationId,
    cancelledAt: new Date(+use.classStart - 86400000) }))).rejects.toThrow('SUBSCRIPTION_REPLACED');
  await expect(db.$transaction(tx => consumeSession(tx, context, { id: randomUUID(), reservationId: randomUUID(),
    serviceId: sub.serviceId, classStart: new Date(), durationMinutes: sub.durationMinutes, selectedId: sub.id }))).rejects.toThrow('INELIGIBLE');
});

it('C-014 rejects stale midnight acceptance and computes calendar due dates over New Year', async () => {
  const { vi } = await import('vitest');
  const year = new Date().getUTCFullYear() + 2;
  const until = new Date(Date.UTC(year + 1,1,1));
  const old = member;
  const actor = await session('MANAGER',['MANAGER'],until);
  member = await session('MEMBER',['MEMBER'],until);
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    vi.setSystemTime(new Date(Date.UTC(year,11,26,21,59)));
    const sub = await purchase(plans.get(twelve));
    await db.subscriptionFreeze.create({ data: { subscriptionId: sub.id, createdById: actor.id,
      startDate: new Date(Date.UTC(year,11,30)), endExclusive: new Date(Date.UTC(year+1,0,3)) } });
    const first = await offer(sub,four);
    vi.setSystemTime(new Date(Date.UTC(year,11,26,22,1)));
    expect((await first.confirm(actor).expect(409)).body.code).toBe('PREVIEW_STALE');
    const next = await offer(sub,four);
    const { destination, financial } = (await next.confirm(actor).expect(201)).body;
    expect(financial.dueDate).toBe((year + 1) + '-01-05');
    const history = await api.get('/api/me/subscriptions/' + destination.id + '/freezes').set('Cookie',member.cookie).expect(200);
    expect(history.body.annualUsage).toMatchObject([{ year, usedDays: 2 }, { year: year + 1, usedDays: 2 }]);
  } finally { vi.useRealTimers(); member = old; }
});

it('C-014 requires a manager for an upgrade with refund and preserves overdue debt', async () => {
  const { vi } = await import('vitest');
  // The reference month must be long enough for 16 Unlimited days to cost less than 500 lei.
  const year = new Date().getUTCFullYear() + 1;
  const instant = offset => new Date(Date.UTC(year, 2, 1 + offset, 10));
  const until = instant(80);
  const old = member;
  const actor = await session('MANAGER',['MANAGER'],until);
  const reception = await session('RECEPTIONIST',['RECEPTIONIST'],until);
  member = await session('MEMBER',['MEMBER'],until);
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    vi.setSystemTime(instant(0));
    const root = await purchase(plans.get(four));
    const b = (await (await offer(root,eight)).confirm(reception).expect(201)).body.destination;
    vi.setSystemTime(instant(26));
    const op = await offer(b, 'GROUP/UNLIMITED/');
    expect(op.quote).toMatchObject({ direction: 'UPGRADE', targetActiveDays: 16, financialAction: 'REFUND' });
    await op.confirm(reception).expect(403);
    const c = (await op.confirm(actor).expect(201)).body.destination;
    const where = { conversionId: (await db.subscriptionConversion.findUnique({ where: { sourceId: b.id } })).id };
    const debt = await db.refundObligation.findUniqueOrThrow({ where });
    vi.setSystemTime(instant(36));
    const next = await offer(c, twelve);
    expect(next.quote).toMatchObject({ grantedUnits: 16, consumedUnits: 10, remainingActiveDays: 6 });
    expect(next.quote.exactBani.sourceContractValue).toEqual(op.quote.exactBani.targetContractValue);
    await next.confirm(actor).expect(201);
    expect(await db.refundObligation.findUnique({ where })).toEqual(debt);
  } finally { vi.useRealTimers(); member = old; }
});

it('C-014 persists purchased off-peak windows and keeps the original grant history', async () => {
  const sub = await purchase(plans.get(four));
  const op = await offer(sub, 'GROUP/OFF_PEAK/8');
  const { destination } = (await op.confirm(desk).expect(201)).body;
  const row = await db.subscription.findUnique({ where: { id: destination.id } });
  expect(row.offPeakWindows).toEqual(op.quote.targetOffPeakWindows);
  expect(row.planType).toBe('OFF_PEAK');
  const again = await offer(destination, four);
  expect(again.quote.validityResetApplied).toBe(false);
  await again.confirm().expect(201);
});

// 4.7.2 — exercise the existing preview/confirmation paths against real persisted
// corrections. Approval itself belongs to C-018; these fixtures start after it.
async function correctedPurchase(...settlements) {
  const sub = await purchase(plans.get(eight)); // 500 RON
  for (const settlement of settlements) await recordCorrection(sub, settlement);
  return sub;
}

// Historical signed settlement correction with unchanged purchased rights.
// Fixture evidence only, not a request payload or a replacement for C-018 approval.
async function recordCorrection(sub, settlement, missing) {
  const receipt = await db.financialEntry.findFirstOrThrow({ where: { subscriptionId: sub.id } });
  const previous = await db.financialAdjustment.aggregate({ where: { subscriptionId: sub.id }, _sum: { amount: true } });
  const prior = previous._sum.amount ?? new Prisma.Decimal(0);
  const rights = { units: sub.initialSessionLimit, referencePrice: receipt.amount.toFixed(2) };
  const before = { ...rights, settlement: prior.toFixed(2) };
  const corrected = { ...rights, settlement: new Prisma.Decimal(settlement).toFixed(2) };
  const amount = new Prisma.Decimal(corrected.settlement).minus(before.settlement);
  const snapshot = { action: 'RETROACTIVE', originalEntryId: receipt.id, before, corrected,
    calculation: { difference: amount.toFixed(2) },
    approval: { role: 'MANAGER', operatorId: manager.id, approvedAt: new Date().toISOString() } };
  if (missing) delete snapshot[missing];
  await db.financialAdjustment.create({ data: {
    originalEntryId: receipt.id, subscriptionId: sub.id, operatorId: manager.id,
    operationKey: randomUUID(), reason: 'Historical settlement correction', currency: receipt.currency, amount, snapshot,
  } });
}

it.each(['calculation', 'approval'])('D-051 rejects a correction without %s as unverified', async missing => {
  const sub = await purchase(plans.get(eight));
  await recordCorrection(sub, '-700.00', missing);
  const { body } = await preview(sub, plans.get(twelve)).expect(422);
  expect(body).toMatchObject({ eligible: false, code: 'UNVERIFIED_FINANCIAL_BASIS' });
  expect(await db.subscriptionConversion.count({ where: { sourceId: sub.id } })).toBe(0);
});

async function managerChain(root) {
  const { body } = await api.get('/api/members/' + member.id + '/financial-history')
    .set('Cookie', manager.cookie).expect(200);
  return body.chains.find(c => c.rootSubscriptionId === root.id);
}

it.each([
  ['500.00', '0.00', '-200.00', '200.00', '500.00', '0.00'],
  ['550.00', '50.00', '-150.00', '150.00', '550.00', '0.00'],
  ['700.00', '200.00', '0.00', '0.00', '700.00', '0.00'],
  ['800.00', '300.00', '100.00', '0.00', '800.00', '100.00'],
])('D-058 target %s allows only confirmed cash or zero, retaining the 700 debt',
  async (price, difference, net, deficit, cash, refundable) => {
    const sub = await correctedPurchase('-700.00');
    const where = { id: plans.get(four).id };
    await db.subscriptionPlan.update({ where, data: { price } });
    try {
      const op = await offer(sub, four);
      expect(op.quote.difference).toBe(difference);
      expect(op.quote).not.toHaveProperty('financialDeficit');
      const paid = difference !== '0.00';
      if (paid) {
        const refused = await op.confirm(manager, { paymentReceived: false }).expect(422);
        expect(refused.body.code).toBe('PAYMENT_CONFIRMATION_REQUIRED');
        expect(await db.subscriptionConversion.count({ where: { sourceId: sub.id } })).toBe(0);
      }
      const result = await op.confirm().expect(201);
      expect((await op.confirm().expect(201)).body).toEqual(result.body);
      const entries = await db.financialEntry.findMany({ where: { conversionId: result.body.conversion.id } });
      expect(entries).toHaveLength(paid ? 1 : 0);
      if (paid) {
        expect(entries[0].kind).toBe('COLLECTION');
        expect(entries[0].amount.toFixed(2)).toBe(difference);
      }
      expect(await managerChain(sub)).toMatchObject({ netFinancialBalance: net, financialDeficit: deficit,
        netCashFlow: cash, refundable, totalRefundObligations: '700.00', outstandingRefunds: '700.00' });
    } finally {
      await db.subscriptionPlan.update({ where, data: { price: plans.get(four).price } });
    }
  });

it.each(['-270.01', '-500.00', '-700.00'])('D-047 correction %s leaves insufficient funds for a 230 refund', async amount => {
  const sub = await correctedPurchase(amount);
  const { body } = await preview(sub, plans.get(four)).expect(422);
  expect(body).toMatchObject({ eligible: false, code: 'INSUFFICIENT_REFUND_BASIS' });
  expect(await db.subscriptionConversion.count({ where: { sourceId: sub.id } })).toBe(0);
});

it('D-047 the full remaining 230 may be reserved but never deducted twice', async () => {
  const sub = await correctedPurchase('-270.00');
  const op = await offer(sub, four);
  expect(op.quote.difference).toBe('-230.00');
  await op.confirm(desk).expect(403);
  await op.confirm().expect(201);
  expect(await managerChain(sub)).toMatchObject({ totalRefundObligations: '500.00', netFinancialBalance: '0.00',
    refundable: '0.00', netCashFlow: '500.00' });
});

it.each([false, true])('D-057 unpaid positive correction blocks an upgrade even with deficit %s', async deficit => {
  const sub = await correctedPurchase(...(deficit ? ['-700.00', '-650.00'] : ['50.00']));
  const independent = await purchase(plans.get(eight));
  await preview(independent, plans.get(twelve)).expect(200);
  const { body } = await preview(sub, plans.get(twelve)).expect(422);
  expect(body.eligible).toBe(false);
  expect(body.code).toBe('UNPAID_POSITIVE_ADJUSTMENT');
});

it('D-057 only the last actual payment unblocks the chain, including in deficit', async () => {
  const sub = await correctedPurchase('-700.00', '-650.00', '-620.00');
  const rows = await db.financialAdjustment.findMany({ where: { subscriptionId: sub.id, amount: { gt: 0 } } });
  expect(rows).toHaveLength(2);
  for (const [index, item] of rows.entries()) {
    await db.$transaction(async tx => {
      const entry = await tx.financialEntry.create({ data: { subscriptionId: sub.id, amount: item.amount,
        currency: 'RON', operationKey: randomUUID(), operatorId: manager.id, kind: 'COLLECTION', occurredAt: new Date() } });
      await tx.financialAdjustment.update({ where: { id: item.id }, data: { settlementId: entry.id } });
    });
    if (index === 0) {
      const { body } = await preview(sub, plans.get(twelve)).expect(422);
      expect(body).toMatchObject({ eligible: false, code: 'UNPAID_POSITIVE_ADJUSTMENT' });
    }
  }
  await preview(sub, plans.get(twelve)).expect(200);
  expect(await managerChain(sub)).toMatchObject({ netFinancialBalance: '-120.00', totalCollected: '580.00',
    refundable: '0.00', outstandingRefunds: '700.00' });
});

it('C-014 detects a changed deficit even when both refundable amounts are zero', async () => {
  const sub = await correctedPurchase('-700.00');
  const before = await offer(sub, twelve);
  await recordCorrection(sub, '-700.01');
  const after = await offer(sub, twelve);
  expect(after.quote.previewVersion).not.toBe(before.quote.previewVersion);
  expect((await before.confirm().expect(409)).body.code).toBe('PREVIEW_STALE');
  expect(await db.subscriptionConversion.count({ where: { sourceId: sub.id } })).toBe(0);
});

async function pendingRefund() {
  const root = await purchase(plans.get(eight));
  const result = (await (await offer(root, four)).confirm().expect(201)).body;
  const debt = await db.refundObligation.findUniqueOrThrow({ where: { id: result.financial.obligationId } });
  expect(debt.settlementId).toBeNull();
  expect(debt.amount.toFixed(2)).toBe('230.00');
  return { root, debt, destination: result.destination };
}

it.each(['same key', 'different managers'])('C-016 concurrent settlement with %s pays once and preserves the net balance', async mode => {
  const { root, debt } = await pendingRefund();
  const key = randomUUID();
  const settle = (actor, operation) => post('/api/refunds/' + debt.id + '/settle', actor, operation, {});
  const same = mode === 'same key';
  const actor = same ? manager : await session('MANAGER');
  const responses = await Promise.all([settle(manager, key), settle(actor, same ? key : randomUUID())]);
  const successes = responses.filter(r => r.status >= 200 && r.status < 300);
  expect(responses.map(r => r.status >= 200 && r.status < 300 ? 'success' : r.status).sort())
    .toEqual(same ? ['success', 'success'] : [409, 'success']);
  if (same) expect(successes[0].body).toEqual(successes[1].body);
  await settle(manager, randomUUID()).expect(409);
  const entries = await db.financialEntry.findMany({ where: { conversionId: debt.conversionId } });
  expect(entries).toHaveLength(1);
  expect(entries[0].kind).toBe('REFUND');
  expect(entries[0].amount.toFixed(2)).toBe('230.00');
  expect((await db.refundObligation.findUniqueOrThrow({ where: { id: debt.id } })).settlementId).toBe(entries[0].id);
  expect(await managerChain(root)).toMatchObject({ netFinancialBalance: '270.00', netCashFlow: '270.00',
    totalRefundObligations: '230.00', totalRefunded: '230.00', paidRefundObligations: '230.00', outstandingRefunds: '0.00' });
});

it('D-055 persisted concurrent retries of a collection leave an earlier obligation intact', async () => {
  const { root, debt, destination } = await pendingRefund();
  const op = await offer(destination, eight);
  const [a, b] = await Promise.all([op.confirm(), op.confirm()]);
  expect([a.status, b.status]).toEqual([201, 201]);
  expect(a.body).toEqual(b.body);
  expect(await db.financialEntry.count({ where: { conversionId: a.body.conversion.id } })).toBe(1);
  expect(await db.refundObligation.findUnique({ where: { id: debt.id } })).toEqual(debt);
  expect(await managerChain(root)).toMatchObject({ collected: '500.00', refundable: '500.00',
    totalCollected: '730.00', totalRefundObligations: '230.00', totalRefunded: '0.00', paidRefundObligations: '0.00',
    outstandingRefunds: '230.00', netCashFlow: '730.00', netFinancialBalance: '500.00' });
});

it('D-055 two PostgreSQL writers cannot settle the same conversion twice', async () => {
  const { root, debt, destination } = await pendingRefund();
  const before = await managerChain(root);
  expect(before.refundable).toBe('270.00');
  const pay = actor => db.$transaction(async tx => {
    const entry = await tx.financialEntry.create({ data: { subscriptionId: destination.id,
      conversionId: debt.conversionId, amount: debt.amount, currency: 'RON', kind: 'REFUND',
      operatorId: actor.id, operationKey: randomUUID(), occurredAt: new Date() } });
    return tx.refundObligation.update({ where: { id: debt.id }, data: { settlementId: entry.id } });
  });
  const second = await session('MANAGER');
  const results = await Promise.allSettled([pay(manager), pay(second)]);
  expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
  const persisted = await db.refundObligation.findUniqueOrThrow({ where: { id: debt.id } });
  const entries = await db.financialEntry.findMany({ where: { conversionId: debt.conversionId } });
  expect(entries).toHaveLength(1);
  expect(entries[0]).toMatchObject({ kind: 'REFUND', currency: debt.currency });
  expect(entries[0].amount.toFixed(2)).toBe(debt.amount.toFixed(2));
  expect(persisted.settlementId).toBe(entries[0].id);
  expect(results.find(result => result.status === 'fulfilled').value.settlementId).toBe(entries[0].id);
  const after = await managerChain(root);
  expect(after.refundable).toBe(before.refundable);
  expect.soft(before).toMatchObject({ netCashFlow: '500.00', outstandingRefunds: '230.00',
    netFinancialBalance: '270.00', totalRefunded: '0.00', paidRefundObligations: '0.00', totalRefundObligations: '230.00' });
  expect(after).toMatchObject({ netCashFlow: '270.00', outstandingRefunds: '0.00',
    netFinancialBalance: '270.00', totalRefunded: '230.00', paidRefundObligations: '230.00', totalRefundObligations: '230.00' });
});

it('D-057 blocks even a zero conversion on a funded chain with an unpaid adjustment', async () => {
  const sub = await correctedPurchase('50.00');
  const independent = await purchase(plans.get(eight));
  const where = { id: plans.get(four).id };
  await db.subscriptionPlan.update({ where, data: { price: '500' } });
  try {
    expect((await offer(independent, four)).quote.difference).toBe('0.00');
    const { body } = await preview(sub, plans.get(four)).expect(422);
    expect(body.code).toBe('UNPAID_POSITIVE_ADJUSTMENT');
  } finally {
    await db.subscriptionPlan.update({ where, data: { price: plans.get(four).price } });
  }
});

it('D-055 a persisted adjustment refund changes cash and unpaid debt only', async () => {
  const sub = await correctedPurchase('-700.00');
  const item = await db.financialAdjustment.findFirstOrThrow({ where: { subscriptionId: sub.id } });
  const before = await managerChain(sub);
  await db.$transaction(async tx => {
    const payment = await tx.financialEntry.create({ data: { subscriptionId: sub.id, amount: '700.00',
      currency: 'RON', kind: 'REFUND', operatorId: manager.id, operationKey: randomUUID(), occurredAt: new Date() } });
    await tx.financialAdjustment.update({ where: { id: item.id }, data: { settlementId: payment.id } });
  });
  const after = await managerChain(sub);
  const fixed = { totalRefundObligations: '700.00', netFinancialBalance: '-200.00',
    refundable: '0.00', financialDeficit: '200.00' };
  expect.soft(before).toMatchObject({ ...fixed, netCashFlow: '500.00', totalRefunded: '0.00', paidRefundObligations: '0.00', outstandingRefunds: '700.00' });
  expect(after).toMatchObject({ ...fixed, netCashFlow: '-200.00', totalRefunded: '700.00', paidRefundObligations: '700.00', outstandingRefunds: '0.00' });
});

it('D-058 control: identical offers without corrections have the expected signed differences', async () => {
  const sub = await purchase(plans.get(eight));
  const where = { id: plans.get(four).id };
  try {
    for (const [price, difference] of [['270', '-230.00'], ['500', '0.00'], ['550', '50.00'],
      ['700', '200.00'], ['800', '300.00']]) {
      await db.subscriptionPlan.update({ where, data: { price } });
      expect((await offer(sub, four)).quote.difference).toBe(difference);
    }
  } finally {
    await db.subscriptionPlan.update({ where, data: { price: plans.get(four).price } });
  }
});


it('C-013/C-014 reject an invalid use reversal without changing contract or finance', async () => {
  const sub = await purchase(plans.get(four));
  const { body: accepted } = await preview(sub, plans.get(eight)).expect(200);
  const use = await debit(sub, new Date(Date.now() - 2 * 86400000));
  await db.sessionCreditEntry.create({ data: { id: randomUUID(), reservationId: use.reservationId,
    kind: 'REFUND', reversalOfId: use.id, subscriptionId: sub.id, serviceId: sub.serviceId,
    originalKind: 'USE', classStart: use.classStart,
    cancelledAt: new Date(+use.classStart - 23 * 60 * 60 * 1000),
    createdById: member.id } });
  const names = ['subscription', 'subscriptionConversion', 'sessionCreditEntry', 'financialEntry', 'financialAdjustment', 'refundObligation'];
  const snapshot = () => Promise.all(names.map(model => db[model].findMany()));
  const before = await snapshot();
  const path = '/api/subscriptions/' + sub.id + '/conversions';
  expect((await preview(sub, plans.get(eight)).expect(422)).body).toMatchObject({ code: 'AMBIGUOUS_ACCESS' });
  const confirmation = { targetPlanId: accepted.targetPlanId, previewVersion: accepted.previewVersion,
    acceptedDifference: accepted.difference, ...(accepted.financialAction === 'COLLECT' ? { paymentReceived: true } : {}) };
  const result = await post(path, desk, randomUUID(), confirmation);
  expect(result.status).toBe(422);
  expect(result.body).toMatchObject({ code: 'AMBIGUOUS_ACCESS' });
  expect(await snapshot()).toEqual(before);
});
