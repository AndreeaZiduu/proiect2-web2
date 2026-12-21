import { setTimeout as delay } from 'node:timers/promises';
import { randomBytes, randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createApp } from '../server/app.js';
import { hashToken } from '../server/authorization.js';
import { activateSubscription } from '../server/subscriptions.js';
import { seedCatalog } from '../scripts/seed-catalog.js';
import { seedAcademicCatalog } from '../scripts/seed-academic-catalog.js';
import { migrateTestDatabase } from './migrate.js';

const schema = 'catalog_api_' + randomUUID().replaceAll('-', '');
const origin = 'http://localhost:3000';
const catalog = '/api/commercial-catalog';
const settings = '/api/settings/off-peak';
const oldWindows = [{ weekday: 1, startMinute: 600, endMinute: 720 }];
const newWindows = [{ weekday: 2, startMinute: 0, endMinute: 1440 }];
let db, api, csrf, plan, sourcePlan, memberId, receptionistId;
const cookies = {};

beforeAll(async () => {
  const connectionString = migrateTestDatabase(schema);
  db = new PrismaClient({ adapter: new PrismaPg({ connectionString, options: '-c timezone=UTC -c search_path=' + schema }, { schema }) });
  await db.$transaction(seedCatalog);
  await db.$transaction(seedAcademicCatalog);
  const service = { type: 'GROUP' };
  plan = await db.subscriptionPlan.findFirstOrThrow({ where: { type: 'OFF_PEAK', sessionLimit: 4, service } });
  sourcePlan = await db.subscriptionPlan.findFirstOrThrow({ where: { type: 'PACKAGE', sessionLimit: 4, service } });
  api = request(createApp({ db, origin, authSecret: randomBytes(32).toString('hex') }));
  csrf = await api.get('/api/csrf').expect(200);
  for (const role of ['MEMBER', 'INSTRUCTOR', 'RECEPTIONIST', 'MANAGER']) {
    const id = randomUUID(), token = randomBytes(32).toString('hex');
    await db.account.create({ data: { id, email: id + '@example.test', passwordHash: 'disabled',
      roles: { create: role === 'INSTRUCTOR' ? [{ role }, { role: 'MANAGER' }] : [{ role }] },
      sessions: { create: { activeRole: role, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 86400000) } },
    } });
    cookies[role] = '__Host-p35-session=' + token;
    if (role === 'MEMBER') memberId = id;
    if (role === 'RECEPTIONIST') receptionistId = id;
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

const get = (path, role) => api.get(path).set('Cookie', cookies[role]);
const change = (req, role) => req.set('Cookie', cookies[role] + '; ' + csrf.headers['set-cookie'][0].split(';')[0])
  .set('Origin', origin).set('X-CSRF-Token', csrf.body.token);
const put = (windows, role = 'MANAGER', planId = plan.id) =>
  change(api.put(settings), role).send({ planId, windows });
const offers = response => response.body.services.flatMap(service => service.plans);
const current = async () => (await get(settings, 'MANAGER').expect(200)).body.plans.find(p => p.planId === plan.id);

it('shows both catalogs to commercial roles and member while the public catalog stays NOR-only', async () => {
  const publicOffers = offers(await api.get('/api/catalog').expect(200));
  expect(publicOffers).toHaveLength(8);
  expect(publicOffers.map(p => p.id)).not.toContain(plan.id);
  for (const role of ['MEMBER', 'RECEPTIONIST', 'MANAGER']) {
    const plans = offers(await get(catalog, role).expect(200));
    expect(plans.filter(p => p.source === 'NOR')).toHaveLength(8);
    expect(plans.filter(p => p.source === 'ACADEMIC')).toHaveLength(12);
    expect(plans.find(p => p.id === plan.id)).toMatchObject({
      canActivate: false, unavailableReason: 'OFF_PEAK_NOT_CONFIGURED',
    });
  }
  await api.get(catalog).expect(401);
  await get(catalog, 'INSTRUCTOR').expect(403);
});

it('requires an active manager and CSRF to manage off-peak windows', async () => {
  await api.get(settings).expect(401);
  for (const role of ['MEMBER', 'RECEPTIONIST', 'INSTRUCTOR']) {
    await get(settings, role).expect(403);
    await put(oldWindows, role).expect(403);
  }
  await api.put(settings).set('Cookie', cookies.MANAGER).send({ planId: plan.id, windows: oldWindows }).expect(403);
  expect(await current()).toMatchObject({ windows: [] });
});

it('validates replacement, rejects malformed or duplicate windows and preserves purchases', async () => {
  await expect(activateSubscription(db, memberId, plan.id, new Date())).rejects.toThrow('INCOMPLETE_PLAN');
  await put(oldWindows).expect(200);
  const bought = await activateSubscription(db, memberId, plan.id, new Date());
  expect(bought.offPeakWindows).toEqual(oldWindows);
  expect(offers(await get(catalog, 'MEMBER').expect(200)).find(p => p.id === plan.id))
    .toMatchObject({ canActivate: true, unavailableReason: null });
  await put([]).expect(400, { code: 'INVALID_REQUEST' });
  expect(await current()).toMatchObject({ windows: oldWindows });
  await put([oldWindows[0], oldWindows[0]]).expect(400);
  await put([...oldWindows, { weekday: 8, startMinute: 0, endMinute: 1440 }]).expect(400);
  await put(oldWindows, 'MANAGER', sourcePlan.id).expect(422);
  await put(oldWindows, 'MANAGER', randomUUID()).expect(404);
  expect(await current()).toMatchObject({ windows: oldWindows });
  await put(newWindows).expect(200);
  expect(await current()).toMatchObject({ windows: newWindows });
  expect((await db.subscription.findUniqueOrThrow({ where: { id: bought.id } })).offPeakWindows).toEqual(oldWindows);
  expect((await activateSubscription(db, memberId, plan.id, new Date())).offPeakWindows).toEqual(newWindows);
});

it('keeps the previous snapshot visible during a write and rechecks confirmation after the lock', async () => {
  await put(oldWindows).expect(200);
  const source = await activateSubscription(db, memberId, sourcePlan.id, new Date());
  await db.financialEntry.create({ data: { subscriptionId: source.id, operatorId: receptionistId,
    operationKey: randomUUID(), kind: 'COLLECTION', amount: sourcePlan.price, currency: sourcePlan.currency, occurredAt: new Date() } });
  const path = '/api/subscriptions/' + source.id + '/conversions';
  const data = { targetPlanId: plan.id };
  const { body: quote } = await change(api.post(path + '/preview'), 'MANAGER').send(data).expect(200);
  expect(quote).toMatchObject({ eligible: true, targetOffPeakWindows: oldWindows });
  const buyerId = randomUUID();
  await db.account.create({ data: { id: buyerId, email: buyerId + '@example.test', passwordHash: 'disabled',
    roles: { create: { role: 'MEMBER' } } } });
  let release, locked;
  const gate = new Promise(resolve => { release = resolve; });
  const blocker = new Promise(resolve => { locked = resolve; });
  const hold = db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "OffPeakWindow" WHERE "planId" = ${plan.id}::uuid FOR UPDATE`;
    const [{ pid }] = await tx.$queryRaw`SELECT pg_backend_pid() AS pid`;
    locked(pid);
    await gate;
  }, { timeout: 10000 });
  const pid = await Promise.race([blocker, hold]);
  const write = put(newWindows).then(response => response);
  let confirmation, activation;
  try {
    const writer = await waitForBlocker(pid);
    expect(await current()).toMatchObject({ windows: oldWindows });
    activation = activateSubscription(db, buyerId, plan.id, new Date());
    const buyer = await waitForBlocker(writer);
    confirmation = change(api.post(path), 'MANAGER').set('Idempotency-Key', randomUUID())
      .send({ ...data, previewVersion: quote.previewVersion, acceptedDifference: quote.difference })
      .then(response => response);
    await waitForBlocker(writer, buyer, buyer);
  } finally {
    release();
    await Promise.all([hold, write, confirmation, activation]);
  }
  expect((await write).status).toBe(200);
  expect(await confirmation).toMatchObject({ status: 409, body: { code: 'PREVIEW_STALE' } });
  expect(await db.subscriptionConversion.count({ where: { sourceId: source.id } })).toBe(0);
  expect((await activation).offPeakWindows).toEqual(newWindows);
}, 15000);

async function waitForBlocker(pid, excluded = 0, queuedBehind = 0) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const [blocked] = await db.$queryRaw`
      SELECT pid FROM pg_stat_activity WHERE pid <> ${excluded}::int AND (${pid}::int = ANY(pg_blocking_pids(pid)) OR ${queuedBehind}::int = ANY(pg_blocking_pids(pid)))`;
    if (blocked) return blocked.pid;
    await delay(20);
  }
  throw new Error('Expected PostgreSQL lock wait');
}
