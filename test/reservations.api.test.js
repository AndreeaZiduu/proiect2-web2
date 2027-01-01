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

const schema = 'reservation_' + randomUUID().replaceAll('-', '');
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
  for (const [label, role] of [['first', 'MEMBER'], ['second', 'MEMBER'], ['roster', 'MEMBER'], ['desk', 'RECEPTIONIST'],
    ['manager', 'MANAGER'], ['instructor', 'INSTRUCTOR']]) {
    const id = randomUUID(), token = randomBytes(32).toString('hex');
    await db.account.create({ data: { id, email: id + '@example.test', passwordHash: 'disabled',
      roles: { create: [{ role }] }, sessions: { create: { activeRole: role, tokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + 45 * 86400000) } } } });
    accounts[label] = { id, cookie: '__Host-p35-session=' + token };
  }
  const multiId = randomUUID(), multiToken = randomBytes(32).toString('hex');
  await db.account.create({ data: { id: multiId, email: multiId + '@example.test', passwordHash: 'disabled',
    roles: { create: [{ role: 'MANAGER' }, { role: 'RECEPTIONIST' }] },
    sessions: { create: { activeRole: 'RECEPTIONIST', tokenHash: hashToken(multiToken),
      expiresAt: new Date(Date.now() + 45 * 86400000) } } } });
  accounts.multi = { id: multiId, cookie: '__Host-p35-session=' + multiToken };
  api = request(createApp({ db, origin, authSecret: randomBytes(32).toString('hex') }));
  csrf = await api.get('/api/csrf').expect(200);
  room = (await post('/api/rooms', { name: 'Sala de rezervări' }, 'manager').expect(201)).body;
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

it('exposes participant emails only to the manager context', async () => {
  const starts = await makeClass(15, '07:00');
  await activateSubscription(db, accounts.roster.id, plan.id, new Date());
  await post('/api/classes/' + starts.id + '/reservations', { memberId: accounts.roster.id }, 'desk').expect(201);
  const path = '/api/classes/' + starts.id + '/reservations';
  const managerView = await api.get(path).set('Cookie', accounts.manager.cookie).expect(200);
  expect(managerView.body.reservations).toEqual([{ id: expect.any(String), memberId: accounts.roster.id,
    memberEmail: accounts.roster.id + '@example.test' }]);
  for (const actor of ['desk', 'instructor', 'multi']) {
    const view = await api.get(path).set('Cookie', accounts[actor].cookie).expect(200);
    expect(view.body.reservations).toEqual([{ id: expect.any(String), memberId: accounts.roster.id }]);
    expect(view.body.reservations[0]).not.toHaveProperty('memberEmail');
  }
  await api.get(path).set('Cookie', accounts.roster.cookie).expect(403);
});

it('serializes competing requests for the last place and records one debit', async () => {
  const starts = await makeClass(4, '10:00');
  const grants = await Promise.all(['first', 'second'].map(actor =>
    activateSubscription(db, accounts[actor].id, plan.id, new Date())));
  const path = '/api/classes/' + starts.id + '/reservations';
  const results = await Promise.all([post(path, {}, 'first'), post(path, {}, 'second')]);
  expect(results.map(result => result.status).sort()).toEqual([201, 409]);
  expect(await db.sessionCreditEntry.count({ where: {
    kind: 'USE', classStart: new Date(starts.startsAt), subscriptionId: { in: grants.map(grant => grant.id) },
  } })).toBe(1);
});

it('keeps the staff operator in audit and refunds the original allocation only once', async () => {
  const starts = await makeClass(5, '10:00');
  const path = '/api/classes/' + starts.id + '/reservations';
  await activateSubscription(db, accounts.first.id, plan.id, new Date());
  const key = randomUUID();
  const body = { memberId: accounts.first.id };
  const initial = await post(path, body, 'desk', key).expect(201);
  const retry = await post(path, body, 'desk', key).expect(201);
  expect(retry.body.id).toBe(initial.body.id);
  const use = await db.sessionCreditEntry.findFirstOrThrow({ where: {
    kind: 'USE', classStart: new Date(starts.startsAt),
  } });
  expect(use.createdById).toBe(accounts.desk.id);
  const cancel = '/api/reservations/' + initial.body.id + '/cancel';
  await post(cancel, {}, 'second').expect(404);
  const cancelKey = randomUUID();
  const { cancellationVersion } = (await post(cancel + '/preview', body, 'desk').expect(200)).body;
  const confirmation = { ...body, cancellationVersion };
  await post(cancel, confirmation, 'desk', cancelKey).expect(200);
  await post(cancel, confirmation, 'desk', cancelKey).expect(200);
  const refunds = await db.sessionCreditEntry.findMany({ where: { reversalOfId: use.id } });
  expect(refunds).toHaveLength(1);
  expect(refunds[0]).toMatchObject({ kind: 'REFUND', subscriptionId: use.subscriptionId,
    createdById: accounts.desk.id });
});

it('transfers a future booking atomically and later refunds only the current grant', async () => {
  const starts = await makeClass(8, '10:00');
  const source = await activateSubscription(db, accounts.first.id, plan.id, new Date());
  await post('/api/subscriptions/' + source.id + '/collections', {
    amount: source.purchasePrice.toFixed(2), currency: source.currency,
  }, 'desk').expect(201);
  const target = await db.subscriptionPlan.findFirstOrThrow({ where: {
    serviceId: plan.serviceId, type: 'UNLIMITED',
  } });
  const booking = await post('/api/classes/' + starts.id + '/reservations',
    { selectedId: source.id }, 'first').expect(201);
  const path = '/api/subscriptions/' + source.id + '/conversions';
  const preview = await post(path + '/preview', { targetPlanId: target.id }, 'first').expect(200);
  expect(preview.body).toMatchObject({ consumedUnits: 0, reservationsToTransfer: [
    { reservationId: booking.body.id },
  ] });
  const data = { targetPlanId: target.id, previewVersion: preview.body.previewVersion,
    acceptedDifference: preview.body.difference, paymentReceived: true };
  const key = randomUUID();
  const [change, retry] = await Promise.all([post(path, data, 'desk', key).expect(201),
    post(path, data, 'desk', key).expect(201)]);
  expect(retry.body).toEqual(change.body);
  await post('/api/reservations/' + booking.body.id + '/cancel', {}, 'first').expect(200);
  const use = await db.sessionCreditEntry.findMany({ where: {
    classStart: new Date(starts.startsAt), subscriptionId: { in: [source.id, change.body.destination.id] },
  } });
  expect(use.filter(row => row.kind === 'USE')).toHaveLength(2);
  expect(use.filter(row => row.kind === 'REFUND').map(row => row.subscriptionId)).toEqual([change.body.destination.id]);
});

it('includes an explicit cancellation in pro-rata and persists nothing without consent', async () => {
  const starts = await makeClass(9, '10:00');
  const source = await activateSubscription(db, accounts.second.id, plan.id, new Date());
  await post('/api/subscriptions/' + source.id + '/collections', {
    amount: source.purchasePrice.toFixed(2), currency: source.currency,
  }, 'desk').expect(201);
  const target = await db.subscriptionPlan.findFirstOrThrow({ where: {
    serviceId: plan.serviceId, type: 'UNLIMITED',
  } });
  const booking = await post('/api/classes/' + starts.id + '/reservations',
    { selectedId: source.id }, 'second').expect(201);
  const path = '/api/subscriptions/' + source.id + '/conversions';
  const selection = { targetPlanId: target.id, selectedReservationIds: [] };
  const { body: preview } = await post(path + '/preview', selection, 'second').expect(200);
  expect(preview).toMatchObject({ consumedUnits: 0, reservationsToCancel: [
    { reservationId: booking.body.id, creditRestored: true },
  ] });
  const body = { ...selection, previewVersion: preview.previewVersion,
    acceptedDifference: preview.difference, paymentReceived: true };
  await post(path, body, 'desk').expect(422, { code: 'RESERVATION_CANCELLATION_CONSENT_REQUIRED' });
  expect(await db.reservation.findUniqueOrThrow({ where: { id: booking.body.id } }))
    .toMatchObject({ cancelledAt: null });
  expect(await db.sessionCreditEntry.count({ where: { subscriptionId: source.id, kind: 'REFUND' } })).toBe(0);
  expect(await db.subscriptionConversion.count({ where: { sourceId: source.id } })).toBe(0);

  const confirmKey = randomUUID();
  await db.$executeRawUnsafe(`ALTER TABLE "SessionCreditEntry" ADD CONSTRAINT "test_no_refund"
    CHECK (kind <> 'REFUND') NOT VALID`);
  try {
    await post(path, { ...body, acceptReservationCancellations: true }, 'desk', confirmKey).expect(500);
    expect(await db.reservation.findUniqueOrThrow({ where: { id: booking.body.id } }))
      .toMatchObject({ cancelledAt: null });
    expect(await db.subscription.findUniqueOrThrow({ where: { id: source.id } }))
      .toMatchObject({ replacedAt: null });
    expect(await db.subscriptionConversion.count({ where: { sourceId: source.id } })).toBe(0);
    expect(await db.financialEntry.count({ where: { operatorId: accounts.desk.id, operationKey: confirmKey } })).toBe(0);
  } finally {
    await db.$executeRawUnsafe('ALTER TABLE "SessionCreditEntry" DROP CONSTRAINT "test_no_refund"');
  }
  const accepted = await post(path, { ...body, acceptReservationCancellations: true }, 'desk', confirmKey).expect(201);
  expect(accepted.body.financial.difference).toBe(preview.difference);
  expect(await db.reservation.findUniqueOrThrow({ where: { id: booking.body.id } }))
    .toMatchObject({ cancelledAt: expect.any(Date), cancelledById: accounts.desk.id });
  expect(await db.sessionCreditEntry.count({ where: { subscriptionId: source.id, kind: 'REFUND' } })).toBe(1);
});

it('requires explicit acceptance to freeze across a future booking and restores its credit', async () => {
  const starts = await makeClass(11, '10:00');
  const source = await activateSubscription(db, accounts.first.id, plan.id, new Date());
  const booking = await post('/api/classes/' + starts.id + '/reservations',
    { selectedId: source.id }, 'first').expect(201);
  const path = '/api/subscriptions/' + source.id + '/freezes';
  const start = new Date(starts.startsAt);
  const body = { startDate: studioDate(start), endExclusive: studioDate(new Date(+start + 4 * 86400000)) };
  await post(path, body, 'first').expect(409);
  expect(await db.subscriptionFreeze.count({ where: { subscriptionId: source.id } })).toBe(0);
  const { body: preview } = await post(path + '/preview', body, 'first').expect(200);
  expect(preview.reservationsToCancel).toMatchObject([{ reservationId: booking.body.id, creditRestored: true }]);
  await post(path, { ...body, previewVersion: preview.previewVersion, acceptReservationCancellations: true },
    'first').expect(201);
  expect(await db.reservation.findUniqueOrThrow({ where: { id: booking.body.id } }))
    .toMatchObject({ cancelledAt: expect.any(Date) });
  expect(await db.sessionCreditEntry.count({ where: { subscriptionId: source.id, kind: 'REFUND' } })).toBe(1);
});

it.each([
  ['exactly 24 hours', 86400000, false, 1],
  ['just inside 24 hours', 86399999, false, 0],
  ['studio cancellation inside 24 hours', 1800000, true, 1],
])('validates refund at %s', async (_label, lead, studio, refundCount) => {
  const starts = await makeClass(12, studio ? '10:00' : lead === 86400000 ? '12:00' : '14:00');
  const source = await activateSubscription(db, accounts.second.id, plan.id, new Date());
  const booking = await post('/api/classes/' + starts.id + '/reservations',
    { selectedId: source.id }, 'second').expect(201);
  const target = studio ? '/api/classes/' + starts.id : '/api/reservations/' + booking.body.id;
  try {
    vi.setSystemTime(new Date(+new Date(starts.startsAt) - lead));
    await post(target + '/cancel', {}, studio ? 'manager' : 'second').expect(200);
  } finally {
    vi.useRealTimers();
  }
  expect(await db.sessionCreditEntry.count({ where: { subscriptionId: source.id, kind: 'REFUND' } })).toBe(refundCount);
});

it('records manual payment and one real refund for a cancelled single session', async () => {
  const starts = await makeClass(15, '10:00');
  const offer = await db.subscriptionPlan.findFirstOrThrow({ where: {
    serviceId: plan.serviceId, sessionLimit: 1, type: 'PACKAGE',
  } });
  const { body: booking } = await post('/api/classes/' + starts.id + '/reservations',
    { singleSessionPlanId: offer.id }, 'first').expect(201);
  expect(booking.subscriptionId).toBeNull();
  const path = '/api/reservations/' + booking.id;
  const paymentKey = randomUUID();
  const requests = await api.get('/api/classes/' + starts.id + '/payment-requests')
    .set('Cookie', accounts.desk.cookie).expect(200);
  const { memberId, requestVersion } = requests.body.requests.find(row => path.endsWith(row.id));
  const selection = { memberId, requestVersion };
  const { body: collection } = await post(path + '/single-session/collections', selection, 'desk', paymentKey).expect(201);
  expect((await post(path + '/single-session/collections', selection, 'desk', paymentKey).expect(201)).body).toEqual(collection);
  await post(path + '/cancel', {}, 'first').expect(200);
  const registry = await api.get('/api/refunds').query({ memberId: accounts.first.id })
    .set('Cookie', accounts.manager.cookie).expect(200);
  const refund = registry.body.refunds.find(item => item.reservationId === booking.id);
  expect(refund).toMatchObject({ origin: 'SINGLE_SESSION', amount: collection.amount, status: 'PENDING' });
  const settle = '/api/refunds/' + refund.id + '/settle';
  await post(settle, {}, 'manager').expect(201);
  await post(settle, {}, 'manager').expect(409);
  expect(await db.financialEntry.count({ where: { singleSession: { reservationId: booking.id } } })).toBe(2);
});

it('revalidates reprogramming and keeps the original allocation for a compatible change', async () => {
  const starts = await makeClass(20, '10:00');
  const source = await activateSubscription(db, accounts.first.id, plan.id, new Date());
  const { body: booking } = await post('/api/classes/' + starts.id + '/reservations',
    { selectedId: source.id }, 'first').expect(201);
  const old = await db.reservationAllocation.findFirstOrThrow({ where: { reservationId: booking.id } });
  const date = studioDate(new Date(+new Date(starts.startsAt) + 60 * 86400000));
  await write(api.patch('/api/classes/' + starts.id), { date }, 'manager')
    .expect(409, { code: 'RESERVATION_CONFLICT' });
  await write(api.patch('/api/classes/' + starts.id), { time: '11:00' }, 'manager').expect(200);
  expect(await db.reservationAllocation.findFirstOrThrow({ where: { reservationId: booking.id } })).toEqual(old);
  const revised = await db.classOccurrence.findUniqueOrThrow({ where: { id: starts.id } });
  try {
    vi.setSystemTime(new Date(+revised.startsAt - 86400000));
    await post('/api/reservations/' + booking.id + '/cancel', {}, 'first').expect(200);
  } finally {
    vi.useRealTimers();
  }
  expect(await db.sessionCreditEntry.count({ where: { reversalOfId: old.useId } })).toBe(1);
});

it('serializes competing cancellations and leaves exactly one refund', async () => {
  const starts = await makeClass(21, '10:00');
  const source = await activateSubscription(db, accounts.second.id, plan.id, new Date());
  const { body: booking } = await post('/api/classes/' + starts.id + '/reservations',
    { selectedId: source.id }, 'second').expect(201);
  const path = '/api/reservations/' + booking.id + '/cancel';
  const results = await Promise.all([post(path, {}, 'second'), post(path, {}, 'manager')]);
  expect(results.map(r => r.status).sort()).toEqual([200, 409]);
  expect(results.find(r => r.status === 409).body).toEqual({ code: 'ALREADY_CANCELLED' });
  expect(await db.sessionCreditEntry.count({ where: { subscriptionId: source.id, kind: 'REFUND' } })).toBe(1);
});

it('does not debit the last available credit twice across different classes', async () => {
  const grant = await activateSubscription(db, accounts.second.id, plan.id, new Date());
  const occurrence = [];
  for (const hour of ['09:00', '10:00', '11:00', '12:00', '13:00']) {
    occurrence.push(await makeClass(24, hour));
  }
  const book = row => post('/api/classes/' + row.id + '/reservations', { selectedId: grant.id }, 'second');
  for (const row of occurrence.slice(0, 3)) await book(row).expect(201);
  const completed = await Promise.all(occurrence.slice(3).map(book));
  expect(completed.map(r => r.status).sort()).toEqual([201, 422]);
  expect(completed.find(r => r.status === 422).body).toEqual({ code: 'INELIGIBLE' });
  expect(await db.sessionCreditEntry.count({ where: { subscriptionId: grant.id, kind: 'USE' } })).toBe(4);
});

it('includes a future affected reservation in retroactive approval without fictional cash movements', async () => {
  const starts = await makeClass(3, '10:00');
  const source = await activateSubscription(db, accounts.second.id, plan.id, new Date(Date.now() - 3 * 86400000));
  await post('/api/subscriptions/' + source.id + '/collections', {
    amount: source.purchasePrice.toFixed(2), currency: source.currency,
  }, 'desk').expect(201);
  const { body: booking } = await post('/api/classes/' + starts.id + '/reservations',
    { selectedId: source.id }, 'second').expect(201);
  const facts = { subscriptionId: source.id, startDate: studioDate(new Date(Date.now() - 86400000)),
    endExclusive: studioDate(new Date(+new Date(starts.startsAt) + 86400000)), reason: 'Înghețare omisă' };
  const path = '/api/financial-reconciliations';
  const preview = (await post(path, { ...facts, action: 'PREVIEW_RETROACTIVE' }, 'manager').expect(200)).body;
  expect(preview.effects).toMatchObject({ economicDifference: '0.00',
    reservationsToCancel: [{ reservationId: booking.id, creditRestored: true }],
  });
  const approve = { ...facts, action: 'APPROVE_RETROACTIVE', previewVersion: preview.previewVersion };
  await post(path, approve, 'manager').expect(422, { code: 'RESERVATION_CANCELLATION_CONSENT_REQUIRED' });
  await post(path, { ...approve, acceptReservationCancellations: true }, 'manager').expect(201);
  expect(await db.reservation.findUniqueOrThrow({ where: { id: booking.id } }))
    .toMatchObject({ cancellationOrigin: 'FREEZE' });
  expect(await db.sessionCreditEntry.count({ where: { subscriptionId: source.id, kind: 'REFUND' } })).toBe(1);
  expect(await db.financialEntry.count({ where: { subscriptionId: source.id } })).toBe(1);
});

it('requires retaining a reservation under 24 hours during conversion', async () => {
  const starts = await makeClass(2, '08:00');
  const source = await activateSubscription(db, accounts.first.id, plan.id, new Date());
  await post('/api/subscriptions/' + source.id + '/collections', {
    amount: source.purchasePrice.toFixed(2), currency: source.currency,
  }, 'desk').expect(201);
  const target = await db.subscriptionPlan.findFirstOrThrow({ where: {
    serviceId: plan.serviceId, type: 'UNLIMITED',
  } });
  const booking = await post('/api/classes/' + starts.id + '/reservations',
    { selectedId: source.id }, 'first').expect(201);
  try {
    vi.setSystemTime(new Date(+new Date(starts.startsAt) - 86399999));
    const { body } = await post('/api/subscriptions/' + source.id + '/conversions/preview',
      { targetPlanId: target.id, selectedReservationIds: [] }, 'first').expect(422);
    expect(body.code).toBe('MANDATORY_RESERVATION_INCOMPATIBLE');
  } finally {
    vi.useRealTimers();
  }
  expect(await db.reservation.findUniqueOrThrow({ where: { id: booking.body.id } }))
    .toMatchObject({ cancelledAt: null });
  expect(await db.sessionCreditEntry.count({ where: { subscriptionId: source.id, kind: 'REFUND' } })).toBe(0);
});

it.each([
  { offset: 3, days: 16, time: '10:00', consumed: 0 },
  { offset: -3, days: 18, time: '14:00', consumed: 1 },
])('prices a conversion after a class moves by $offset days without rewriting the debit', async ({ offset, days, time, consumed }) => {
  const occurrence = await makeClass(days, time);
  const grant = await activateSubscription(db, accounts.first.id, plan.id, new Date());
  await post('/api/subscriptions/' + grant.id + '/collections', {
    amount: grant.purchasePrice.toFixed(2), currency: grant.currency,
  }, 'desk').expect(201);
  const { body: reservation } = await post('/api/classes/' + occurrence.id + '/reservations',
    { selectedId: grant.id }, 'first').expect(201);
  const debit = await db.sessionCreditEntry.findFirstOrThrow({ where: { subscriptionId: grant.id, kind: 'USE' } });
  const originalStart = new Date(occurrence.startsAt);
  const revisedDate = studioDate(new Date(+originalStart + offset * 86400000));
  await write(api.patch('/api/classes/' + occurrence.id), { date: revisedDate }, 'manager').expect(200);
  const revised = await db.classOccurrence.findUniqueOrThrow({ where: { id: occurrence.id } });
  const target = await db.subscriptionPlan.findFirstOrThrow({ where: {
    serviceId: plan.serviceId, type: 'UNLIMITED',
  } });
  const path = '/api/subscriptions/' + grant.id + '/conversions';
  try {
    vi.setSystemTime(new Date((+originalStart + +revised.startsAt) / 2));
    const { body: quote } = await post(path + '/preview', { targetPlanId: target.id }, 'first').expect(200);
    expect(quote.consumedUnits).toBe(consumed);
    if (!consumed) {
      expect(quote.reservationsToTransfer).toMatchObject([
        { reservationId: reservation.id, startsAt: revised.startsAt.toISOString() },
      ]);
    }
    const { body: conversion } = await post(path, { targetPlanId: target.id, previewVersion: quote.previewVersion,
      acceptedDifference: quote.difference, paymentReceived: true }, 'desk').expect(201);
    expect(await db.sessionCreditEntry.findUniqueOrThrow({ where: { id: debit.id } })).toEqual(debit);
    const historyPath = '/api/me/subscriptions/' + grant.id + '/credits';
    const { body: history } = await api.get(historyPath).set('Cookie', accounts.first.cookie).expect(200);
    expect(history).toMatchObject({ consumed, remaining: 4 - consumed, available: 0 });
    expect(history.history).toMatchObject([{ classStart: originalStart.toISOString() }]);
    const financial = await db.financialEntry.findUniqueOrThrow({ where: { conversionId: conversion.conversion.id } });
    expect(financial.amount.toFixed(2)).toBe(quote.difference);
    if (consumed) {
      const confirmed = await db.subscriptionConversion.findUniqueOrThrow({ where: { id: conversion.conversion.id } });
      vi.setSystemTime(new Date(Date.now() + 60000));
      const { body: adjustment } = await post('/api/financial-reconciliations', {
        action: 'PREVIEW_RETROACTIVE', subscriptionId: grant.id, reason: 'Înghețare anterioară omisă',
        startDate: studioDate(new Date(+grant.startDate + 86400000)),
        endExclusive: studioDate(new Date(+grant.startDate + 5 * 86400000)),
      }, 'manager').expect(200);
      expect(adjustment.before.conversions).toMatchObject([
        { conversionId: confirmed.id, consumedUnits: 1, settlement: quote.difference },
      ]);
      expect(await db.subscriptionConversion.findUniqueOrThrow({ where: { id: confirmed.id } })).toEqual(confirmed);
      expect(await db.financialEntry.findUniqueOrThrow({ where: { id: financial.id } })).toEqual(financial);
    }
  } finally {
    vi.useRealTimers();
  }
});

it('refuses to backdate a freeze across the rescheduled class without altering credits or finances', async () => {
  const occurrence = await makeClass(15, '13:00');
  const grant = await activateSubscription(db, accounts.second.id, plan.id, new Date());
  await post('/api/subscriptions/' + grant.id + '/collections', {
    amount: grant.purchasePrice.toFixed(2), currency: grant.currency,
  }, 'desk').expect(201);
  await post('/api/classes/' + occurrence.id + '/reservations', { selectedId: grant.id }, 'second').expect(201);
  const debit = await db.sessionCreditEntry.findFirstOrThrow({ where: { subscriptionId: grant.id, kind: 'USE' } });
  const later = new Date(+new Date(occurrence.startsAt) + 5 * 86400000);
  await write(api.patch('/api/classes/' + occurrence.id), { date: studioDate(later) }, 'manager').expect(200);
  const revised = await db.classOccurrence.findUniqueOrThrow({ where: { id: occurrence.id } });
  const freezes = '/api/subscriptions/' + grant.id + '/freezes';
  const facts = { startDate: studioDate(revised.startsAt),
    endExclusive: studioDate(new Date(+revised.startsAt + 4 * 86400000)), reason: 'Înghețare omisă' };
  try {
    vi.setSystemTime(new Date(+revised.startsAt + 2 * 86400000));
    await post('/api/financial-reconciliations', { ...facts, action: 'PREVIEW_RETROACTIVE', subscriptionId: grant.id },
      'manager').expect(422).expect(({ body }) => expect(body.code).toBe('AMBIGUOUS_ACCESS'));
    await post(freezes + '/preview', facts, 'manager').expect(422, { code: 'AMBIGUOUS_ACCESS' });
    await post(freezes, facts, 'manager').expect(422, { code: 'AMBIGUOUS_ACCESS' });
    expect(await db.subscriptionFreeze.count({ where: { subscriptionId: grant.id } })).toBe(0);
    expect(await db.financialEntry.count({ where: { subscriptionId: grant.id } })).toBe(1);
    expect(await db.sessionCreditEntry.findMany({ where: { subscriptionId: grant.id } })).toEqual([debit]);
  } finally {
    vi.useRealTimers();
  }
});

it('projects only own service and proved attendance, including unknown and cancelled history', async () => {
  const actor = 'roster';
  await activateSubscription(db, accounts[actor].id, plan.id, new Date());
  const classes = [];
  for (const [days, hour] of [[15, '13:00'], [16, '13:00'], [17, '13:00'], [18, '13:00']]) {
    const cls = await makeClass(days, hour);
    const booking = (await post('/api/classes/' + cls.id + '/reservations', {}, actor).expect(201)).body;
    classes.push({ cls, booking });
  }
  for (const [position, status] of [[0, 'NO_SHOW'], [0, 'PRESENT'], [1, 'NO_SHOW']]) {
    const row = classes[position];
    await db.attendanceEvent.create({ data: {
      reservationId: row.booking.id, operatorId: accounts.manager.id, status, source: 'CORRECTION',
      operationKey: randomUUID(), reason: 'Probă de proiecție', recordedAt: new Date(row.cls.endsAt),
    } });
  }
  await post('/api/reservations/' + classes[3].booking.id + '/cancel', {}, actor).expect(200);
  const own = (await api.get('/api/me/reservations').set('Cookie', accounts[actor].cookie).expect(200)).body.reservations;
  expect(classes.map(({ booking }) => own.find(row => row.id === booking.id)?.attendanceStatus))
    .toEqual(['PRESENT', 'NO_SHOW', null, null]);
  for (const { booking } of classes) {
    const ours = own.find(row => row.id === booking.id);
    expect(ours.serviceId).toBe(plan.serviceId);
    expect(ours).not.toHaveProperty('attendanceEvents');
  }
  expect(own.find(row => row.id === classes[3].booking.id).cancelledAt).not.toBeNull();
  const other = (await api.get('/api/me/reservations').set('Cookie', accounts.second.cookie).expect(200)).body.reservations;
  expect(other.some(row => row.id === classes[0].booking.id)).toBe(false);
  await api.get('/api/me/reservations').set('Cookie', accounts.manager.cookie).expect(403);
});

it('quotes a validated receptionist member and rejects unrelated roles and ineligible targets', async () => {
  const occurrence = await makeClass(20, '14:00');
  const path = '/api/classes/' + occurrence.id + '/booking-options';
  const selection = { memberId: accounts.roster.id };
  await api.post(path).send(selection).expect(401);
  for (const actor of ['first', 'manager', 'instructor']) await post(path, selection, actor).expect(403);
  await post(path, { ...selection, extra: true }, 'desk').expect(400);
  await post(path, { memberId: accounts.instructor.id }, 'desk').expect(422);
  const own = await api.get('/api/me/classes/' + occurrence.id + '/booking-options')
    .set('Cookie', accounts.roster.cookie).expect(200);
  const quoted = await post(path, selection, 'desk').expect(200);
  expect(quoted.body).toEqual(own.body);
  expect(quoted.headers['cache-control']).toBe('no-store');
  expect(quoted.body.singleSessions.length).toBeGreaterThan(0);
  expect(Object.keys(quoted.body).sort()).toEqual(['automaticSubscriptionId', 'singleSessions', 'subscriptions']);
});
