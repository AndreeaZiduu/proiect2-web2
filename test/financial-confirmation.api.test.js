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
const schema = 'confirmation_' + randomUUID().replaceAll('-', '');
let plan, target, upgrade;
let db, api, csrf, manager, desk, member;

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
  await seedCatalog(db);
  await seedAcademicCatalog(db);
  const group = await db.subscriptionPlan.findMany({ where: { type: 'PACKAGE', service: { type: 'GROUP' } } });
  plan = group.find(p => p.sessionLimit === 8);
  upgrade = group.find(p => p.sessionLimit === 12);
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

async function purchase() {
  const purchasedAt = new Date(Date.now() - 15 * 86400000);
  const sub = await activateSubscription(db, member.id, plan.id, purchasedAt);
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

async function correction(tx, sub, from, to, ago = 0) {
  const receipt = await tx.financialEntry.findFirstOrThrow({ where: { subscriptionId: sub.id } });
  const state = settlement => ({ units: sub.initialSessionLimit, referencePrice: receipt.amount.toFixed(2), settlement });
  const amount = new Prisma.Decimal(to).minus(from);
  return tx.financialAdjustment.create({ data: {
    originalEntryId: receipt.id, subscriptionId: sub.id, operatorId: manager.id,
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

// The adjustment is a controlled writer using the member lock, not an approval endpoint.
it.each([
  ['0.00', '50.00', 422, 'UNPAID_POSITIVE_ADJUSTMENT'],
  ['0.00', '-270.01', 422, 'INSUFFICIENT_REFUND_BASIS'],
  ['-700.00', '-700.01', 409, 'PREVIEW_STALE'],
])('C-014 waits for a correction from %s to %s before deciding', async (from, to, status, code) => {
  const sub = await purchase();
  const deficit = from !== '0.00';
  if (deficit) await correction(db, sub, '0.00', from, 1);
  const confirm = await offer(sub, deficit ? upgrade : target);
  let pending;
  try {
    const expected = await db.$transaction(async tx => {
      await lockMember(tx, member.id);
      await correction(tx, sub, from, to);
      pending = confirm().then(response => response);
      await expect.poll(async () => {
        const [row] = await tx.$queryRaw`SELECT count(*)::int AS waiting FROM pg_locks
          WHERE locktype = 'advisory' AND NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))`;
        return row.waiting;
      }, { timeout: 3000 }).toBeGreaterThan(0);
      return state(tx, sub);
    }, { timeout: 6000 });
    const response = await pending;
    expect(response.status).toBe(status);
    expect(response.body.code).toBe(code);
    if (status === 409) expect(response.body.reason).toBe('CONDITIONS_CHANGED');
    expect(await state(db, sub)).toEqual(expected);
  } finally {
    if (pending) await pending;
  }
}, 10000);

it('C-014 rolls back a failed deficit collection including its grant, then accepts the same key once', async () => {
  const sub = await purchase();
  await correction(db, sub, '0.00', '-700.00', 1);
  const confirm = await offer(sub, upgrade);
  const before = await state(db, sub);
  const balance = await position(sub);
  expect(balance).toMatchObject({ financialDeficit: '200.00', outstandingRefunds: '700.00' });
  await db.$executeRawUnsafe('ALTER TABLE "FinancialEntry" ADD CONSTRAINT fail_collection CHECK (false) NOT VALID');
  try {
    await confirm().expect(500);
    expect(await state(db, sub)).toEqual(before);
    expect(await position(sub)).toEqual(balance);
  } finally {
    await db.$executeRawUnsafe('ALTER TABLE "FinancialEntry" DROP CONSTRAINT fail_collection');
  }
  const success = await confirm().expect(201);
  expect((await confirm().expect(201)).body).toEqual(success.body);
  const rows = await state(db, sub);
  expect(rows).toHaveLength(2);
  expect(rows.find(s => s.id === sub.id).adjustments).toEqual(before[0].adjustments);
  expect(rows.flatMap(s => s.financialEntries).filter(e => e.conversionId)).toHaveLength(1);
  expect(await position(sub)).toMatchObject({ outstandingRefunds: '700.00', totalRefundObligations: '700.00' });
});

it('C-014 replays the original authorized result after a new blocking adjustment', async () => {
  const sub = await purchase();
  const confirm = await offer(sub, target);
  const original = await confirm().expect(201);
  await correction(db, sub, '0.00', '50.00');
  const before = await state(db, sub);
  const source = before.find(s => s.id === sub.id);
  expect(source.outgoing.refund.amount.toFixed(2)).toBe('230.00');
  expect(source.adjustments).toHaveLength(1);
  expect((await confirm().expect(201)).body).toEqual(original.body);
  expect(await state(db, sub)).toEqual(before);
});

it('C-014 refuses an indistinguishable receipt, then confirms and reconstructs the chain', async () => {
  const sub = await purchase();
  const item = await correction(db, sub, '0.00', '50.00', 1);
  const instant = new Date();
  const payment = await db.financialEntry.create({ data: {
    operatorId: manager.id, subscriptionId: sub.id, operationKey: randomUUID(),
    kind: 'COLLECTION', currency: 'RON', amount: item.amount, occurredAt: instant, recordedAt: instant,
  } });
  await db.financialAdjustment.update({ where: { id: item.id }, data: { settlementId: payment.id } });
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    vi.setSystemTime(instant);
    const before = await state(db, sub);
    const confirm = await offer(sub, target);
    const refused = await confirm().expect(422);
    expect(refused.body.code).toBe('UNVERIFIED_FINANCIAL_BASIS');
    expect(await state(db, sub)).toEqual(before);
    expect(await position(sub)).toMatchObject({ totalCollected: '550.00', refundable: '550.00' });

    vi.setSystemTime(new Date(+instant + 1));
    const retry = await offer(sub, target);
    await retry().expect(201);
    const rows = await state(db, sub);
    expect(rows).toHaveLength(2);
    expect(rows.find(s => s.id === sub.id).outgoing.confirmedAt.getTime()).toBe(+instant + 1);
    expect(await position(sub)).toMatchObject({ totalCollected: '550.00', totalRefundObligations: '230.00',
      netFinancialBalance: '320.00', refundable: '320.00' });
  } finally {
    vi.useRealTimers();
  }
});
