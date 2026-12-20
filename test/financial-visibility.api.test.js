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
const schema = 'visibility_' + randomUUID().replaceAll('-', '');
let plan, target;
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

async function purchase() {
  const sub = await activateSubscription(db, member.id, plan.id, new Date());
  await db.financialEntry.create({ data: {
    operatorId: desk.id, subscriptionId: sub.id, operationKey: randomUUID(), kind: 'COLLECTION',
    currency: plan.currency, amount: plan.price, evidence: randomUUID(), occurredAt: new Date(Date.now() - 30 * 86400000),
  } });
  return sub;
}

function post(url, actor, key, body) {
  return api.post(url).set('Cookie', actor.cookie + '; ' + csrf.headers['set-cookie'][0].split(';')[0])
    .set('Origin', origin).set('X-CSRF-Token', csrf.body.token).set('Idempotency-Key', key).send(body);
}


const history = '/api/members/';
const portfolio = () => history + member.id + '/financial-history';
const own = sub => '/api/me/subscriptions/' + sub.id + '/conversions';
const staff = (sub, owner = member) => history + owner.id + '/subscriptions/' + sub.id + '/conversions';
const get = (url, actor) => api.get(url).set('Cookie', actor.cookie);
const read = async (url, actor) => (await get(url, actor).expect(200)).body;

async function correction(sub, from, to, ago = 0, invalid = false) {
  const receipt = await db.financialEntry.findFirstOrThrow({ where: { subscriptionId: sub.id } });
  const date = new Date(Date.now() - ago * 86400000);
  const rights = settlement => ({ units: 8, referencePrice: '500.00', settlement: settlement.toFixed(2) });
  const amount = new Prisma.Decimal(to - from);
  return db.financialAdjustment.create({ data: {
    originalEntryId: receipt.id, subscriptionId: sub.id, operatorId: manager.id,
    operationKey: randomUUID(), reason: 'internal only', currency: 'RON', amount,
    snapshot: invalid ? { action: 'RETROACTIVE', evidence: { reason: 'internal only' } } :
      { action: 'RETROACTIVE', originalEntryId: receipt.id, before: rights(from), corrected: rights(to),
      calculation: { difference: amount.toFixed(2) },
      approval: { role: 'MANAGER', operatorId: manager.id, approvedAt: date.toISOString() } },
  } });
}

function restricted(body) {
  expect(JSON.stringify(body)).not.toMatch(/internal only|"(operationKey|originalOperationKey|snapshot|evidence|reason|operatorId|approval|financialDeficit|netFinancialBalance|netCashFlow|paidRefundObligations|overdueRefunds|recordedAt)"\s*:/);
}

it('C-018 gives the manager the verified position per chain', async () => {
  const sub = await purchase();
  await correction(sub, 0, -700);
  const chain = (await read(portfolio(), manager)).chains.find(c => c.subscriptionId === sub.id);
  expect(chain).toMatchObject({ collected: '500.00', totalCollected: '500.00', totalRefunded: '0.00',
    netCashFlow: '500.00', totalRefundObligations: '700.00', paidRefundObligations: '0.00',
    outstandingRefunds: '700.00', overdueRefunds: '0.00', netFinancialBalance: '-200.00',
    refundable: '0.00', financialDeficit: '200.00' });
});

it('D-054 keeps individual desk receipts without internal reconciliation', async () => {
  const sub = await purchase();
  await correction(sub, 0, -600);
  for (const url of [portfolio(), staff(sub)]) {
    const body = await read(url, desk);
    restricted(body);
    expect(body.entries).toContainEqual(expect.objectContaining({ subscriptionId: sub.id, amount: '500.00' }));
  }
});

it('C-015 shows the owner a simplified adjustment without administrative text', async () => {
  const sub = await purchase();
  await correction(sub, 0, -40);
  const body = await read(own(sub), member);
  restricted(body);
  expect(body.adjustments).toMatchObject([{ amount: '-40.00', currency: 'RON', explanation: null,
    status: 'PENDING', dueDate: expect.any(String), approvedAt: expect.any(String), paidAt: null }]);
});

it('C-015 checks ownership even when a valid subscription UUID is known', async () => {
  const sub = await purchase(), other = await session('MEMBER');
  await get(own(sub), other).expect(404);
  await get(staff(sub, other), manager).expect(404);
  await get(staff(sub), member).expect(403);
});

it('D-054 denies instructors all commercial history', async () => {
  const actor = await session('INSTRUCTOR'), sub = await purchase();
  for (const url of [own(sub), staff(sub), portfolio()]) await get(url, actor).expect(403);
});

it('requires authentication before reading any history', async () => {
  const sub = await purchase();
  for (const url of [own(sub), staff(sub), portfolio()]) await api.get(url).expect(401);
});

it('uses only the active role of a multi-role account', async () => {
  const sub = await purchase();
  await get(staff(sub), instructor).expect(403);
  restricted(await read(staff(sub), await session('RECEPTIONIST', ['MANAGER', 'RECEPTIONIST'])));
});

it('C-015 follows both ends of a replacement and preserves transferred and cancelled freezes', async () => {
  const sub = await purchase();
  const day = n => new Date(+new Date(studioDate(new Date())) + n * 86400000);
  for (const n of [2, 45]) await db.subscriptionFreeze.create({ data: { subscriptionId: sub.id,
    createdById: manager.id, startDate: day(n), endExclusive: day(n + 4) } });
  const url = '/api/subscriptions/' + sub.id + '/conversions';
  const { body: quote } = await post(url + '/preview', manager, randomUUID(), { targetPlanId: target.id }).expect(200);
  const { body: { destination } } = await post(url, manager, randomUUID(), {
    targetPlanId: target.id, previewVersion: quote.previewVersion, acceptedDifference: quote.difference }).expect(201);
  const body = await read(own(sub), member);
  expect(await read(own(destination), member)).toEqual(body);
  expect(body.subscriptions).toMatchObject([{ id: sub.id, state: 'REPLACED',
    freezes: [{ transferredToId: expect.any(String) }, { cancelled: true }] },
  { id: destination.id, state: 'ACTIVE', effectiveExpiry: quote.targetExpiry }]);
  expect(body.conversions).toMatchObject([{ sourceId: sub.id, targetId: destination.id, settlement: '-230.00' }]);
  expect(body.obligations).toMatchObject([{ amount: '230.00', status: 'PENDING' }]);
  restricted(body);
});

it('keeps independent purchases out of the selected chain', async () => {
  const sub = await purchase(), other = await purchase();
  const body = await read(staff(sub), manager);
  expect(body.subscriptions.map(s => s.id)).toEqual([sub.id]);
  expect(JSON.stringify(body)).not.toContain(other.id);
  expect(body.chains[0].totalCollected).toBe('500.00');
});

it('keeps REPORT and SETTLE cash out of the owner history and the contractual balance', async () => {
  const sub = await purchase();
  const data = { amount: '50.00', currency: 'RON', subscriptionId: sub.id, occurredAt: new Date().toISOString() };
  const submit = fields => post('/api/financial-reconciliations', manager, randomUUID(),
    { ...data, evidence: randomUUID(), ...fields }).expect(201);
  const { body: { adjustmentId } } = await submit({ action: 'REPORT', originalOperationKey: randomUUID(), reason: 'internal only' });
  await submit({ action: 'SETTLE', adjustmentId });
  const body = await read(own(sub), member);
  expect(body.entries).toHaveLength(1);
  expect(body.adjustments).toEqual([]);
  expect((await read(staff(sub), manager)).chains[0]).toMatchObject({ totalCollected: '550.00',
    totalRefunded: '50.00', paidRefundObligations: '0.00', netFinancialBalance: '500.00' });
});

it('separates overdue and pending debts in the same response', async () => {
  const sub = await purchase();
  await correction(sub, 0, -100, 15);
  await correction(sub, -100, -150);
  const body = await read(staff(sub), manager);
  expect(body.chains[0]).toMatchObject({ overdueRefunds: '100.00', outstandingRefunds: '150.00' });
  expect(body.obligations.map(o => o.status).sort()).toEqual(['OVERDUE', 'PENDING']);
});

it('does not fabricate a zero balance or expose nested evidence for unverified data', async () => {
  const sub = await purchase();
  await correction(sub, 0, -100, 0, true);
  const chain = (await read(staff(sub), manager)).chains[0];
  expect(chain.refundable).toBeNull();
  expect(chain.netFinancialBalance ?? null).toBeNull();
  restricted(await read(own(sub), member));
});
