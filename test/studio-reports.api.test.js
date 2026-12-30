import { randomBytes, randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { createApp } from '../server/app.js';
import { hashToken } from '../server/authorization.js';
import { activateSubscription } from '../server/subscriptions.js';
import { seedAcademicCatalog } from '../scripts/seed-academic-catalog.js';
import { seedCatalog } from '../scripts/seed-catalog.js';
import { migrateTestDatabase } from './migrate.js';

const schema = 'studio_reports_' + randomUUID().replaceAll('-', '');
const origin = 'http://localhost:3000';
const accounts = {};
let db, api, csrf, room, plan;

beforeAll(async () => {
  const connectionString = migrateTestDatabase(schema);
  db = new PrismaClient({ adapter: new PrismaPg({ connectionString,
    options: '-c timezone=UTC -c search_path=' + schema }, { schema }) });
  await db.$transaction(seedCatalog);
  await db.$transaction(seedAcademicCatalog);
  await db.noShowSettings.update({ where: { id: 1 }, data: { attendanceStartsAt: new Date('2027-01-01') } });
  plan = await db.subscriptionPlan.findUniqueOrThrow({ where: { catalogKey: 'ACADEMIC-GROUP-UNLIMITED-MONTH' } });
  for (const [label, role] of [['first', 'MEMBER'], ['second', 'MEMBER'], ['expiring', 'MEMBER'],
    ['desk', 'RECEPTIONIST'], ['manager', 'MANAGER'], ['group', 'INSTRUCTOR'], ['hourly', 'INSTRUCTOR']]) {
    const id = randomUUID(), token = randomBytes(32).toString('hex');
    await db.account.create({ data: { id, email: id + '@example.test', passwordHash: 'disabled',
      roles: { create: [{ role }] }, sessions: { create: { activeRole: role, tokenHash: hashToken(token),
        expiresAt: new Date('2099-01-01') } } } });
    accounts[label] = { id, cookie: '__Host-p35-session=' + token };
  }
  api = request(createApp({ db, origin, authSecret: randomBytes(32).toString('hex') }));
  csrf = await api.get('/api/csrf').expect(200);
  room = (await write('post', '/api/rooms', { name: 'Sala de teste pentru rapoarte' }, 'manager').expect(201)).body;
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

async function makeClass(date, time = '12:00', instructor = 'group') {
  return (await write('post', '/api/classes', { roomId: room.id, instructorId: accounts[instructor].id,
    serviceId: plan.serviceId, date, time, durationMinutes: 50, capacity: 4 }, 'manager').expect(201)).body.occurrences[0];
}

async function reserve(occurrence, actor) {
  await write('post', '/api/classes/' + occurrence.id + '/reservations', {}, actor).expect(201);
}

async function hold(occurrence, participants, instructor = 'group') {
  clock(occurrence.startsAt);
  for (const actor of participants) {
    const { body: { token } } = await read('/api/me/qr-card', actor).expect(200);
    await write('post', '/api/classes/' + occurrence.id + '/check-ins', { token }, 'desk').expect(200);
  }
  clock(occurrence.endsAt);
  await write('post', '/api/classes/' + occurrence.id + '/attendance/close', {}, instructor).expect(200);
}

const payPath = '/api/settings/instructor-pay/';
const rate = { effectiveFrom: '2028-01-01', rate: '12.35', lateCancellationCompensation: '18.50', demonstration: true };

it('calculates both pay modes from held classes and exact cancellation thresholds, with versioned rates and scopes', async () => {
  clock('2028-01-01T10:00:00Z');
  const key = randomUUID();
  const configure = () => write('put', payPath + accounts.group.id, rate, 'manager', key);
  const a = await configure().expect(200);
  const b = await configure().expect(200);
  expect(a.body).toEqual(b.body);
  expect(a.body.mode).toBe('PARTICIPANT');
  await write('put', payPath + accounts.group.id, { ...rate, rate: '13.00' }, 'manager', key).expect(409);
  await write('put', payPath + accounts.hourly.id, { ...rate, mode: 'HOURLY', rate: '45.01' }, 'manager').expect(200);
  await write('put', payPath + accounts.group.id, rate, 'group').expect(403);

  await activateSubscription(db, accounts.first.id, plan.id, new Date());
  await activateSubscription(db, accounts.second.id, plan.id, new Date());
  const jan = await makeClass('2028-01-20');
  await reserve(jan, 'first');
  await reserve(jan, 'second');
  await hold(jan, ['first', 'second']);

  clock('2028-02-01T09:00:00Z');
  await activateSubscription(db, accounts.first.id, plan.id, new Date());
  await activateSubscription(db, accounts.second.id, plan.id, new Date());
  const group = await makeClass('2028-02-05');
  const zero = await makeClass('2028-02-06');
  const hourly = await makeClass('2028-02-07');
  await write('patch', '/api/classes/' + hourly.id, { instructorId: accounts.hourly.id }, 'manager').expect(200);
  const late = await makeClass('2028-02-09', '12:00', 'hourly');
  const exact = await makeClass('2028-02-09', '13:00');
  await reserve(group, 'first');
  await reserve(group, 'second');
  clock('2028-02-08T10:01:00Z');
  await write('post', '/api/classes/' + late.id + '/cancel', {}, 'manager').expect(200);
  clock('2028-02-08T11:00:00Z');
  await write('post', '/api/classes/' + exact.id + '/cancel', {}, 'manager').expect(200);

  await hold(group, ['first']);
  await hold(zero, []);
  await hold(hourly, [], 'hourly');
  clock('2028-02-28T11:00:00Z');
  const path = '/api/reports/instructor-pay?month=2028-02';
  const original = (await read(path, 'manager').expect(200)).body;
  expect(original.instructors).toEqual(expect.arrayContaining([
    expect.objectContaining({ instructorId: accounts.group.id, total: '12.35', classes: expect.arrayContaining([
      expect.objectContaining({ occurrenceId: group.id, participants: 1, amount: '12.35' }),
      expect.objectContaining({ occurrenceId: zero.id, amount: '0.00' }),
      expect.objectContaining({ occurrenceId: exact.id, amount: '0.00' }),
    ]) }),
    expect.objectContaining({ instructorId: accounts.hourly.id, total: '56.01', classes: expect.arrayContaining([
      expect.objectContaining({ occurrenceId: hourly.id, amount: '37.51' }),
      expect.objectContaining({ occurrenceId: late.id, amount: '18.50' }),
    ]) }),
  ]));
  expect((await read(path, 'hourly').expect(200)).body.instructors.map(row => row.instructorId)).toEqual([accounts.hourly.id]);
  await read(path + '&instructorId=' + accounts.hourly.id, 'group').expect(403);
  await read(path, 'desk').expect(403);
  clock('2028-03-01T09:00:00Z');
  await write('put', payPath + accounts.group.id, { ...rate, effectiveFrom: '2028-03-01', rate: '50.00' }, 'manager').expect(200);
  expect((await read(path + '&asOf=' + encodeURIComponent(original.asOf), 'manager').expect(200)).body).toEqual(original);
});

it('reports weighted reserved and actual occupancy and distinct-member retention in studio months', async () => {
  clock('2028-03-01T09:00:00Z');
  const occupancy = '/api/reports/occupancy?month=2028-02';
  const { body } = await read(occupancy, 'manager').expect(200);
  expect(body.classes).toEqual(expect.arrayContaining([expect.objectContaining({
    reserved: 2, present: 1, capacity: 4, localHour: '12:00',
  })]));
  expect(body.hours).toEqual(expect.arrayContaining([expect.objectContaining({
    localHour: '12:00', reserved: 2, present: 1, reservedCapacity: 12, actualCapacity: 12,
  })]));
  await read(occupancy, 'group').expect(403);
  const retention = '/api/reports/retention?month=';
  expect((await read(retention + '2028-02', 'manager').expect(200)).body).toMatchObject({
    previousMembers: 2, retainedMembers: 1, retention: '0.5000',
  });
  expect((await read(retention + '2028-01', 'manager').expect(200)).body).toMatchObject({
    previousMembers: 0, retainedMembers: 0, retention: null,
  });
  await read(retention + '2028-13', 'manager').expect(400);
});

it('generates reminders at 09:00 local with concurrent deduplication and supersedes changed effective expiry', async () => {
  clock('2028-04-04T07:00:00Z');
  const subscription = await activateSubscription(db, accounts.expiring.id, plan.id, new Date());
  const report = '/api/reports/expiring-subscriptions';
  await read(report, 'group').expect(403);
  expect((await read(report + '?days=0', 'manager')).status).toBe(400);
  const result = await read(report, 'manager').expect(200);
  expect(result.body).toMatchObject({ days: 30, subscriptions: expect.arrayContaining([
    expect.objectContaining({ subscriptionId: subscription.id, effectiveExpiry: '2028-05-04' }),
  ]) });
  const { runExpiryReminderJob } = await import('../server/expiry-reminders.js');
  clock('2028-04-27T05:59:59Z');
  await runExpiryReminderJob(db);
  const path = '/api/me/expiry-reminders';
  expect((await read(path, 'expiring').expect(200)).body.reminders).toEqual([]);
  clock('2028-04-27T06:00:00Z');
  await Promise.all([runExpiryReminderJob(db), runExpiryReminderJob(db)]);
  expect((await read(path, 'expiring').expect(200)).body.reminders).toEqual([
    expect.objectContaining({ subscriptionId: subscription.id, effectiveExpiry: '2028-05-04', leadDays: 7 }),
  ]);
  await write('post', '/api/subscriptions/' + subscription.id + '/freezes',
    { startDate: '2028-04-28', endExclusive: '2028-05-02' }, 'expiring').expect(201);
  expect((await read(path, 'expiring').expect(200)).body.reminders).toEqual([]);
  for (const date of ['2028-05-01', '2028-05-05', '2028-05-07']) {
    clock(date + 'T06:00:00Z');
    await runExpiryReminderJob(db);
  }
  expect((await read(path, 'expiring').expect(200)).body.reminders).toEqual(
    [1, 3, 7].map(leadDays => expect.objectContaining({ subscriptionId: subscription.id,
      effectiveExpiry: '2028-05-08', leadDays })));
  expect((await read(path, 'second').expect(200)).body.reminders).toEqual([]);
});

it('reports full-time employment distinctly without calculating a salary', async () => {
  clock('2028-07-01T09:00:00Z');
  const configuration = { effectiveFrom: '2028-07-01', employment: 'FULL_TIME' };
  const path = payPath + accounts.group.id;
  expect((await write('put', path, configuration, 'manager').expect(200)).body).toMatchObject({
    employment: 'FULL_TIME', rate: null, lateCancellationCompensation: null,
  });
  const occurrence = await makeClass('2028-07-05');
  await hold(occurrence, []);
  const report = await read('/api/reports/instructor-pay?month=2028-07', 'group').expect(200);
  expect(report.body.instructors).toEqual([expect.objectContaining({ total: null, classes: [
    expect.objectContaining({ occurrenceId: occurrence.id, kind: 'FULL_TIME', amount: null }),
  ] })]);
});

it('separates zero confirmed attendance from unclosed attendance in occupancy reports', async () => {
  clock('2028-08-01T07:00:00Z');
  const closed = await makeClass('2028-08-04');
  const unclosed = await makeClass('2028-08-05');
  const cancelled = await makeClass('2028-08-06');
  await write('post', '/api/classes/' + cancelled.id + '/cancel', {}, 'manager').expect(200);
  await hold(closed, []);
  clock('2028-08-07T07:00:00Z');

  const { body } = await read('/api/reports/occupancy?month=2028-08', 'manager').expect(200);
  expect(body.classes).toEqual([
    expect.objectContaining({ occurrenceId: closed.id, capacity: 4, reserved: 0, present: 0, actualOccupancy: '0.0000' }),
    expect.objectContaining({ occurrenceId: unclosed.id, capacity: 4, reserved: 0, present: null, actualOccupancy: null }),
  ]);
  expect(body.hours).toEqual([expect.objectContaining({
    localHour: '12:00', reservedCapacity: 8, actualCapacity: 4, present: 0, actualOccupancy: '0.0000',
  })]);
});
