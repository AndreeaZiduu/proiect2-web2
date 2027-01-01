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

const schema = 'p35_completed_payment_' + randomUUID().replaceAll('-', '');
const origin = 'http://localhost:3000';
const accounts = {};
let db, api, csrf, four, eight, unlimited;

beforeAll(async () => {
  const connectionString = migrateTestDatabase(schema);
  db = new PrismaClient({ adapter: new PrismaPg({ connectionString,
    options: '-c timezone=UTC -c search_path=' + schema }, { schema }) });
  await db.$transaction(seedCatalog);
  await db.$transaction(seedAcademicCatalog);
  const plans = await db.subscriptionPlan.findMany({ where: { service: { type: 'GROUP' } } });
  four = plans.find(row => row.type === 'PACKAGE' && row.sessionLimit === 4);
  eight = plans.find(row => row.type === 'PACKAGE' && row.sessionLimit === 8);
  unlimited = plans.find(row => row.type === 'UNLIMITED');
  for (const [label, role] of [['first', 'MEMBER'], ['second', 'MEMBER'], ['desk', 'RECEPTIONIST'],
    ['manager', 'MANAGER'], ['instructor', 'INSTRUCTOR']]) {
    const id = randomUUID(), token = randomBytes(32).toString('hex');
    await db.account.create({ data: { id, email: id + '@example.test', passwordHash: 'disabled',
      roles: { create: [{ role }] }, sessions: { create: { activeRole: role, tokenHash: hashToken(token),
        expiresAt: new Date('2099-01-01') } } } });
    accounts[label] = { id, cookie: '__Host-p35-session=' + token };
  }
  api = request(createApp({ db, origin, authSecret: randomBytes(32).toString('hex') }));
  csrf = await api.get('/api/csrf').expect(200);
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

function post(path, body, actor = 'manager', key = randomUUID()) {
  return api.post(path)
    .set('Cookie', accounts[actor].cookie + '; ' + csrf.headers['set-cookie'][0].split(';')[0])
    .set('Origin', origin).set('X-CSRF-Token', csrf.body.token).set('Idempotency-Key', key).send(body);
}

async function legacyPaid(plan, actor) {
  const sub = await activateSubscription(db, accounts[actor].id, plan.id, new Date());
  const entry = await db.financialEntry.create({ data: { subscriptionId: sub.id, operatorId: accounts.desk.id,
    operationKey: randomUUID(), kind: 'COLLECTION', amount: plan.price, currency: 'RON', occurredAt: new Date(), recordedAt: new Date() } });
  return { sub, entry };
}

function settlement(id, amount, key = randomUUID(), actor = 'manager') {
  return post('/api/regularizations/' + id + '/settlements', { amount, currency: 'RON' }, actor, key);
}

function document(id, actor) {
  return read('/api/financial-entries/' + id + '/document.pdf', actor).buffer(true).parse((response, done) => {
    const chunks = [];
    response.on('data', chunk => chunks.push(chunk));
    response.on('end', () => done(null, Buffer.concat(chunks)));
    response.on('error', done);
  });
}

it('returns a stable academic PDF for a confirmed collection only to the holder and commercial staff', async () => {
  clock('2028-04-04T09:00:00Z');
  const { entry } = await legacyPaid(four, 'first');
  const expected = 'receipt-' + entry.id + '.pdf';
  for (const actor of ['first', 'desk', 'manager']) {
    const result = await document(entry.id, actor).expect('Content-Type', /application\/pdf/).expect(200);
    expect(result.headers['content-disposition']).toContain(expected);
    expect(result.body.subarray(0, 5).toString()).toBe('%PDF-');
    expect(result.body.length).toBeGreaterThan(1000);
  }
  await document(entry.id, 'second').expect(404);
  await document(entry.id, 'instructor').expect(403);
  await document(randomUUID(), 'manager').expect(404);
});

it('settles a conversion refund in parts without consuming the contractual obligation twice', async () => {
  clock('2028-04-04T09:00:00Z');
  const { sub } = await legacyPaid(eight, 'first');
  clock('2028-04-05T09:00:00Z');
  const conversion = '/api/subscriptions/' + sub.id + '/conversions';
  const { body: quote } = await post(conversion + '/preview', { targetPlanId: four.id }).expect(200);
  const { body: result } = await post(conversion, { targetPlanId: four.id, previewVersion: quote.previewVersion,
    acceptedDifference: quote.difference }).expect(201);
  expect(quote.difference).toBe('-230.00');
  const id = result.financial.obligationId;
  await settlement(id, '30.00', randomUUID(), 'desk').expect(403);
  const key = randomUUID();
  const first = await settlement(id, '30.00', key).expect(201);
  expect(first.body).toMatchObject({ amount: '30.00', remaining: '200.00', kind: 'REFUND' });
  expect((await settlement(id, '30.00', key).expect(201)).body).toEqual(first.body);
  await settlement(id, '31.00', key).expect(409);
  const ledger = '/api/members/' + accounts.first.id + '/financial-history';
  expect((await read(ledger, 'manager').expect(200)).body.chains).toContainEqual(expect.objectContaining({
    rootSubscriptionId: sub.id, netFinancialBalance: '270.00', totalRefunded: '30.00', outstandingRefunds: '200.00',
  }));
  expect((await read('/api/refunds', 'manager').expect(200)).body.refunds).toContainEqual(
    expect.objectContaining({ id, amount: '230.00', settledAmount: '30.00', remaining: '200.00', status: 'PENDING' }));
  const bids = await Promise.all([settlement(id, '200.00'), settlement(id, '200.00')]);
  expect(bids.map(response => response.status).sort()).toEqual([201, 409]);
  expect((await read(ledger, 'manager').expect(200)).body.chains).toContainEqual(expect.objectContaining({
    rootSubscriptionId: sub.id, netFinancialBalance: '270.00', totalRefunded: '230.00', outstandingRefunds: '0.00',
  }));
  await document(first.body.id, 'first').expect(404);
  const { body: listed } = await read('/api/me/financial-documents', 'first').expect(200);
  expect(listed.documents.map(row => row.id)).not.toContain(first.body.id);
});

it('displays a member regularization without an invented due date and unblocks conversion after the full amount arrives', async () => {
  clock('2028-05-01T09:00:00Z');
  const { sub, entry } = await legacyPaid(four, 'second');
  clock('2028-05-02T09:00:00Z');
  const state = settlement => ({ settlement, units: 4, referencePrice: '270.00' });
  const adjustment = await db.financialAdjustment.create({ data: { subscriptionId: sub.id,
    originalEntryId: entry.id, operatorId: accounts.manager.id, operationKey: randomUUID(), reason: 'Regularizare de test',
    amount: '50.00', currency: 'RON', recordedAt: new Date(), snapshot: { action: 'RETROACTIVE',
      originalEntryId: entry.id, before: state('0.00'), corrected: state('50.00'), calculation: { difference: '50.00' },
      approval: { role: 'MANAGER', operatorId: accounts.manager.id, approvedAt: new Date().toISOString() } } } });
  clock('2028-05-14T09:00:00Z');
  const path = '/api/members/' + accounts.second.id + '/receivables';
  expect((await read(path, 'desk').expect(200)).body.memberDebts).toContainEqual(expect.objectContaining({
    id: adjustment.id, remaining: '50.00', dueDate: null, status: 'PENDING',
  }));
  const paid = await settlement(adjustment.id, '20.00').expect(201);
  expect(paid.body).toMatchObject({ remaining: '30.00', kind: 'COLLECTION' });
  await document(paid.body.id, 'second').expect(200);
  const preview = '/api/subscriptions/' + sub.id + '/conversions/preview';
  expect((await post(preview, { targetPlanId: unlimited.id }).expect(422)).body.code).toBe('UNPAID_POSITIVE_ADJUSTMENT');
  await settlement(adjustment.id, '30.00').expect(201);
  clock('2028-05-14T09:01:00Z');
  expect((await post(preview, { targetPlanId: unlimited.id }).expect(200)).body.eligible).toBe(true);
});

it('activates a new subscription atomically with the full verified receipt only', async () => {
  clock('2028-07-01T09:00:00Z');
  const path = '/api/members/' + accounts.first.id + '/subscriptions';
  const before = await db.subscription.count({ where: { accountId: accounts.first.id } });
  await post(path, { planId: four.id }, 'desk').expect(422);
  await post(path, { planId: four.id, payment: { amount: '0.01', currency: 'RON' } }, 'desk').expect(422);
  expect(await db.subscription.count({ where: { accountId: accounts.first.id } })).toBe(before);
  const payment = { amount: '270.00', currency: 'RON', evidence: randomUUID() };
  const key = randomUUID();
  const buy = () => post(path, { planId: four.id, payment }, 'desk', key).expect(201);
  const [a, b] = await Promise.all([buy(), buy()]);
  expect(a.body).toEqual(b.body);
  expect(a.body.subscription.state).toBe('ACTIVE');
  expect(a.body.payment).toMatchObject({ amount: '270.00', currency: 'RON' });
  expect(await db.financialEntry.count({ where: { subscriptionId: a.body.subscription.id } })).toBe(1);
});

it('keeps a single-session request out of confirmed occupancy and confirms it only with the full collection', async () => {
  clock('2028-08-01T09:00:00Z');
  const instructor = accounts.instructor.id;
  const { body: room } = await post('/api/rooms', { name: 'Sala de teste pentru plată' }).expect(201);
  const { body: { occurrences: [occurrence] } } = await post('/api/classes', { roomId: room.id, instructorId: instructor,
    serviceId: four.serviceId, date: '2028-08-03', time: '12:00', durationMinutes: 50, capacity: 1 }).expect(201);
  const single = await db.subscriptionPlan.findFirstOrThrow({ where: { serviceId: four.serviceId, sessionLimit: 1, type: 'PACKAGE' } });
  const path = '/api/classes/' + occurrence.id + '/reservations';
  const { body: booking } = await post(path, { singleSessionPlanId: single.id }, 'first').expect(201);
  expect(booking.paymentPending).toBe(true);
  expect((await read(path, 'desk').expect(200)).body.reservations).toEqual([]);
  const pending = '/api/classes/' + occurrence.id + '/payment-requests';
  await read(pending, 'first').expect(403);
  expect((await read(pending, 'desk').expect(200)).body.requests).toMatchObject([
    { id: booking.id, memberId: accounts.first.id, paymentPending: true },
  ]);
  const pay = '/api/reservations/' + booking.id + '/single-session/collections';
  const eligible = (await read(pending, 'desk').expect(200)).body.requests.find(row => row.id === booking.id);
  const selection = { memberId: eligible.memberId, requestVersion: eligible.requestVersion };
  await post(pay, { ...selection, amount: '0.01' }, 'desk').expect(422);
  await post(pay, {}, 'first').expect(403);
  const key = randomUUID();
  const takePayment = () => post(pay, { ...selection, amount: single.price.toFixed(2) }, 'desk', key).expect(201);
  const [a, b] = await Promise.all([takePayment(), takePayment()]);
  expect(a.body).toEqual(b.body);
  expect((await read(path, 'desk').expect(200)).body.reservations)
    .toMatchObject([{ id: booking.id, memberId: accounts.first.id }]);
  expect(await db.financialEntry.count({ where: { singleSession: { reservationId: booking.id } } })).toBe(1);
  expect((await read(pending, 'desk').expect(200)).body.requests).toEqual([]);
});

it('discovers paginated own receipts, including a one-off only after its full collection', async () => {
  clock('2028-09-10T09:00:00Z');
  const path = '/api/me/financial-documents';
  const { entry } = await legacyPaid(four, 'first');
  const { entry: another } = await legacyPaid(four, 'second');
  const room = (await post('/api/rooms', { name: 'Sala de teste pentru documente' }).expect(201)).body;
  const { body: { occurrences: [cls] } } = await post('/api/classes', { roomId: room.id, instructorId: accounts.instructor.id,
    serviceId: four.serviceId, date: '2028-09-12', time: '12:00', durationMinutes: 50, capacity: 1 }).expect(201);
  const plan = await db.subscriptionPlan.findFirstOrThrow({ where: { serviceId: four.serviceId, type: 'PACKAGE', sessionLimit: 1 } });
  const initial = (await read(path, 'first').expect(200)).body;
  const { body: booking } = await post('/api/classes/' + cls.id + '/reservations', { singleSessionPlanId: plan.id }, 'first').expect(201);
  await api.get(path).expect(401);
  await read(path, 'manager').expect(403);
  await read(path + '?memberId=' + accounts.second.id, 'first').expect(400);
  const before = (await read(path, 'first').expect(200)).body;
  expect(before.documents.map(row => row.id)).toContain(entry.id);
  expect(JSON.stringify(before)).not.toContain(another.id);
  expect(before).toEqual(initial);
  clock('2028-09-11T09:00:00Z');
  const { body: { requests } } = await read('/api/classes/' + cls.id + '/payment-requests', 'desk').expect(200);
  const { memberId, requestVersion } = requests.find(row => row.id === booking.id);
  await post('/api/reservations/' + booking.id + '/single-session/collections',
    { memberId, requestVersion, amount: plan.price.toFixed(2) }, 'desk').expect(201);
  const result = (await read(path + '?limit=1', 'first').expect(200)).body;
  expect(result).toMatchObject({ documents: [{ id: expect.any(String), operation: 'Ședință punctuală',
    amount: plan.price.toFixed(2), currency: 'RON' }], hasMore: true });
  const id = result.documents[0].id;
  expect((await read(path + '?limit=1&page=2', 'first').expect(200)).body.documents[0].id).toBe(entry.id);
  await document(id, 'first').expect(200);
  await document(id, 'second').expect(404);
});

it('requires the current manager payment version and binds it to the request holder and persisted amount', async () => {
  clock('2028-10-01T09:00:00Z');
  const { cls, book, pending } = await managerPaymentFixture('2028-10-03');
  const original = (await read(pending, 'manager').expect(200)).body.requests;
  const versions = Object.fromEntries(original.map(row => [row.id, row.requestVersion]));
  expect(versions[book.id]).toMatch(/^[\w-]{43}$/);
  expect((await read(pending, 'desk').expect(200)).body.requests).toEqual(original);
  const path = '/api/reservations/' + book.id + '/single-session/collections';
  await post(path, {}).expect(400);
  const payload = { memberId: book.memberId, requestVersion: versions[book.id] };
  await post(path, { ...payload, memberId: accounts.second.id }).expect(409);
  await post(path, { ...payload, amount: '0.01' }).expect(422);

  const changedTime = '2028-10-03T10:15:00Z';
  await db.classOccurrence.update({ where: { id: cls.id }, data: {
    startsAt: new Date(changedTime), endsAt: new Date('2028-10-03T11:05:00Z'),
  } });
  const changed = (await read(pending, 'manager').expect(200)).body.requests.find(row => row.id === book.id);
  expect(changed.requestVersion).not.toBe(payload.requestVersion);
  expect((await post(path, payload).expect(409)).body.code).toBe('PAYMENT_REQUEST_STALE');
  await db.singleSessionPurchase.update({ where: { reservationId: book.id }, data: { price: '80.00' } });
  expect((await post(path, { ...payload, requestVersion: changed.requestVersion }).expect(409)).body.code)
    .toBe('PAYMENT_REQUEST_STALE');
  const current = (await read(pending, 'manager').expect(200)).body.requests.find(row => row.id === book.id);
  clock('2028-10-03T10:15:00Z');
  expect((await post(path, { ...payload, requestVersion: current.requestVersion }).expect(409)).body.code)
    .toBe('PAYMENT_REQUEST_STALE');
  expect(await db.financialEntry.count({ where: { singleSession: { reservationId: book.id } } })).toBe(0);
});

it('collects a manager request once, rejects a competing operation and replays the original receipt', async () => {
  clock('2028-10-01T09:00:00Z');
  const { book, other, pending } = await managerPaymentFixture('2028-10-04');
  const before = (await read(pending, 'manager').expect(200)).body.requests;
  const { requestVersion, singleSession } = before.find(row => row.id === book.id);
  const path = '/api/reservations/' + book.id + '/single-session/collections';
  const payload = { memberId: book.memberId, requestVersion };
  const keys = [randomUUID(), randomUUID()];
  const results = await Promise.all(keys.map(key => post(path, payload, 'manager', key)));
  expect(results.map(response => response.status).sort()).toEqual([201, 409]);
  expect(results.find(response => response.status === 409).body.code).toBe('PAYMENT_REQUEST_STALE');
  const winner = results.findIndex(response => response.status === 201);
  expect(results[winner].body).toMatchObject({ reservationId: book.id, amount: singleSession.price, currency: singleSession.currency });
  expect((await post(path, payload, 'manager', keys[winner]).expect(201)).body).toEqual(results[winner].body);
  await post(path, { ...payload, requestVersion: 'A'.repeat(43) }, 'manager', keys[winner]).expect(409);
  await post(path, { ...payload, memberId: accounts.second.id }, 'manager', keys[winner]).expect(409);
  const collections = await db.financialEntry.findMany({ where: { singleSession: { reservationId: { in: [book.id, other.id] } } } });
  expect(collections.map(entry => entry.id)).toEqual([results[winner].body.entryId]);
  expect((await read(pending, 'manager').expect(200)).body.requests.map(row => row.id)).toEqual([other.id]);
});

it('requires versioned receptionist payment and prevents omission, stale collection and duplicate writes', async () => {
  clock('2028-10-01T09:00:00Z');
  const { cls, book, pending } = await managerPaymentFixture('2028-10-07');
  const requests = () => read(pending, 'desk').expect(200).then(result => result.body.requests);
  const path = '/api/reservations/' + book.id + '/single-session/collections';
  await post(path, {}, 'desk').expect(400);
  const first = (await requests()).find(row => row.id === book.id);
  expect(first.requestVersion).toMatch(/^[a-zA-Z0-9_-]{43}$/);
  await post(path, { memberId: first.memberId }, 'desk').expect(400);
  await post(path, { requestVersion: first.requestVersion }, 'desk').expect(400);
  await post(path, { requestVersion: first.requestVersion, memberId: accounts.second.id }, 'desk').expect(409);
  await db.classOccurrence.update({ where: { id: cls.id }, data: {
    startsAt: new Date('2028-10-07T10:15:00Z'), endsAt: new Date('2028-10-07T11:05:00Z'),
  } });
  const stale = await post(path, { memberId: first.memberId, requestVersion: first.requestVersion }, 'desk').expect(409);
  expect(stale.body.code).toBe('PAYMENT_REQUEST_STALE');
  const { memberId, requestVersion } = (await requests()).find(row => row.id === book.id);
  const payload = { memberId, requestVersion };
  const key = randomUUID();
  const results = await Promise.all([post(path, payload, 'desk', key), post(path, payload, 'manager')]);
  expect(results.map(result => result.status).sort()).toEqual([201, 409]);
  if (results[0].status === 201) {
    expect((await post(path, payload, 'desk', key).expect(201)).body).toEqual(results[0].body);
  }
  expect(await db.financialEntry.count({ where: { singleSession: { reservationId: book.id } } })).toBe(1);
});

it('binds a receptionist cancellation preview to the reservation, member and refund boundary', async () => {
  clock('2028-10-10T08:30:00Z');
  const { cls, book, other } = await managerPaymentFixture('2028-10-11');
  const path = '/api/reservations/' + book.id + '/cancel';
  const options = { memberId: book.memberId };
  const { book: duplicate } = await managerPaymentFixture('2028-10-14');
  await post(path, {}, 'desk').expect(400);
  await post(path + '/preview', options, 'manager').expect(403);
  await post(path + '/preview', options, 'instructor').expect(403);
  await post(path + '/preview', options, 'first').expect(403);
  await api.post(path + '/preview').set('Cookie', accounts.desk.cookie).send(options).expect(403);
  await post(path + '/preview', { memberId: other.memberId }, 'desk').expect(404);
  const preview = await post(path + '/preview', options, 'desk').expect('Cache-Control', 'no-store').expect(200);
  expect(preview.body).toMatchObject({ status: 'PAYMENT_PENDING', effect: 'CANCEL_REQUEST' });
  const body = { ...options, cancellationVersion: preview.body.cancellationVersion };
  await post('/api/reservations/' + duplicate.id + '/cancel', body, 'desk').expect(409, { code: 'CANCELLATION_STALE' });
  await post(path, { ...body, memberId: other.memberId }, 'desk').expect(409, { code: 'CANCELLATION_STALE' });
  expect(await db.reservation.count({ where: { id: { in: [book.id, duplicate.id] }, cancelledAt: null } })).toBe(2);

  const request = (await read('/api/classes/' + cls.id + '/payment-requests', 'desk').expect(200)).body.requests
    .find(row => row.id === book.id);
  await post('/api/reservations/' + book.id + '/single-session/collections',
    { ...options, requestVersion: request.requestVersion }, 'desk').expect(201);
  const paid = (await post(path + '/preview', options, 'desk').expect(200)).body;
  expect(paid).toMatchObject({ status: 'CONFIRMED', effect: 'REFUND_DUE' });
  clock('2028-10-10T09:00:00.001Z');
  await post(path, { ...options, cancellationVersion: paid.cancellationVersion }, 'desk')
    .expect(409, { code: 'CANCELLATION_STALE' });
  const late = (await post(path + '/preview', options, 'desk').expect(200)).body;
  expect(late).toMatchObject({ status: 'CONFIRMED', effect: 'PAYMENT_RETAINED' });
  const key = randomUUID();
  const accepted = { ...options, cancellationVersion: late.cancellationVersion };
  const cancelled = await post(path, accepted, 'desk', key).expect(200);
  expect((await post(path, accepted, 'desk', key).expect(200)).body).toEqual(cancelled.body);
  expect(await db.refundObligation.count({ where: { singleSession: { reservationId: book.id } } })).toBe(0);
});

it.each(['collection', 'cancellation'])('serializes receptionist cancellation with %s acquiring the locks first', async first => {
  clock('2028-10-10T07:00:00Z');
  const { book, pending } = await managerPaymentFixture(first === 'collection' ? '2028-10-12' : '2028-10-13');
  const path = '/api/reservations/' + book.id;
  const memberId = book.memberId;
  const { requestVersion } = (await read(pending, 'manager').expect(200)).body.requests.find(row => row.id === book.id);
  const { cancellationVersion } = (await post(path + '/cancel/preview', { memberId }, 'desk').expect(200)).body;
  const operations = {
    collection: () => post(path + '/single-session/collections', { memberId, requestVersion }, 'manager').then(result => result),
    cancellation: () => post(path + '/cancel', { memberId, cancellationVersion }, 'desk').then(result => result),
  };
  let winner, loser;
  await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(current_schema() || ':p35-schedule', 5))`;
    winner = operations[first]();
    await expect.poll(async () => {
      const [row] = await tx.$queryRaw`SELECT count(*)::int AS n FROM pg_stat_activity
        WHERE pid <> pg_backend_pid() AND pg_backend_pid() = ANY(pg_blocking_pids(pid))`;
      return row.n;
    }).toBeGreaterThan(0);
    loser = operations[first === 'collection' ? 'cancellation' : 'collection']();
  });
  const [success, conflict] = await Promise.all([winner, loser]);
  expect(success.status).toBe(first === 'collection' ? 201 : 200);
  expect(conflict.status).toBe(409);
  expect(conflict.body.code).toBe(first === 'collection' ? 'CANCELLATION_STALE' : 'PAYMENT_REQUEST_STALE');
  const reservation = await db.reservation.findUniqueOrThrow({ where: { id: book.id } });
  expect(Boolean(reservation.cancelledAt)).toBe(first === 'cancellation');
  expect(await db.financialEntry.count({ where: { singleSession: { reservationId: book.id } } }))
    .toBe(first === 'collection' ? 1 : 0);
  expect(await db.refundObligation.count({ where: { singleSession: { reservationId: book.id } } })).toBe(0);
});

async function managerPaymentFixture(date) {
  const room = (await post('/api/rooms', { name: 'Sala de teste pentru identificare ' + date }).expect(201)).body;
  const { body: { occurrences: [cls] } } = await post('/api/classes', { roomId: room.id, instructorId: accounts.instructor.id,
    serviceId: four.serviceId, date, time: '12:00', durationMinutes: 50, capacity: 4 }).expect(201);
  const plan = await db.subscriptionPlan.findFirstOrThrow({ where: { serviceId: four.serviceId, type: 'PACKAGE', sessionLimit: 1 } });
  const reservations = '/api/classes/' + cls.id + '/reservations';
  const book = (await post(reservations, { singleSessionPlanId: plan.id }, 'first').expect(201)).body;
  const other = (await post(reservations, { singleSessionPlanId: plan.id }, 'second').expect(201)).body;
  return { cls, book, other, pending: '/api/classes/' + cls.id + '/payment-requests' };
}
