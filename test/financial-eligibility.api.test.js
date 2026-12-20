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
import { activateSubscription } from '../server/subscriptions.js';

const origin = 'http://localhost:3000';
const authSecret = randomBytes(32).toString('hex');
const client = db => request(createApp({ db, origin, authSecret }));
// The API commits purchases across connections. Keep its catalog private even
// while other suites seed and count all NOR products in the default schema.
const schema = 'eligibility_' + randomUUID().replaceAll('-', '');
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

async function correction(sub, difference, ago = 1) {
  const receipt = await db.financialEntry.findFirstOrThrow({ where: { subscriptionId: sub.id } });
  const state = settlement => ({ units: sub.initialSessionLimit, referencePrice: receipt.amount.toFixed(2), settlement });
  const amount = new Prisma.Decimal(difference);
  return db.financialAdjustment.create({ data: {
    originalEntryId: receipt.id, subscriptionId: sub.id, operatorId: manager.id,
    operationKey: randomUUID(), reason: 'internal only', currency: 'RON', amount,
    snapshot: { action: 'RETROACTIVE', originalEntryId: receipt.id, before: state('0.00'),
      corrected: state(amount.toFixed(2)), calculation: { difference: amount.toFixed(2) },
      approval: { role: 'MANAGER', operatorId: manager.id, approvedAt: new Date(Date.now() - ago * 86400000).toISOString() } },
  } });
}

async function settle(item, amount, occurredAt = new Date()) {
  const entry = await db.financialEntry.create({ data: {
    operatorId: manager.id, subscriptionId: item.subscriptionId, operationKey: randomUUID(),
    kind: item.amount.lt(0) ? 'REFUND' : 'COLLECTION', currency: 'RON', amount, occurredAt,
  } });
  await db.financialAdjustment.update({ where: { id: item.id }, data: { settlementId: entry.id } });
}

const url = sub => '/api/subscriptions/' + sub.id + '/conversions';
const preview = (sub, product = target, actor = member) =>
  post(url(sub) + '/preview', actor, randomUUID(), { targetPlanId: product.id });

async function refused(sub, code, product = target) {
  const state = () => Promise.all([db.subscription.findUnique({ where: { id: sub.id } }),
    db.subscription.count(), db.subscriptionConversion.count(), db.refundObligation.count(), db.financialEntry.count()]);
  const before = await state();
  const { body } = await preview(sub, product).expect(422);
  expect(body).toMatchObject({ eligible: false, code, reasons: [code] });
  expect(await state()).toEqual(before);
}

async function convert(sub, product) {
  const { body: quote } = await preview(sub, product).expect(200);
  const { body } = await post(url(sub), manager, randomUUID(), {
    targetPlanId: product.id, previewVersion: quote.previewVersion, acceptedDifference: quote.difference,
    ...(quote.financialAction === 'COLLECT' ? { paymentReceived: true } : {}),
  }).expect(201);
  return body.destination;
}

it('D-047 paying an earlier obligation does not release another cent of capacity', async () => {
  const sub = await purchase();
  const debt = await correction(sub, '-270.01');
  await refused(sub, 'INSUFFICIENT_REFUND_BASIS');
  await settle(debt, '270.01');
  await refused(sub, 'INSUFFICIENT_REFUND_BASIS');
});

it('D-047 an overdue debt still permits a refund exactly at the remaining cap', async () => {
  const sub = await purchase();
  await correction(sub, '-270', 12);
  expect((await preview(sub).expect(200)).body.difference).toBe('-230.00');
});

it('D-057 an unpaid positive correction blocks a refund too', async () => {
  const sub = await purchase();
  await correction(sub, '50');
  await refused(sub, 'UNPAID_POSITIVE_ADJUSTMENT');
});

it('D-051 a mismatched receipt makes a positive correction unverifiable', async () => {
  const sub = await purchase();
  const item = await correction(sub, '50');
  // PostgreSQL guarantees the amount. The application must also prove the chronology.
  await settle(item, '50', new Date(Date.parse(item.snapshot.approval.approvedAt) - 1));
  await refused(sub, 'UNVERIFIED_FINANCIAL_BASIS');
});

it('D-046 incident cash cannot fund a contractual refund', async () => {
  const sub = await purchase();
  await correction(sub, '-300');
  await post('/api/financial-reconciliations', manager, randomUUID(), {
    action: 'REPORT', amount: '50.00', currency: 'RON', subscriptionId: sub.id, reason: 'failed confirmation',
    originalOperationKey: randomUUID(), evidence: randomUUID(), occurredAt: new Date().toISOString(),
  }).expect(201);
  await refused(sub, 'INSUFFICIENT_REFUND_BASIS');
});

it('D-055 carries a verified root correction forward to the active successor', async () => {
  const sub = await purchase();
  await correction(sub, '-271');
  const next = await convert(sub, upgrade);
  await refused(next, 'INSUFFICIENT_REFUND_BASIS');
  expect((await preview(next, plan).expect(200)).body.eligible).toBe(true);
});

it('D-051 an unsupported successor adjustment cannot grant eligibility', async () => {
  const next = await convert(await purchase(), upgrade);
  await correction(next, '-1', 0);
  await refused(next, 'UNVERIFIED_FINANCIAL_BASIS', plan);
});

it('C-013 keeps versions stable across unrelated corrections and protects internal amounts', async () => {
  const sub = await purchase(), other = await purchase();
  await correction(sub, '-700');
  const first = (await preview(sub, upgrade).expect(200)).body;
  await correction(other, '-50');
  for (const actor of [member, desk]) {
    const { body } = await preview(sub, upgrade, actor).expect(200);
    expect(body.previewVersion).toBe(first.previewVersion);
    expect(JSON.stringify(body)).not.toMatch(/internal only|financialDeficit|netFinancialBalance|outstandingRefunds|approval|operationKey|evidence|snapshot/);
  }
});
