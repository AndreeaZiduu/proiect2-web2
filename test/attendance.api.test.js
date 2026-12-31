import { randomBytes, randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { createApp } from '../server/app.js';
import { hashToken } from '../server/authorization.js';
import { seedAcademicCatalog } from '../scripts/seed-academic-catalog.js';
import { seedCatalog } from '../scripts/seed-catalog.js';
import { migrateTestDatabase } from './migrate.js';

const schema = 'attendance_' + randomUUID().replaceAll('-', '');
const origin = 'http://localhost:3000';
const accounts = {};
let db, api, csrf, room, pack, unlimited, ten, single;

beforeAll(async () => {
  const connectionString = migrateTestDatabase(schema);
  db = new PrismaClient({ adapter: new PrismaPg({ connectionString,
    options: '-c timezone=UTC -c search_path=' + schema }, { schema }) });
  await db.$transaction(seedCatalog);
  await db.$transaction(seedAcademicCatalog);
  await db.noShowSettings.update({ where: { id: 1 }, data: { attendanceStartsAt: new Date('2026-12-24T00:00:00Z') } });
  [pack, unlimited, ten, single] = await Promise.all([
    { type: 'PACKAGE', sessionLimit: 4 }, { type: 'UNLIMITED' },
    { catalogKey: 'ACADEMIC-GROUP-PACKAGE-10' }, { type: 'PACKAGE', sessionLimit: 1 },
  ].map(where => db.subscriptionPlan.findFirstOrThrow({ where: { ...where, service: { type: 'GROUP' } } })));
  for (const [label, role] of [['first', 'MEMBER'], ['second', 'MEMBER'], ['third', 'MEMBER'],
    ['twist', 'MEMBER'], ['desk', 'RECEPTIONIST'], ['manager', 'MANAGER'],
    ['instructor', 'INSTRUCTOR'], ['replacement', 'INSTRUCTOR']]) {
    const id = randomUUID(), token = randomBytes(32).toString('hex');
    await db.account.create({ data: { id, email: id + '@example.test', passwordHash: 'disabled',
      roles: { create: [{ role }] }, sessions: { create: { activeRole: role, tokenHash: hashToken(token),
        expiresAt: new Date('2031-01-01T00:00:00Z') } } } });
    accounts[label] = { id, cookie: '__Host-p35-session=' + token };
  }
  api = request(createApp({ db, origin, authSecret: randomBytes(32).toString('hex') }));
  csrf = await api.get('/api/csrf').expect(200);
  room = (await write('post', '/api/rooms', { name: 'Sala de prezențe' }, 'manager').expect(201)).body;
}, 30000);

afterEach(() => vi.useRealTimers());

afterAll(async () => {
  if (!db) return;
  try {
    await db.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
  } finally {
    await db.$disconnect();
  }
});

function clock(value) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(value));
}

function read(path, actor) {
  return api.get(path).set('Cookie', accounts[actor].cookie);
}

function write(method, path, body, actor, key = randomUUID()) {
  return api[method](path)
    .set('Cookie', accounts[actor].cookie + '; ' + csrf.headers['set-cookie'][0].split(';')[0])
    .set('Origin', origin).set('X-CSRF-Token', csrf.body.token).set('Idempotency-Key', key).send(body);
}

async function makeClass(date, time = '12:00', capacity = 4) {
  const result = await write('post', '/api/classes', { roomId: room.id, instructorId: accounts.instructor.id,
    serviceId: pack.serviceId, date, time, durationMinutes: 50, capacity }, 'manager').expect(201);
  return result.body.occurrences[0];
}

async function buy(plan, actor) {
  const key = randomUUID();
  const payment = { amount: plan.price.toFixed(2), currency: 'RON' };
  const { body: { subscription } } = await write('post', '/api/members/' + accounts[actor].id + '/subscriptions',
    { planId: plan.id, payment }, 'desk', key).expect(201);
  await write('post', '/api/subscriptions/' + subscription.id + '/collections', payment, 'desk', key).expect(201);
  return subscription;
}

async function reserve(occurrence, actor, body = {}) {
  const { body: booking } = await write('post', '/api/classes/' + occurrence.id + '/reservations', body, actor).expect(201);
  if (booking.paymentPending) {
    const { body: { requests } } = await read('/api/classes/' + occurrence.id + '/payment-requests', 'desk').expect(200);
    const { memberId, requestVersion } = requests.find(row => row.id === booking.id);
    await write('post', '/api/reservations/' + booking.id + '/single-session/collections',
      { memberId, requestVersion }, 'desk').expect(201);
  }
  return booking;
}

async function card(actor) {
  const { body } = await read('/api/me/qr-card', actor).expect(200);
  expect(body.qrDataUrl).toMatch(/^data:image\/png;base64,/);
  expect(+new Date(body.expiresAt) - Date.now()).toBe(60000);
  return body.token;
}

function checkIn(occurrence, token, actor = 'desk', key = randomUUID()) {
  return write('post', '/api/classes/' + occurrence.id + '/check-ins', { token }, actor, key);
}

function atStart(occurrence, offsetMinutes) {
  clock(new Date(+new Date(occurrence.startsAt) + offsetMinutes * 60000));
}

it('checks authorization, signed token lifetime, inclusive class bounds, and one concurrent attendance effect', async () => {
  clock('2028-04-02T07:00:00Z');
  const grant = await buy(pack, 'first');
  const classes = [];
  for (const date of ['2028-04-03', '2028-04-04', '2028-04-05', '2028-04-06']) {
    classes.push(await makeClass(date));
  }
  for (const occurrence of classes) await reserve(occurrence, 'first', { selectedId: grant.id });
  const first = classes[0], last = classes.at(-1);
  await read('/api/me/qr-card', 'desk').expect(403);
  atStart(first, -16);
  await checkIn(first, await card('first')).expect(409);
  atStart(first, -15);
  const token = await card('first');
  await checkIn(first, token + 'x').expect(400);
  await checkIn(first, token, 'instructor').expect(403);
  await checkIn(first, await card('second')).expect(404);
  const key = randomUUID();
  const results = await Promise.all([checkIn(first, token, 'desk', key), checkIn(first, token, 'desk', key)]);
  expect(results.map(response => response.status)).toEqual([200, 200]);
  expect(results[0].body).toEqual(results[1].body);
  expect(results[0].body).toMatchObject({ status: 'PRESENT' });
  await checkIn(first, token, 'manager').expect(409);
  expect(await db.attendanceEvent.count({ where: { reservationId: results[0].body.reservationId } })).toBe(1);
  const next = classes[1];
  atStart(next, 0);
  const expiring = await card('first');
  clock(new Date(Date.now() + 60000));
  await checkIn(next, expiring).expect(400);
  const roster = '/api/classes/' + first.id + '/attendance';
  await read(roster, 'first').expect(403);
  await read(roster, 'replacement').expect(403);
  expect((await read(roster, 'instructor').expect(200)).body.reservations).toMatchObject([
    { reservationId: results[0].body.reservationId, status: 'PRESENT' },
  ]);
  atStart(last, 10);
  await checkIn(last, await card('first')).expect(200);
  atStart(classes[2], 11);
  await checkIn(classes[2], await card('first')).expect(409);
  const credit = await read('/api/me/subscriptions/' + grant.id + '/credits', 'first').expect(200);
  expect(credit.body).toMatchObject({ consumed: 4, remaining: 0 });
});

it('scopes participant name fields to the assigned active instructor and revokes that view on replacement', async () => {
  clock('2028-04-10T07:00:00Z');
  const occurrence = await makeClass('2028-04-11');
  const memberId = randomUUID();
  const token = randomBytes(32).toString('hex');
  await db.account.create({ data: {
    id: memberId, email: memberId + '@example.test', passwordHash: 'disabled', roles: { create: { role: 'MEMBER' } },
    sessions: { create: { activeRole: 'MEMBER', tokenHash: hashToken(token), expiresAt: new Date('2031-01-01') } },
  } });
  accounts.rosterMember = { id: memberId, cookie: '__Host-p35-session=' + token };
  const grant = await buy(pack, 'rosterMember');
  const { id } = await reserve(occurrence, 'rosterMember', { selectedId: grant.id });
  const path = '/api/classes/' + occurrence.id + '/attendance';
  const base = { reservationId: id, memberId, status: null };
  await api.get(path).expect(401);
  await read(path, 'rosterMember').expect(403);
  await read(path, 'replacement').expect(403);
  await write('post', path + '/close', {}, 'replacement').expect(403);
  expect((await read(path, 'instructor').expect(200)).body.reservations).toEqual([
    { ...base, firstName: null, lastName: null },
  ]);

  expect((await read(path, 'manager').expect(200)).body.reservations).toEqual([base]);
  expect((await read(path, 'desk').expect(200)).body.reservations).toEqual([
    { ...base, firstName: null, lastName: null },
  ]);
  await write('patch', '/api/classes/' + occurrence.id, { instructorId: accounts.replacement.id }, 'manager').expect(200);
  await read(path, 'instructor').expect(403);
  expect((await read(path, 'replacement').expect(200)).body.reservations).toEqual([
    { ...base, firstName: null, lastName: null },
  ]);
});

it('checks purchased off-peak windows at scan time for existing reservations', async () => {
  clock('2028-05-01T07:00:00Z');
  const plan = await db.subscriptionPlan.findFirstOrThrow({ where: { catalogKey: 'ACADEMIC-GROUP-OFF_PEAK-4' } });
  await db.offPeakWindow.create({ data: { planId: plan.id, weekday: 2, startMinute: 960, endMinute: 1020 } });
  const grant = await buy(plan, 'second');
  const occurrence = await makeClass('2028-05-02', '16:10');
  const outside = await makeClass('2028-05-02', '18:00');
  await reserve(occurrence, 'second', { selectedId: grant.id });
  atStart(occurrence, -15);
  const refused = await checkIn(occurrence, await card('second')).expect(422);
  expect(refused.body.code).toBe('INELIGIBLE');
  atStart(occurrence, -10);
  await checkIn(occurrence, await card('second')).expect(200);
  clock('2028-05-02T14:55:00Z');
  await checkIn(occurrence, await card('second')).expect(409);
  await checkIn(outside, await card('second')).expect(404);
});

it('closes attendance once, restricts new bookings and keeps prior offers after no-shows', async () => {
  clock('2028-06-01T07:00:00Z');
  const grant = await buy(unlimited, 'third');
  const defaults = (await read('/api/settings/no-show', 'manager').expect(200)).body;
  expect(defaults).toEqual({ enabled: true, threshold: 3, windowDays: 30, restrictionDays: 7 });
  await read('/api/settings/no-show', 'instructor').expect(403);
  await write('put', '/api/settings/no-show', { ...defaults, threshold: 0 }, 'manager').expect(400);
  const future = await makeClass('2028-06-12', '12:00', 1);
  const occupying = await reserve(future, 'first', { singleSessionPlanId: single.id });
  const existing = (await write('post', '/api/classes/' + future.id + '/waitlist', {}, 'third').expect(201)).body;
  const absent = [];
  for (const date of ['2028-06-03', '2028-06-04', '2028-06-05']) {
    const occurrence = await makeClass(date);
    absent.push({ occurrence, reservation: await reserve(occurrence, 'third') });
  }
  const last = absent.at(-1);
  await write('patch', '/api/classes/' + last.occurrence.id, { instructorId: accounts.replacement.id }, 'manager').expect(200);
  const { runWaitlistJob } = await import('../server/waitlist.js');
  for (const { occurrence } of absent) {
    const path = '/api/classes/' + occurrence.id + '/attendance/close';
    const actor = occurrence.id === last.occurrence.id ? 'replacement' : 'instructor';
    if (actor === 'replacement') {
      atStart(occurrence, 45);
      await write('post', '/api/reservations/' + occupying.id + '/cancel', {}, 'first').expect(200);
      expect(await runWaitlistJob(db)).toBe(1);
    }
    atStart(occurrence, 49);
    await write('post', path, {}, actor).expect(409);
    atStart(occurrence, 50);
    if (actor === 'replacement') await write('post', path, {}, 'instructor').expect(403);
    const key = randomUUID();
    const [closed, replay] = await Promise.all([write('post', path, {}, actor, key), write('post', path, {}, actor, key)]);
    expect(closed.status).toBe(200);
    expect(replay.body).toEqual(closed.body);
    expect(closed.body).toMatchObject({ noShows: 1, present: 0 });
  }
  const next = await makeClass('2028-06-10');
  const blocked = await write('post', '/api/classes/' + next.id + '/reservations', {}, 'third').expect(409);
  expect(blocked.body.code).toBe('ADVANCE_BOOKING_RESTRICTED');
  expect((await write('post', '/api/classes/' + next.id + '/waitlist', {}, 'third').expect(409)).body.code)
    .toBe('ADVANCE_BOOKING_RESTRICTED');
  const accepted = await write('post', '/api/waitlist/' + existing.id + '/confirm', {}, 'third').expect(201);
  expect(accepted.body.subscriptionId).toBe(grant.id);
  const correction = '/api/reservations/' + last.reservation.id + '/attendance';
  await write('post', correction, { status: 'PRESENT', reason: 'Confirmare în registrul clasei' }, 'desk').expect(403);
  await write('post', correction, { status: 'PRESENT' }, 'manager').expect(400);
  const key = randomUUID();
  const fixed = await write('post', correction, { status: 'PRESENT', reason: 'Confirmare în registrul clasei' }, 'manager', key).expect(200);
  const replay = await write('post', correction, { status: 'PRESENT', reason: 'Confirmare în registrul clasei' }, 'manager', key).expect(200);
  expect(fixed.body).toEqual(replay.body);
  expect(fixed.body.status).toBe('PRESENT');
  await write('post', correction, { status: 'NO_SHOW', reason: 'Cerere incompatibilă' }, 'manager', key).expect(409);
  expect((await db.attendanceEvent.findMany({ where: { reservationId: last.reservation.id },
    orderBy: { sequence: 'asc' }, select: { status: true, source: true },
  }))).toEqual([{ status: 'NO_SHOW', source: 'CLOSE' }, { status: 'PRESENT', source: 'CORRECTION' }]);
  await reserve(next, 'third');
});

it('serializes competing studio cancellation and early check-in', async () => {
  clock('2028-07-01T07:00:00Z');
  const occurrence = await makeClass('2028-07-02');
  const booking = await reserve(occurrence, 'first', { singleSessionPlanId: single.id });
  atStart(occurrence, -10);
  const token = await card('first');
  const [scan, cancel] = await Promise.all([checkIn(occurrence, token),
    write('post', '/api/classes/' + occurrence.id + '/cancel', {}, 'manager')]);
  const stored = await db.reservation.findUniqueOrThrow({ where: { id: booking.id } });
  expect(cancel.status).toBe(200);
  expect(stored.cancelledAt).toBeInstanceOf(Date);
  expect([200, 409]).toContain(scan.status);
  await checkIn(occurrence, await card('first')).expect(409);
  expect(await db.attendanceEvent.count({ where: { reservationId: booking.id } })).toBe(scan.status === 200 ? 1 : 0);
});

it('persists schedule notices only for the confirmed members affected by an edit', async () => {
  clock('2028-08-01T07:00:00Z');
  const occurrence = await makeClass('2028-08-02');
  const reservation = await reserve(occurrence, 'first', { singleSessionPlanId: single.id });
  const changed = await write('patch', '/api/classes/' + occurrence.id,
    { time: '13:00', instructorId: accounts.replacement.id }, 'manager').expect(200);
  const notices = await read('/api/me/reservation-notices', 'first').expect(200);
  expect(notices.body.notices).toEqual([expect.objectContaining({ reservationId: reservation.id,
    startsAt: changed.body.startsAt, instructorId: accounts.replacement.id })]);
  expect((await read('/api/me/reservation-notices', 'second').expect(200)).body.notices).toEqual([]);
});

it('preserves unknown historical attendance when a former reservation had no way to check in', async () => {
  const { attendanceStartsAt } = await db.noShowSettings.findUniqueOrThrow({ where: { id: 1 } });
  const historical = new Date(+attendanceStartsAt - 3 * 86400000).toISOString().slice(0, 10);
  clock(new Date(+attendanceStartsAt - 5 * 86400000));
  const occurrence = await makeClass(historical);
  const reservation = await reserve(occurrence, 'first', { singleSessionPlanId: single.id });
  clock(new Date(+attendanceStartsAt + 86400000));
  await write('post', '/api/classes/' + occurrence.id + '/attendance/close', {}, 'manager').expect(409);
  expect(await db.attendanceEvent.count({ where: { reservationId: reservation.id } })).toBe(0);
});

it('runs P35-TW13 through HTTP reservations and uses actual Unlimited attendance once on the current day', async () => {
  clock('2027-03-19T09:00:00Z');
  const monthly = await buy(pack, 'twist');
  const separate = await buy(ten, 'twist');
  const { body: frozen } = await write('post', '/api/subscriptions/' + monthly.id + '/freezes',
    { startDate: '2027-03-23', endExclusive: '2027-04-02' }, 'twist').expect(201);
  expect(frozen).toMatchObject({ effectiveExpiry: '2027-04-29', freeze: { days: 10 } });
  const during = await makeClass('2027-03-25');
  const after = await makeClass('2027-04-03');
  const preferred = await makeClass('2027-04-09');
  const packageFirst = await makeClass('2027-04-10', '13:00');
  const chosen = await makeClass('2027-04-10', '14:00');
  expect((await reserve(during, 'twist')).subscriptionId).toBe(separate.id);
  expect((await reserve(after, 'twist', { selectedId: monthly.id })).subscriptionId).toBe(monthly.id);
  atStart(after, 0);
  await checkIn(after, await card('twist')).expect(200);
  clock('2027-04-08T09:00:00Z');
  const path = '/api/subscriptions/' + monthly.id + '/conversions';
  const targetPlanId = unlimited.id;
  const { body: quote } = await write('post', path + '/preview', { targetPlanId }, 'desk').expect(200);
  expect(quote).toMatchObject({ eligible: true, consumedUnits: 1, difference: '697.50',
    sourceExpiry: '2027-04-29', targetExpiry: '2027-05-08' });
  const { body: { destination } } = await write('post', path, { targetPlanId, previewVersion: quote.previewVersion,
    acceptedDifference: quote.difference, paymentReceived: true }, 'desk').expect(201);
  expect((await reserve(preferred, 'twist')).subscriptionId).toBe(destination.id);
  await write('put', '/api/settings/consumption', { simultaneous: true, policy: 'PACKAGE_FIRST' }, 'manager').expect(200);
  expect((await reserve(packageFirst, 'twist')).subscriptionId).toBe(separate.id);
  expect((await reserve(chosen, 'twist', { selectedId: destination.id })).subscriptionId).toBe(destination.id);
  atStart(chosen, 0);
  const reconvert = '/api/subscriptions/' + destination.id + '/conversions/preview';
  const unresolved = await write('post', reconvert, { targetPlanId: ten.id }, 'desk');
  expect(unresolved.body).toMatchObject({ eligible: false, reasons: ['AMBIGUOUS_ACCESS'] });
  await checkIn(chosen, await card('twist')).expect(200);
  const applied = await write('post', reconvert, { targetPlanId: ten.id }, 'desk').expect(200);
  expect(applied.body).toMatchObject({ eligible: true, consumedUnits: 3 });
  const { body: credits } = await read('/api/me/subscriptions/' + separate.id + '/credits', 'twist').expect(200);
  expect(credits).toMatchObject({ remaining: 8, effectiveExpiry: '2027-05-07' });
  expect(destination.originalExpiryDate).toBe('2027-05-08');
});
