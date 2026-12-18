import { randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { activateSubscription, publicCatalog } from '../server/subscriptions.js';
import { seedCatalog } from '../scripts/seed-catalog.js';
import { migrateTestDatabase } from './migrate.js';

const schema = 'commercial_' + randomUUID().replaceAll('-', '');
const member = randomUUID();
const operator = randomUUID();
const instant = new Date('2027-01-02T09:00:00Z');
let db;
let group;

beforeAll(async () => {
  const connectionString = migrateTestDatabase(schema);
  db = new PrismaClient({ adapter: new PrismaPg({ connectionString, options: '-c timezone=UTC -c search_path=' + schema }, { schema }) });
  await db.account.createMany({ data: [member, operator].map(id =>
    ({ id, email: id + '@example.test', passwordHash: 'disabled' })) });
  await db.accountRole.create({ data: { accountId: member, role: 'MEMBER' } });
  await db.$transaction(seedCatalog);
  group = await db.service.findUniqueOrThrow({ where: { catalogKey: 'NOR-REFORMER-GROUP' } });
}, 30000);

afterAll(async () => {
  if (!db) return;
  try {
    await db.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
  } finally {
    await db.$disconnect();
  }
});

it('seeds only the twelve academic offers without changing NOR or creating default windows', async () => {
  const { seedAcademicCatalog } = await import('../scripts/seed-academic-catalog.js');
  const before = await publicCatalog(db);
  await db.$transaction(seedAcademicCatalog);
  expect(await publicCatalog(db)).toEqual(before);
  expect(await db.subscriptionPlan.count()).toBe(20);
  expect(await db.offPeakWindow.count()).toBe(0);
  for (const [type, prices] of [['GROUP', [620, 900, 60, 220, 400, 590]],
    ['INDIVIDUAL', [1100, 1700, 110, 390, 750, 1040]]]) {
    const rows = await db.subscriptionPlan.findMany({ where: { source: 'ACADEMIC', service: { type } } });
    expect(rows).toHaveLength(6);
    for (const [i, [kind, limit, value, unit]] of [
      ['PACKAGE', 10, 7, 'WEEK'], ['UNLIMITED', null, 1, 'MONTH'], ['OFF_PEAK', 1, null, null],
      ['OFF_PEAK', 4, 1, 'MONTH'], ['OFF_PEAK', 8, 6, 'WEEK'], ['OFF_PEAK', 12, 2, 'MONTH'],
    ].entries()) {
      const row = rows.find(p => p.type === kind && p.sessionLimit === limit);
      expect(row).toMatchObject({ currency: 'RON', validityValue: value, validityUnit: unit, freezeEligible: limit !== 1 });
      expect(row.price.toString()).toBe(String(prices[i]));
    }
  }
  const singles = await db.subscriptionPlan.findMany({ where: { sessionLimit: 1 } });
  expect(singles).toHaveLength(4);
  for (const single of singles) {
    expect(single).toMatchObject({ freezeEligible: false, validityUnit: null, validityValue: null });
    await expect(activateSubscription(db, member, single.id, instant)).rejects.toThrow('INCOMPLETE_PLAN');
  }
  const where = { id: (await db.subscriptionPlan.findFirstOrThrow({ where: { sessionLimit: 10 } })).id };
  await db.subscriptionPlan.update({ where, data: { price: '621.25' } });
  await db.$transaction(seedAcademicCatalog);
  expect((await db.subscriptionPlan.findUniqueOrThrow({ where })).price.toString()).toBe('621.25');
  expect(await db.subscriptionPlan.count()).toBe(20);
});

async function grant(root, accountId = member, limit = 4) {
  const id = randomUUID();
  const plan = await db.subscriptionPlan.findFirstOrThrow({ where: { source: 'NOR', serviceId: group.id, sessionLimit: limit } });
  return db.subscription.create({ data: {
    id, accountId, rootSubscriptionId: root ?? id, planId: plan.id, planType: plan.type,
    serviceId: group.id, serviceType: group.type, durationMinutes: 50, initialSessionLimit: limit,
    purchasePrice: plan.price, referencePrice: plan.price, currency: 'RON', freezeEligible: true,
    contractNumerator: String(limit === 4 ? 27000 : 50000), contractDenominator: '1',
    startDate: new Date('2027-01-02'), originalExpiryDate: new Date('2027-02-02'), activatedAt: instant,
  } });
}

it('snapshots configured windows and exact purchase terms independently of later edits', async () => {
  const plan = await db.subscriptionPlan.create({ data: {
    name: 'Window test', type: 'OFF_PEAK', sessionLimit: 4, price: '220', currency: 'RON',
    serviceId: group.id, source: 'ACADEMIC', validityValue: 1, validityUnit: 'MONTH', freezeEligible: true,
  } });
  await expect(activateSubscription(db, member, plan.id, instant)).rejects.toThrow('INCOMPLETE_PLAN');
  const window = { weekday: 2, startMinute: 600, endMinute: 720 };
  await expect(db.offPeakWindow.create({ data: { ...window, planId: plan.id, endMinute: 600 } })).rejects.toThrow();
  const row = await db.offPeakWindow.create({ data: { ...window, planId: plan.id } });
  const sub = await activateSubscription(db, member, plan.id, instant);
  await db.offPeakWindow.update({ where: { id: row.id }, data: { startMinute: 630 } });
  const saved = await db.subscription.findUniqueOrThrow({ where: { id: sub.id } });
  expect(saved).toMatchObject({ rootSubscriptionId: sub.id, activatedAt: instant, initialSessionLimit: 4,
    offPeakWindows: [window], validityUnit: 'MONTH', validityValue: 1 });
  expect(saved.contractNumerator.toString()).toBe('22000');
  expect(saved.contractDenominator.toString()).toBe('1');
  expect(await db.financialEntry.count({ where: { subscriptionId: sub.id } })).toBe(0);
});

function change(source, target, resetApplied) {
  return { id: randomUUID(), operationKey: randomUUID(), operatorId: operator, operatorRole: 'MANAGER',
    accountId: source.accountId, rootSubscriptionId: source.rootSubscriptionId, serviceId: group.id,
    sourceId: source.id, targetId: target.id, resetApplied, confirmedAt: instant,
    effectiveDate: new Date('2027-01-02'), direction: 'DOWNGRADE', currency: 'RON',
    sourceReferencePrice: '500', targetReferencePrice: '270', sourceExpiry: source.originalExpiryDate,
    targetExpiry: target.originalExpiryDate, grantedUnits: 8, consumedUnits: 2,
    differenceNumerator: '-10500', differenceDenominator: '1', settlement: '-105',
    previousNumerator: '0', previousDenominator: '1', remainderNumerator: '0', remainderDenominator: '1',
    snapshot: { acceptedDifference: '-105.00' } };
}

it('keeps one linear chain and one reset, excluding other purchases and accounts', async () => {
  const root = await grant(null, member, 8);
  const second = await grant(root.id);
  const third = await grant(root.id, member, 8);
  const independent = await grant();
  const save = data => db.subscriptionConversion.create({ data });
  await expect(grant(root.id, operator)).rejects.toThrow();
  await expect(save(change(root, independent, true))).rejects.toThrow();
  await expect(save(change(root, root, true))).rejects.toThrow();
  await expect(save(change(root, second, false))).rejects.toThrow();
  const first = change(root, second, true);
  await expect(save({ ...first, remainderNumerator: '1' })).rejects.toThrow();
  await expect(save({ ...first, differenceDenominator: '0' })).rejects.toThrow();
  await save(first);
  await expect(save(change(root, await grant(root.id), true))).rejects.toThrow();
  await expect(save(change(second, third, true))).rejects.toThrow();
  await save({ ...change(second, third, false), direction: 'UPGRADE', sourceReferencePrice: '270',
    targetReferencePrice: '500', grantedUnits: 4, consumedUnits: 0, settlement: '230',
    differenceNumerator: '23000', snapshot: { acceptedDifference: '230.00' } });
  await expect(save(change(third, second, false))).rejects.toThrow();
  expect(await db.subscriptionConversion.count({ where: { rootSubscriptionId: root.id } })).toBe(2);
});

it('round trips arbitrary precision fractions without fabricating a payment', async () => {
  const s = await grant();
  const numerator = '90071992547409939999999999999999999999999999999999999';
  const where = { id: s.id };
  await db.subscription.update({ where, data: { contractNumerator: numerator, contractDenominator: '31' } });
  const row = await db.subscription.findUniqueOrThrow({ where });
  expect(row.contractNumerator.toFixed()).toBe(numerator);
  expect(row.contractDenominator.toFixed()).toBe('31');
  await expect(db.subscription.update({ where, data: { contractDenominator: '0' } })).rejects.toThrow();
  await expect(db.subscription.update({ where, data: { contractNumerator: '1.1' } })).rejects.toThrow();
  expect(await db.financialEntry.count({ where: { subscriptionId: s.id } })).toBe(0);
});

it('separates the fixed obligation from a real refund and rejects duplicate or zero movements', async () => {
  const root = await grant(null, member, 8);
  const target = await grant(root.id);
  const conversion = await db.subscriptionConversion.create({ data: change(root, target, true) });
  const due = { conversionId: conversion.id, amount: '105', currency: 'RON',
    confirmedAt: instant, dueDate: new Date('2027-01-11') };
  await expect(db.refundObligation.create({ data: { ...due, dueDate: new Date('2027-01-10') } })).rejects.toThrow();
  const obligation = await db.refundObligation.create({ data: due });
  expect(obligation.settlementId).toBeNull();
  await expect(db.refundObligation.create({ data: due })).rejects.toThrow();
  const payment = { subscriptionId: root.id, conversionId: conversion.id, operatorId: operator,
    operationKey: randomUUID(), kind: 'REFUND', currency: 'RON', amount: '105', occurredAt: instant };
  await expect(db.financialEntry.create({ data: { ...payment, amount: '0' } })).rejects.toThrow();
  const entry = await db.financialEntry.create({ data: payment });
  await expect(db.financialEntry.create({ data: payment })).rejects.toThrow();
  await db.refundObligation.update({ where: { id: obligation.id }, data: { settlementId: entry.id } });
});

it('preserves the original freeze when transferred and records cancellation independently', async () => {
  const root = await grant(null, member, 8);
  const target = await grant(root.id);
  const conversion = await db.subscriptionConversion.create({ data: change(root, target, true) });
  const data = { subscriptionId: root.id, createdById: operator,
    startDate: new Date('2027-01-05'), endExclusive: new Date('2027-01-09') };
  const old = await db.subscriptionFreeze.create({ data });
  const copy = await db.subscriptionFreeze.create({ data: { ...data, subscriptionId: target.id } });
  const update = { conversionId: conversion.id, processedAt: instant, transferredToId: copy.id };
  await db.subscriptionFreeze.update({ where: { id: old.id }, data: update });
  await expect(db.subscriptionFreeze.update({ where: { id: old.id },
    data: { cancellationReason: 'Outside validity' } })).rejects.toThrow();
  const cancelled = await db.subscriptionFreeze.create({ data: { ...data, startDate: new Date('2027-01-20'),
    endExclusive: new Date('2027-01-24'), conversionId: conversion.id, processedAt: instant,
    cancellationReason: 'Outside validity' } });
  expect(cancelled.transferredToId).toBeNull();
  expect((await db.subscriptionFreeze.findUniqueOrThrow({ where: { id: old.id } })).startDate).toEqual(data.startDate);
});

it('keeps reconciliation separate from the original entry and its actual settlement', async () => {
  const sub = await grant();
  const entry = await db.financialEntry.create({ data: { subscriptionId: sub.id, operatorId: operator,
    operationKey: randomUUID(), kind: 'COLLECTION', currency: 'RON', amount: '270', occurredAt: instant } });
  const adjustment = await db.financialAdjustment.create({ data: {
    subscriptionId: sub.id, originalEntryId: entry.id, operatorId: operator, operationKey: randomUUID(),
    reason: 'Unconfirmed conversion', amount: '-270', currency: 'RON', snapshot: { accepted: false },
  } });
  expect(adjustment.settlementId).toBeNull();
  expect(await db.financialEntry.count({ where: { subscriptionId: sub.id } })).toBe(1);
});

it('blocks activation of a one-off product even if legacy data specifies a duration', async () => {
  const plan = await db.subscriptionPlan.create({ data: { name: 'Legacy one-off', serviceId: group.id,
    type: 'PACKAGE', sessionLimit: 1, currency: 'RON', price: '75', source: 'NOR',
    validityValue: 1, validityUnit: 'DAY' } });
  await expect(activateSubscription(db, member, plan.id, instant)).rejects.toThrow('INCOMPLETE_PLAN');
});

it('keeps an equivalent-price refund restricted to a manager in the conversion audit', async () => {
  const root = await grant(null, member, 8);
  const target = await grant(root.id);
  const data = { ...change(root, target, true), operatorRole: 'RECEPTIONIST',
    sourceReferencePrice: '270', direction: 'EQUIVALENT' };
  await expect(db.subscriptionConversion.create({ data })).rejects.toThrow();
});

it('requires linked adjustments to belong to the same purchase', async () => {
  const sub = await grant();
  const other = await grant();
  const entry = await db.financialEntry.create({ data: { subscriptionId: sub.id, operatorId: operator,
    operationKey: randomUUID(), kind: 'COLLECTION', currency: 'RON', amount: '270', occurredAt: instant } });
  await expect(db.financialAdjustment.create({ data: {
    subscriptionId: other.id, originalEntryId: entry.id, operatorId: operator, operationKey: randomUUID(),
    reason: 'Different purchase', amount: '-270', currency: 'RON', snapshot: {},
  } })).rejects.toThrow();
});

it('preserves confirmed conversion history and rejects a disconnected predecessor', async () => {
  const root = await grant(null, member, 8);
  const target = await grant(root.id);
  const later = await grant(root.id, member, 8);
  await expect(db.subscriptionConversion.create({ data: change(target, later, false) })).rejects.toThrow();
  const data = change(root, target, true);
  await db.subscriptionConversion.create({ data });
  await expect(db.subscriptionConversion.update({ where: { id: data.id }, data: { snapshot: {} } })).rejects.toThrow();
});

it('persists fractional differences and enforces exact continuity of the carry on the next grant', async () => {
  const root = await grant(null, member, 12);
  const second = await grant(root.id);
  const third = await grant(root.id, member, 8);
  // One of twelve sessions consumed: 27000 - 74000 * 11/12 = -122500/3 bani.
  const data = { ...change(root, second, true), sourceReferencePrice: '740', grantedUnits: 12, consumedUnits: 1,
    differenceNumerator: '-122500', differenceDenominator: '3', settlement: '-408.33',
    remainderNumerator: '-1', remainderDenominator: '3', snapshot: { acceptedDifference: '-408.33' } };
  await expect(db.subscriptionConversion.create({ data: { ...data, remainderNumerator: '1' } })).rejects.toThrow();
  await db.subscriptionConversion.create({ data });
  const forward = { ...change(second, third, false), direction: 'UPGRADE', sourceReferencePrice: '270',
    targetReferencePrice: '500', grantedUnits: 4, consumedUnits: 0, settlement: '230',
    differenceNumerator: '23000', snapshot: { acceptedDifference: '230.00' } };
  await expect(db.subscriptionConversion.create({ data: forward })).rejects.toThrow();
  const saved = await db.subscriptionConversion.create({ data: { ...forward, previousNumerator: '-1',
    previousDenominator: '3', remainderNumerator: '-1', remainderDenominator: '3' } });
  expect(saved.remainderDenominator.toString()).toBe('3');
});

it('snapshots a full Unlimited month at activation and preserves the original reference', async () => {
  const plan = await db.subscriptionPlan.create({ data: {
    name: 'Monthly test', type: 'UNLIMITED', price: '900', currency: 'RON', source: 'ACADEMIC',
    serviceId: group.id, validityValue: 1, validityUnit: 'MONTH', freezeEligible: true,
  } });
  const sub = await activateSubscription(db, member, plan.id, new Date('2028-01-31T22:00:00Z'));
  await db.subscriptionPlan.update({ where: { id: plan.id }, data: { price: '910' } });
  const saved = await db.subscription.findUniqueOrThrow({ where: { id: sub.id } });
  expect(saved).toMatchObject({ grantedActiveDays: 29, referenceDays: 29, planSource: 'ACADEMIC' });
  expect(saved.referencePrice.toString()).toBe('900');
});

it('uses UTC for Prisma instants even when PostgreSQL defaults to another zone', async () => {
  const { connectDatabase } = await import('../server/database.js');
  const app = connectDatabase(process.env.DATABASE_URL);
  try {
    const [row] = await app.$queryRaw`SELECT current_setting('TimeZone') AS zone`;
    expect(row.zone).toBe('UTC');
  } finally {
    await app.$disconnect();
  }
});
