import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { connectDatabase } from '../server/database.js';
import { recordFreeze as register } from '../server/freezes.js';
import { migrateTestDatabase } from './migrate.js';

const policy = { minDays: 2, maxDays: 10, periodStart: '2026-01-01', periodEndExclusive: '2027-01-01' };
const accountId = randomUUID();
const planId = randomUUID();
const first = { startDate: '2026-02-01', endExclusive: '2026-02-07' };
const context = { accountId, tokenHash: randomUUID(), activeRole: 'MEMBER', roles: ['MEMBER'] };
let db;

async function recordFreeze(db, candidate, limits, today) {
  const result = await register(db, context, { ...candidate, id: randomUUID() }, limits, () => today);
  return { effectiveExpiry: result.effectiveExpiry, usedDays: result.usedDays };
}

let subscriptionId;

beforeAll(async () => {
  db = connectDatabase(migrateTestDatabase());
  await db.account.create({ data: { id: accountId, email: accountId + '@example.test', passwordHash: 'disabled',
    roles: { create: { role: 'MEMBER' } },
    sessions: { create: { tokenHash: context.tokenHash, activeRole: 'MEMBER', expiresAt: new Date(Date.now() + 600000) } },
  } });
  await db.subscriptionPlan.create({ data: { id: planId, name: 'Test', type: 'UNLIMITED', price: '12.34' } });
}, 30000);

function subscribe(id, plan) {
  return db.subscription.create({ data: {
    id, accountId, planId: plan, freezeEligible: true, startDate: new Date('2026-01-01'), originalExpiryDate: new Date('2026-12-01'),
  } });
}

beforeEach(async () => {
  // The annual allowance now spans all subscriptions of this fixture account.
  await db.subscriptionFreeze.deleteMany({ where: { createdById: accountId } });
  subscriptionId = randomUUID();
  await subscribe(subscriptionId, planId);
});

afterAll(async () => {
  if (!db) return;
  try {
    await db.subscriptionFreeze.deleteMany({ where: { createdById: accountId } });
    await db.subscription.deleteMany({ where: { accountId } });
    await db.subscriptionPlan.deleteMany({ where: { id: planId } });
    await db.account.deleteMany({ where: { id: accountId } });
  } finally {
    await db.$disconnect();
  }
});

function save(interval, today = '2026-01-01') {
  return recordFreeze(db, { subscriptionId, createdById: accountId, ...interval }, policy, today);
}

it('keeps a separate expiring package alongside a monthly plan', async () => {
  const pack = await db.subscriptionPlan.create({ data: { name: 'Test', type: 'PACKAGE', sessionLimit: 10, price: '1.23' } });
  const id = randomUUID();
  try {
    await subscribe(id, pack.id);
    await save(first);
    expect(await db.subscription.count({ where: { accountId, id: { in: [id, subscriptionId] } } })).toBe(2);
    expect(await db.subscriptionFreeze.count({ where: { subscriptionId: id } })).toBe(0);
    expect(await db.subscriptionFreeze.count({ where: { subscriptionId } })).toBe(1);
    expect(pack.price.toString()).toBe('1.23');
  } finally {
    await db.subscription.deleteMany({ where: { id } });
    await db.subscriptionPlan.delete({ where: { id: pack.id } });
  }
});

it.each([
  [first, 'OVERLAP'],
  [{ startDate: '2026-02-04', endExclusive: '2026-02-10' }, 'OVERLAP'],
  [{ startDate: '2026-03-01', endExclusive: '2026-03-07' }, 'MAX_DAYS'],
])('serializes competing writes (%j) with a single winner', async (other, error) => {
  const results = await Promise.allSettled([save(first), save(other)]);
  expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
  expect(results.find(result => result.status === 'rejected').reason.message).toBe(error);
  expect(await db.subscriptionFreeze.count({ where: { subscriptionId } })).toBe(1);
});

it('recomputes expiry from the original after successful writes and preserves history', async () => {
  expect(await save(first)).toMatchObject({ effectiveExpiry: '2026-12-07', usedDays: 6 });
  expect(await save({ startDate: '2026-03-01', endExclusive: '2026-03-05' }))
    .toMatchObject({ effectiveExpiry: '2026-12-11', usedDays: 10 });
  const row = await db.subscription.findUnique({ where: { id: subscriptionId }, include: { freezes: true } });
  expect(row.originalExpiryDate).toEqual(new Date('2026-12-01'));
  expect(row.freezes).toHaveLength(2);
});

it('blocks retroactive persistence even with a claimed manager role', async () => {
  await expect(save({ ...first, activeRole: 'MANAGER', reason: 'test' }, '2026-02-02'))
    .rejects.toThrow('MANAGER_REQUIRED');
  expect(await db.subscriptionFreeze.count({ where: { subscriptionId } })).toBe(0);
});

it('rejects a start after effective expiry', async () => {
  await expect(save({ startDate: '2026-12-10', endExclusive: '2026-12-15' }))
    .rejects.toThrow('OUTSIDE_VALIDITY');
  expect(await db.subscriptionFreeze.count({ where: { subscriptionId } })).toBe(0);
});

it('rejects an invalid interval even for direct SQL writes', async () => {
  await expect(db.subscriptionFreeze.create({ data: {
    subscriptionId, createdById: accountId, startDate: new Date('2026-03-03'), endExclusive: new Date('2026-03-02'),
  } })).rejects.toThrow(/freeze_dates/);
});

it('rejects the original overlap even if the caller changes the interval while waiting', async () => {
  await save(first);
  const input = { subscriptionId, createdById: accountId, ...first };
  const pending = recordFreeze(db, input, policy, '2026-01-01');
  Object.assign(input, { startDate: '2026-03-01', endExclusive: '2026-03-03' });
  await expect(pending).rejects.toThrow('OVERLAP');
  expect(await db.subscriptionFreeze.count({ where: { subscriptionId } })).toBe(1);
});

it('calculates expiry from the same interval it writes when the input is reused', async () => {
  const input = { subscriptionId, createdById: accountId, ...first };
  const pending = recordFreeze(db, input, policy, '2026-01-01');
  input.endExclusive = '2026-02-03';
  await expect(pending).resolves.toEqual({ effectiveExpiry: '2026-12-07', usedDays: 6 });
  const row = await db.subscriptionFreeze.findFirstOrThrow({ where: { subscriptionId } });
  expect(row.endExclusive).toEqual(new Date(first.endExclusive));
});

it('enforces the initial day limit even when the caller later raises it', async () => {
  const limits = { ...policy, maxDays: 5 };
  const pending = recordFreeze(db, { subscriptionId, createdById: accountId, ...first }, limits, '2026-01-01');
  limits.maxDays = 10;
  await expect(pending).rejects.toThrow('MAX_DAYS');
  expect(await db.subscriptionFreeze.count({ where: { subscriptionId } })).toBe(0);
});

it('does not reclassify a retry on the next day as a new retroactive request', async () => {
  const request = { ...first, subscriptionId, id: randomUUID() };
  const receipt = await register(db, context, request, policy, () => first.startDate);
  const replay = await register(db, context, request, policy, () => '2026-02-02');
  expect(replay.freeze.id).toBe(receipt.freeze.id);
  expect(await db.subscriptionFreeze.count({ where: { subscriptionId } })).toBe(1);
});
