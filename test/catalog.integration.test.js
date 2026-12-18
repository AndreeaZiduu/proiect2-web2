import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { connectDatabase } from '../server/database.js';
import { activateSubscription, listSubscriptions } from '../server/subscriptions.js';
import { migrateTestDatabase } from './migrate.js';

let db;
const accountId = randomUUID();
const start = new Date('2027-01-09T22:00:00Z');

beforeAll(async () => {
  db = connectDatabase(migrateTestDatabase());
  await db.account.create({ data: {
    id: accountId, email: accountId + '@example.test', passwordHash: 'disabled',
    roles: { create: { role: 'MEMBER' } },
  } });
}, 30000);

afterAll(async () => {
  if (!db) return;
  await db.account.delete({ where: { id: accountId } });
  await db.$disconnect();
});

// Keep catalog edits and purchases private to each test, even when app_test already has data.
async function isolated(check) {
  const rollback = new Error('test complete');
  try {
    await db.$transaction(async tx => {
      await check(tx);
      throw rollback;
    });
  } catch (error) {
    if (error !== rollback) throw error;
  }
}

// Temporarily free the seed keys and isolate NOR rows. The enclosing transaction
// rolls back every fixture change, including the original keys and commercial terms.
async function freshCatalog(tx) {
  const { seedCatalog } = await import('../scripts/seed-catalog.js');
  const services = ['NOR-REFORMER-INDIVIDUAL', 'NOR-REFORMER-GROUP'];
  const keys = services.flatMap(key => [1, 4, 8, 12].map(n => key + '-' + n));
  await tx.subscriptionPlan.updateMany({
    where: { OR: [{ source: 'NOR' }, { catalogKey: { in: keys } }] },
    data: { source: null, catalogKey: null },
  });
  await tx.service.updateMany({ where: { catalogKey: { in: services } }, data: { catalogKey: null } });
  await seedCatalog(tx);
}

it('loads the eight NOR prices once and preserves subsequent edits', () => isolated(async tx => {
  const { seedCatalog } = await import('../scripts/seed-catalog.js');
  // Simulate an existing custom price and an unrelated NOR product in app_test.
  await seedCatalog(tx);
  await tx.subscriptionPlan.update({
    where: { catalogKey: 'NOR-REFORMER-GROUP-8' }, data: { price: '501' },
  });
  await tx.subscriptionPlan.create({ data: {
    name: 'Other', type: 'PACKAGE', sessionLimit: 2, price: '10', source: 'NOR',
  } });
  await freshCatalog(tx);
  const plans = await tx.subscriptionPlan.findMany({ where: { source: 'NOR' }, include: { service: true } });
  expect(plans).toHaveLength(8);
  for (const [type, prices] of [['INDIVIDUAL', [140, 490, 940, 1300]], ['GROUP', [75, 270, 500, 740]]]) {
    const rows = plans.filter(p => p.service.type === type).sort((a, b) => a.sessionLimit - b.sessionLimit);
    expect(rows.map(p => [p.sessionLimit, p.price.toString(), p.validityValue, p.validityUnit])).toEqual([
      [1, String(prices[0]), null, null], [4, String(prices[1]), 1, 'MONTH'],
      [8, String(prices[2]), 6, 'WEEK'], [12, String(prices[3]), 2, 'MONTH'],
    ]);
    expect(rows.every(p => p.currency === 'RON' && p.service.durationMinutes === 50)).toBe(true);
  }
  const where = { id: plans[0].id };
  await tx.subscriptionPlan.update({ where, data: { price: '99.50' } });
  await seedCatalog(tx);
  expect(await tx.subscriptionPlan.count({ where: { source: 'NOR' } })).toBe(8);
  expect((await tx.subscriptionPlan.findUniqueOrThrow({ where })).price.toString()).toBe('99.5');
}));

it('snapshots commercial terms and service access independently of later edits', () => isolated(async tx => {
  await freshCatalog(tx);
  const plan = await tx.subscriptionPlan.findFirstOrThrow({
    where: { source: 'NOR', sessionLimit: 8, service: { type: 'GROUP' } },
  });
  const other = await tx.service.findFirstOrThrow({ where: { catalogKey: 'NOR-REFORMER-INDIVIDUAL' } });
  await activateSubscription(tx, accountId, plan.id, start);
  await tx.subscriptionPlan.update({ where: { id: plan.id }, data: {
    price: '777', currency: 'EUR', type: 'UNLIMITED', sessionLimit: null,
    serviceId: other.id, validityValue: 1, validityUnit: 'MONTH',
  } });
  await tx.service.update({ where: { id: plan.serviceId }, data: { durationMinutes: 60 } });
  const [row] = await listSubscriptions(tx, accountId, '2027-02-20');
  expect(row.purchasePrice.toString()).toBe('500');
  expect(row).toMatchObject({
    currency: 'RON', initialSessionLimit: 8, planType: 'PACKAGE', serviceId: plan.serviceId,
    serviceType: 'GROUP', durationMinutes: 50, state: 'ACTIVE',
    startDate: new Date('2027-01-10'), originalExpiryDate: new Date('2027-02-21'),
  });
  expect((await listSubscriptions(tx, accountId, '2027-02-21'))[0].state).toBe('EXPIRED');
}));

it('keeps academic unlimited and ten-credit expiries independent', () => isolated(async tx => {
  const service = await tx.service.create({ data: { type: 'GROUP', name: 'Test', durationMinutes: 50 } });
  for (const [type, sessionLimit, validityValue] of [['UNLIMITED', null, 1], ['PACKAGE', 10, 2]]) {
    const plan = await tx.subscriptionPlan.create({ data: {
      serviceId: service.id, source: 'ACADEMIC', name: 'Test', price: '1.23', currency: 'RON',
      type, sessionLimit, validityValue, validityUnit: 'MONTH',
    } });
    await activateSubscription(tx, accountId, plan.id, start);
  }
  const rows = await listSubscriptions(tx, accountId, '2027-02-10');
  expect(rows).toHaveLength(2);
  expect(rows.find(r => r.planType === 'PACKAGE')).toMatchObject({ initialSessionLimit: 10, state: 'ACTIVE' });
  expect(rows.find(r => r.planType === 'UNLIMITED').state).toBe('EXPIRED');
}));

it('blocks incomplete single sessions and unconfigured off-peak access', () => isolated(async tx => {
  await freshCatalog(tx);
  const plan = await tx.subscriptionPlan.findFirstOrThrow({ where: { source: 'NOR', sessionLimit: 1 } });
  await expect(activateSubscription(tx, accountId, plan.id, start)).rejects.toThrow('INCOMPLETE_PLAN');
  await tx.subscriptionPlan.update({ where: { id: plan.id }, data: {
    type: 'OFF_PEAK', sessionLimit: null, validityValue: 1, validityUnit: 'MONTH',
  } });
  await expect(activateSubscription(tx, accountId, plan.id, start)).rejects.toThrow('INCOMPLETE_PLAN');
  expect(await tx.subscription.count({ where: { accountId } })).toBe(0);
}));

it('reads legacy subscriptions without inferring purchase terms from current prices', () => isolated(async tx => {
  const plan = await tx.subscriptionPlan.create({ data: { name: 'Legacy', price: '11', type: 'PACKAGE', sessionLimit: 4 } });
  await tx.subscription.create({ data: {
    accountId, planId: plan.id, startDate: new Date('2026-01-01'), originalExpiryDate: new Date('2026-02-01'),
  } });
  const [row] = await listSubscriptions(tx, accountId, '2027-01-01');
  expect(row).toMatchObject({ state: 'EXPIRED', purchasePrice: null, serviceId: null, initialSessionLimit: null });
  await expect(activateSubscription(tx, accountId, plan.id, start)).rejects.toThrow('INCOMPLETE_PLAN');
}));

it('does not list other members purchases when accountId is missing', async () => {
  await expect(listSubscriptions(db, undefined, '2027-01-10')).rejects.toThrow('MEMBER_REQUIRED');
});

it('rejects activation for accounts without MEMBER or disabled', () => isolated(async tx => {
  await freshCatalog(tx);
  const plan = await tx.subscriptionPlan.findFirstOrThrow({ where: { source: 'NOR', sessionLimit: 4 } });
  await tx.account.update({ where: { id: accountId }, data: { enabled: false } });
  await expect(activateSubscription(tx, accountId, plan.id, start)).rejects.toThrow('MEMBER_REQUIRED');
  await tx.account.update({ where: { id: accountId }, data: { enabled: true, roles: { deleteMany: {} } } });
  await expect(activateSubscription(tx, accountId, plan.id, start)).rejects.toThrow('MEMBER_REQUIRED');
}));

it.each([{}, [], 'invalid', 123, { not: null }].map(value => [value]))('rejects non-UUID input %j before querying', async value => {
  await expect(listSubscriptions(db, value, '2027-01-10')).rejects.toThrow('MEMBER_REQUIRED');
  await expect(activateSubscription(db, value, randomUUID(), start)).rejects.toThrow('MEMBER_REQUIRED');
  await expect(activateSubscription(db, accountId, value, start)).rejects.toThrow('INVALID_PLAN_ID');
});

it('limits history to the requested member', () => isolated(async tx => {
  const otherId = randomUUID();
  await tx.account.create({ data: {
    id: otherId, email: otherId + '@example.test', passwordHash: 'disabled',
    roles: { create: { role: 'MEMBER' } },
  } });
  await freshCatalog(tx);
  const plan = await tx.subscriptionPlan.findUniqueOrThrow({ where: { catalogKey: 'NOR-REFORMER-GROUP-4' } });
  await activateSubscription(tx, accountId, plan.id, start);
  await activateSubscription(tx, otherId, plan.id, start);
  const rows = await listSubscriptions(tx, accountId, '2027-01-10');
  expect(rows.map(row => row.accountId)).toEqual([accountId]);
}));

it('migrates the seven P35 tables with their foreign keys', async () => {
  const links = await db.$queryRaw`
    SELECT t.relname::text AS child, a.attname::text AS field, p.relname::text AS parent
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_class p ON p.oid = c.confrelid
    JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = c.conkey[1]
    WHERE c.contype = 'f' AND t.relnamespace = current_schema()::regnamespace
      AND t.relnamespace = p.relnamespace AND c.convalidated`;
  expect(links.map(r => [r.child, r.field, r.parent])).toEqual(expect.arrayContaining([
    ['AccountRole', 'accountId', 'Account'], ['Session', 'accountId', 'Account'],
    ['SubscriptionPlan', 'serviceId', 'Service'], ['Subscription', 'serviceId', 'Service'],
    ['Subscription', 'planId', 'SubscriptionPlan'], ['Subscription', 'accountId', 'Account'],
    ['SubscriptionFreeze', 'subscriptionId', 'Subscription'], ['SubscriptionFreeze', 'createdById', 'Account'],
  ]));
});

it.each(['disable', 'revoke'])('holds eligibility until activation commits (%s)', action => isolated(async tx => {
  await freshCatalog(tx);
  const plan = await tx.subscriptionPlan.findUniqueOrThrow({ where: { catalogKey: 'NOR-REFORMER-GROUP-4' } });
  await activateSubscription(tx, accountId, plan.id, start);
  // A second transaction must not acquire the conflicting row lock before commit.
  const competing = isolated(async writer => {
    if (action === 'disable') {
      await writer.$queryRaw`SELECT id FROM "Account" WHERE id = ${accountId}::uuid FOR NO KEY UPDATE NOWAIT`;
    } else {
      await writer.$queryRaw`SELECT "accountId" FROM "AccountRole"
        WHERE "accountId" = ${accountId}::uuid AND role = 'MEMBER' FOR UPDATE NOWAIT`;
    }
  });
  await expect(competing).rejects.toMatchObject({
    meta: { driverAdapterError: { cause: { code: '55P03' } } },
  });
}));

// Execute the real query, then commit a concurrent change before Prisma can read a relation.
async function interleave(table, write, read) {
  const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL, options: '-c timezone=UTC' });
  const connect = adapter.connect.bind(adapter);
  let changed = false;
  adapter.connect = async () => {
    const connection = await connect();
    const begin = connection.startTransaction.bind(connection);
    connection.startTransaction = async level => {
      const tx = await begin(level);
      const query = tx.queryRaw.bind(tx);
      tx.queryRaw = async input => {
        const result = await query(input);
        if (!changed && input.sql.includes('"' + table + '"')) {
          changed = true;
          await write();
        }
        return result;
      };
      return tx;
    };
    return connection;
  };
  const reader = new PrismaClient({ adapter });
  try {
    const result = await reader.$transaction(read, { isolationLevel: 'ReadCommitted' });
    expect(changed).toBe(true);
    return result;
  } finally {
    await reader.$disconnect();
  }
}

it('reads one committed version of price and service duration during activation', async () => {
  const plan = await db.subscriptionPlan.create({ data: {
    name: 'Concurrent', type: 'PACKAGE', sessionLimit: 4, price: '270', currency: 'RON', source: 'ACADEMIC',
    validityValue: 1, validityUnit: 'MONTH',
    service: { create: { type: 'GROUP', name: 'Test', durationMinutes: 50 } },
  } });
  try {
    const row = await interleave('SubscriptionPlan', () => db.$transaction([
      db.subscriptionPlan.update({ where: { id: plan.id }, data: { price: '300' } }),
      db.service.update({ where: { id: plan.serviceId }, data: { durationMinutes: 60 } }),
    ]), tx => activateSubscription(tx, accountId, plan.id, start));
    expect([row.purchasePrice.toString(), row.durationMinutes]).toEqual(['270', 50]);
  } finally {
    await db.subscription.deleteMany({ where: { planId: plan.id } });
    await db.subscriptionPlan.delete({ where: { id: plan.id } });
    await db.service.delete({ where: { id: plan.serviceId } });
  }
});

it('reads subscriptions and freezes from one snapshot during a concurrent purchase', async () => {
  const plan = await db.subscriptionPlan.create({ data: { name: 'Concurrent', type: 'UNLIMITED', price: '11' } });
  const data = { accountId, planId: plan.id, startDate: new Date('2027-01-01'), originalExpiryDate: new Date('2027-02-01') };
  const first = await db.subscription.create({ data });
  try {
    const rows = await interleave('Subscription', () => db.$transaction([
      db.subscription.create({ data }),
      db.subscriptionFreeze.create({ data: {
        subscriptionId: first.id, createdById: accountId,
        startDate: new Date('2027-01-10'), endExclusive: new Date('2027-01-12'),
      } }),
    ]), tx => listSubscriptions(tx, accountId, '2027-01-10'));
    expect(rows.map(row => [row.id, row.state])).toEqual([[first.id, 'ACTIVE']]);
    const after = await listSubscriptions(db, accountId, '2027-01-10');
    expect(after).toHaveLength(2);
    expect(after.find(row => row.id === first.id).state).toBe('FROZEN');
  } finally {
    await db.subscriptionFreeze.deleteMany({ where: { subscriptionId: first.id } });
    await db.subscription.deleteMany({ where: { planId: plan.id } });
    await db.subscriptionPlan.delete({ where: { id: plan.id } });
  }
});
