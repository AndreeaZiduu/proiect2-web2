import { randomBytes, randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { createApp } from '../server/app.js';
import { hashToken } from '../server/authorization.js';
import { activateSubscription, studioDate } from '../server/subscriptions.js';
import { seedAcademicCatalog } from '../scripts/seed-academic-catalog.js';
import { seedCatalog } from '../scripts/seed-catalog.js';
import { migrateTestDatabase } from './migrate.js';

const schema = 'waitlist_' + randomUUID().replaceAll('-', '');
const origin = 'http://localhost:3000';
const accounts = {};
let db, api, csrf, plan, room;

beforeAll(async () => {
  const connectionString = migrateTestDatabase(schema);
  db = new PrismaClient({ adapter: new PrismaPg({ connectionString,
    options: '-c timezone=UTC -c search_path=' + schema }, { schema }) });
  await db.$transaction(seedCatalog);
  await db.$transaction(seedAcademicCatalog);
  plan = await db.subscriptionPlan.findFirstOrThrow({ where: {
    type: 'PACKAGE', sessionLimit: 4, service: { type: 'GROUP' },
  } });
  for (const [label, role] of [['first', 'MEMBER'], ['second', 'MEMBER'], ['third', 'MEMBER'], ['desk', 'RECEPTIONIST'],
    ['manager', 'MANAGER'], ['instructor', 'INSTRUCTOR']]) {
    const id = randomUUID(), token = randomBytes(32).toString('hex');
    await db.account.create({ data: { id, email: id + '@example.test', passwordHash: 'disabled',
      roles: { create: [{ role }] }, sessions: { create: { activeRole: role, tokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + 86400000) } } } });
    accounts[label] = { id, cookie: '__Host-p35-session=' + token };
  }
  api = request(createApp({ db, origin, authSecret: randomBytes(32).toString('hex') }));
  csrf = await api.get('/api/csrf').expect(200);
  for (const actor of ['first', 'second', 'third']) {
    await activateSubscription(db, accounts[actor].id, plan.id, new Date());
  }
  room = (await post('/api/rooms', { name: 'Sala pentru lista de așteptare' }, 'manager').expect(201)).body;
}, 30000);

afterAll(async () => {
  if (!db) return;
  try {
    await db.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
  } finally {
    await db.$disconnect();
  }
});

function post(path, body, actor, key = randomUUID()) {
  return write(api.post(path), body, actor, key);
}

function write(req, body, actor, key = randomUUID()) {
  return req
    .set('Cookie', accounts[actor].cookie + '; ' + csrf.headers['set-cookie'][0].split(';')[0])
    .set('Origin', origin).set('X-CSRF-Token', csrf.body.token).set('Idempotency-Key', key).send(body);
}

async function makeClass(days, time) {
  const date = studioDate(new Date(Date.now() + days * 86400000));
  const result = await post('/api/classes', { roomId: room.id, instructorId: accounts.instructor.id,
    serviceId: plan.serviceId, date, time, durationMinutes: 50, capacity: 1 }, 'manager').expect(201);
  return result.body.occurrences[0];
}

const tick = async () => (await import('../server/waitlist.js')).runWaitlistJob(db);
const queue = cls => '/api/classes/' + cls.id + '/waitlist';
const booking = cls => '/api/classes/' + cls.id + '/reservations';
const offer = id => '/api/waitlist/' + id;
const own = actor => api.get('/api/me/waitlist').set('Cookie', accounts[actor].cookie).expect(200);

it('serializes promotion and prevents a direct booking from taking an offered place', async () => {
  const cls = await makeClass(4, '10:00');
  const filled = (await post(booking(cls), {}, 'first').expect(201)).body;
  const signupKey = randomUUID();
  const second = (await post(queue(cls), {}, 'second', signupKey).expect(201)).body;
  expect((await post(queue(cls), {}, 'second', signupKey).expect(201)).body.id).toBe(second.id);
  const third = (await post(queue(cls), {}, 'third').expect(201)).body;
  await post('/api/reservations/' + filled.id + '/cancel', {}, 'first').expect(200);
  const race = await Promise.all([tick(), tick(), post(booking(cls), {}, 'first')]);
  expect(race[2].status).toBe(409);
  expect(await db.waitlistEntry.findUniqueOrThrow({ where: { id: third.id } })).toMatchObject({ status: 'WAITING' });
  const held = await db.waitlistEntry.findUniqueOrThrow({ where: { id: second.id } });
  expect(held).toMatchObject({ status: 'OFFERED', expiresAt: expect.any(Date) });
  expect(+held.expiresAt - +held.offeredAt).toBe(30 * 60000);
  expect(await db.sessionCreditEntry.count({ where: { classStart: new Date(cls.startsAt), kind: 'USE' } })).toBe(1);
  await post(offer(second.id) + '/confirm', {}, 'third').expect(404);
  const key = randomUUID();
  const results = await Promise.all([post(offer(second.id) + '/confirm', {}, 'second', key).expect(201),
    post(offer(second.id) + '/confirm', {}, 'second', key).expect(201)]);
  expect(results[0].body).toEqual(results[1].body);
  expect(await db.reservation.count({ where: { occurrenceId: cls.id, cancelledAt: null } })).toBe(1);
  expect(await db.sessionCreditEntry.count({ where: { classStart: new Date(cls.startsAt), kind: 'USE' } })).toBe(2);
  expect((await own('second')).body.entries[0].notices).toEqual(expect.arrayContaining([
    expect.objectContaining({ kind: 'OFFERED' }),
  ]));
});

it('withdraws an offer, then promotes the next member even one minute before class', async () => {
  const cls = await makeClass(5, '10:00');
  const filled = (await post(booking(cls), {}, 'first').expect(201)).body;
  const second = (await post(queue(cls), {}, 'second').expect(201)).body;
  const third = (await post(queue(cls), {}, 'third').expect(201)).body;
  const startsAt = +new Date(cls.startsAt);
  try {
    vi.setSystemTime(new Date(startsAt - 150000));
    await post('/api/reservations/' + filled.id + '/cancel', {}, 'first').expect(200);
    await tick();
    const held = await db.waitlistEntry.findUniqueOrThrow({ where: { id: second.id } });
    expect(+held.expiresAt - +held.offeredAt).toBe(120000);
    vi.setSystemTime(new Date(startsAt - 60000));
    await post(offer(second.id) + '/withdraw', {}, 'second').expect(200);
    await tick();
    const next = await db.waitlistEntry.findUniqueOrThrow({ where: { id: third.id } });
    expect(next.status).toBe('OFFERED');
    expect(+next.expiresAt).toBe(startsAt);
    vi.setSystemTime(new Date(startsAt));
    await tick();
    await post(offer(third.id) + '/confirm', {}, 'third').expect(409);
    expect(await db.waitlistEntry.findUniqueOrThrow({ where: { id: third.id } })).toMatchObject({ status: 'EXPIRED' });
  } finally {
    vi.useRealTimers();
  }
});

it('skips an ineligible member, preserves position and revokes an unusable offer', async () => {
  const cls = await makeClass(8, '10:00');
  const filled = (await post(booking(cls), {}, 'first').expect(201)).body;
  const second = (await post(queue(cls), {}, 'second').expect(201)).body;
  const third = (await post(queue(cls), {}, 'third').expect(201)).body;
  const clearMember = actor => db.accountRole.delete({ where: {
    accountId_role: { accountId: accounts[actor].id, role: 'MEMBER' },
  } });
  const restore = async actor => {
    const accountId = accounts[actor].id;
    await db.accountRole.create({ data: { accountId, role: 'MEMBER' } });
    await db.session.updateMany({ where: { accountId }, data: { activeRole: 'MEMBER' } });
  };

  await clearMember('second');
  try {
    await post('/api/reservations/' + filled.id + '/cancel', {}, 'first').expect(200);
    await tick();
    const untouched = await db.waitlistEntry.findUniqueOrThrow({ where: { id: second.id } });
    expect(untouched.status).toBe('WAITING');
    expect((await db.waitlistEntry.findUniqueOrThrow({ where: { id: third.id } })).status).toBe('OFFERED');
  } finally {
    await restore('second');
  }

  await clearMember('third');
  try {
    await tick();
    expect((await db.waitlistEntry.findUniqueOrThrow({ where: { id: second.id } })).status).toBe('OFFERED');
    expect(await db.waitlistNotice.count({ where: { entryId: third.id, kind: 'REVOKED' } })).toBe(1);
    expect((await db.waitlistEntry.findUniqueOrThrow({ where: { id: third.id } })).status).toBe('REVOKED');
  } finally {
    await restore('third');
  }
});

it('limits configuration to managers and preserves the deadline of an existing offer', async () => {
  const cls = await makeClass(9, '10:00');
  const filled = (await post(booking(cls), {}, 'first').expect(201)).body;
  const second = (await post(queue(cls), {}, 'second').expect(201)).body;
  await post('/api/reservations/' + filled.id + '/cancel', {}, 'first').expect(200);
  await tick();
  const previous = await db.waitlistEntry.findUniqueOrThrow({ where: { id: second.id } });
  const path = '/api/settings/waitlist';
  const defaults = (await api.get(path).set('Cookie', accounts.manager.cookie).expect(200)).body;
  const revised = { ...defaults, offerMinutes: [21, 14, 4, 1] };
  await write(api.put(path), revised, 'second').expect(403);
  await write(api.put(path), { ...revised, mediumFromMinutes: defaults.longAboveMinutes }, 'manager').expect(400);
  await write(api.put(path), revised, 'manager').expect(200);
  try {
    await tick();
    const restored = await db.waitlistEntry.findUniqueOrThrow({ where: { id: second.id } });
    expect(restored.expiresAt).toEqual(previous.expiresAt);
    expect(await db.waitlistNotice.count({ where: { entryId: second.id, kind: 'OFFERED' } })).toBe(1);
  } finally {
    await write(api.put(path), defaults, 'manager').expect(200);
  }
});

it('counts active offers when changing class capacity', async () => {
  const cls = await makeClass(10, '10:00');
  const filled = (await post(booking(cls), {}, 'first').expect(201)).body;
  const second = (await post(queue(cls), {}, 'second').expect(201)).body;
  const path = '/api/classes/' + cls.id;
  await write(api.patch(path), { capacity: 2 }, 'manager').expect(200);
  await tick();
  await write(api.patch(path), { capacity: 1 }, 'manager').expect(409, { code: 'RESERVATION_CONFLICT' });
  await post('/api/reservations/' + filled.id + '/cancel', {}, 'first').expect(200);
  const old = await db.waitlistEntry.findUniqueOrThrow({ where: { id: second.id } });
  await write(api.patch(path), { time: '11:00' }, 'manager').expect(200);
  const updated = await db.waitlistEntry.findUniqueOrThrow({ where: { id: second.id }, include: { notices: true } });
  expect(updated.expiresAt).toEqual(old.expiresAt);
  expect(updated.notices).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'SCHEDULE_CHANGED' })]));
});

it('automatically advances the queue after an expired offer and preserves its history', async () => {
  const cls = await makeClass(11, '10:00');
  const filled = (await post(booking(cls), {}, 'first').expect(201)).body;
  const second = (await post(queue(cls), {}, 'second').expect(201)).body;
  const third = (await post(queue(cls), {}, 'third').expect(201)).body;
  await post('/api/reservations/' + filled.id + '/cancel', {}, 'first').expect(200);
  const { startWaitlistJob } = await import('../server/waitlist.js');
  const stop = startWaitlistJob(db, console, 20);
  try {
    await vi.waitFor(async () => {
      expect((await db.waitlistEntry.findUniqueOrThrow({ where: { id: second.id } })).status).toBe('OFFERED');
    });
    const firstOffer = await db.waitlistEntry.findUniqueOrThrow({ where: { id: second.id } });
    vi.setSystemTime(firstOffer.expiresAt);
    await vi.waitFor(async () => {
      expect((await db.waitlistEntry.findUniqueOrThrow({ where: { id: third.id } })).status).toBe('OFFERED');
    });
    const rejoined = (await post(queue(cls), {}, 'second').expect(201)).body;
    expect(rejoined.id).not.toBe(second.id);
    expect((await db.waitlistEntry.findUniqueOrThrow({ where: { id: second.id } })).status).toBe('EXPIRED');
    expect((await db.waitlistEntry.findUniqueOrThrow({ where: { id: rejoined.id } })).position >
      (await db.waitlistEntry.findUniqueOrThrow({ where: { id: third.id } })).position).toBe(true);
    expect(await db.waitlistNotice.count({ where: { entryId: second.id, kind: 'EXPIRED' } })).toBe(1);
  } finally {
    await stop();
    vi.useRealTimers();
  }
});

it('projects member availability without revealing the queue or changing expired offers', async () => {
  const cls = await makeClass(8, '08:00');
  const date = studioDate(new Date(cls.startsAt));
  const path = '/api/classes?from=' + date + '&through=' + date;
  const readClass = async actor => (await api.get(path).set('Cookie', accounts[actor].cookie)
    .expect(200)).body.occurrences.find(row => row.id === cls.id);
  await activateSubscription(db, accounts.first.id, plan.id, new Date());
  await activateSubscription(db, accounts.second.id, plan.id, new Date());
  const confirmed = (await post(booking(cls), {}, 'first').expect(201)).body;
  const queued = (await post(queue(cls), {}, 'second').expect(201)).body;
  expect(await readClass('third')).toMatchObject({ availableSeats: 0, bookingState: 'waitlist' });
  await post('/api/reservations/' + confirmed.id + '/cancel', {}, 'first').expect(200);
  expect(await readClass('third')).toMatchObject({ availableSeats: 1, bookingState: 'waitlist' });
  await tick();
  const held = await readClass('third');
  expect(held).toMatchObject({ availableSeats: 0, bookingState: 'waitlist' });
  expect(JSON.stringify(held)).not.toContain(accounts.second.id);
  expect(await readClass('manager')).not.toHaveProperty('bookingState');
  const saved = await db.waitlistEntry.findUniqueOrThrow({ where: { id: queued.id } });
  try {
    vi.setSystemTime(new Date(+saved.expiresAt + 1));
    expect(await readClass('third')).toMatchObject({ availableSeats: 1, bookingState: 'direct' });
    expect((await db.waitlistEntry.findUniqueOrThrow({ where: { id: queued.id } })).status).toBe('OFFERED');
  } finally {
    vi.useRealTimers();
  }
});

it('lists only eligible own access at the class time with both automatic priorities', async () => {
  const cls = await makeClass(9, '08:00');
  const id = accounts.third.id;
  const packageGrant = await activateSubscription(db, id, plan.id, new Date());
  const unlimitedPlan = await db.subscriptionPlan.findFirstOrThrow({ where: { serviceId: plan.serviceId, type: 'UNLIMITED' } });
  const unlimited = await activateSubscription(db, id, unlimitedPlan.id, new Date());
  const offPeak = await db.subscriptionPlan.findFirstOrThrow({ where: {
    serviceId: plan.serviceId, type: 'OFF_PEAK', sessionLimit: { gt: 1 },
  } });
  const weekday = new Date(studioDate(new Date(cls.startsAt))).getUTCDay() || 7;
  await write(api.put('/api/settings/off-peak'), { planId: offPeak.id,
    windows: [{ weekday, startMinute: 480, endMinute: 529 }] }, 'manager').expect(200);
  const windowed = await activateSubscription(db, id, offPeak.id, new Date());
  const path = '/api/me/classes/' + cls.id + '/booking-options';
  const options = async () => (await api.get(path).set('Cookie', accounts.third.cookie).expect(200)).body;
  await api.get(path).expect(401);
  await api.get(path).set('Cookie', accounts.manager.cookie).expect(403);
  const base = await options();
  expect(base.automaticSubscriptionId).toBe(unlimited.id);
  expect(base.subscriptions).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: packageGrant.id, planId: plan.id, remaining: 4 }),
    expect.objectContaining({ id: unlimited.id, remaining: null }),
  ]));
  expect(base.subscriptions.map(row => row.id)).not.toContain(windowed.id);
  expect(base.singleSessions).toEqual(expect.arrayContaining([expect.objectContaining({ price: '75.00', currency: 'RON' })]));
  await write(api.put('/api/settings/consumption'), { simultaneous: true, policy: 'PACKAGE_FIRST' }, 'manager').expect(200);
  expect((await options()).automaticSubscriptionId).not.toBe(unlimited.id);
  await write(api.put('/api/settings/consumption'), { simultaneous: true, policy: 'UNLIMITED_FIRST' }, 'manager').expect(200);
});
