import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { toDataURL } from 'qrcode';
import { lockOperator, permits } from './authorization.js';
import { noShowSettings } from './no-shows.js';
import { lockSchedule } from './schedule-lock.js';
import { offPeakEligible, selectEligibleSubscription } from './subscription-selection.js';
import { isUuid, listSubscriptions, lockMember, requireMember, studioDate } from './subscriptions.js';

const staff = ['RECEPTIONIST', 'MANAGER'];
const classOperators = ['INSTRUCTOR', 'MANAGER'];
const txOptions = { isolationLevel: 'ReadCommitted' };
const ttl = 60000;
const latestEvent = { orderBy: { sequence: 'desc' }, take: 1 };
const activeAllocation = { where: { endedAt: null }, include: { use: true } };

function authorize(context, roles) {
  if (!permits(context, roles)) throw new Error('ACCESS_DENIED');
}

function fields(body, keys) {
  if (!body || Array.isArray(body) || typeof body !== 'object' ||
      Object.keys(body).some(key => !keys.includes(key))) throw new Error('INVALID_REQUEST');
}

function sign(secret, payload) {
  return createHmac('sha256', secret).update('p35:qr-card:v1:').update(payload).digest();
}

function parseCard(secret, token) {
  const match = typeof token === 'string' && /^([a-f0-9-]{36})\.([0-9]{13})\.([a-f0-9]{24})\.([A-Za-z0-9_-]{43})$/.exec(token);
  if (!match || !isUuid(match[1])) throw new Error('INVALID_QR');
  const [, memberId, expiry, nonce, signature] = match;
  const payload = [memberId, expiry, nonce].join('.');
  if (!timingSafeEqual(sign(secret, payload), Buffer.from(signature, 'base64url'))) throw new Error('INVALID_QR');
  return { memberId, expiresAt: Number(expiry) };
}

async function issueCard(db, context, secret) {
  authorize(context, ['MEMBER']);
  const card = await db.$transaction(async tx => {
    if (!await lockOperator(tx, context)) throw new Error('ACCESS_DENIED');
    const expiresAt = new Date(Date.now() + ttl);
    const payload = [context.accountId, +expiresAt, randomBytes(12).toString('hex')].join('.');
    return { token: payload + '.' + sign(secret, payload).toString('base64url'), expiresAt };
  }, txOptions);
  return { ...card, qrDataUrl: await toDataURL(card.token, { errorCorrectionLevel: 'M', width: 256 }) };
}

function eventView(event) {
  return { reservationId: event.reservationId, status: event.status, recordedAt: event.recordedAt };
}

async function classForOperator(tx, context, id) {
  const occurrence = await tx.classOccurrence.findUnique({ where: { id } });
  if (!occurrence) throw new Error('NOT_FOUND');
  if (context.activeRole === 'INSTRUCTOR' && occurrence.instructorId !== context.accountId) throw new Error('ACCESS_DENIED');
  return occurrence;
}

async function verifyAllocatedAccess(tx, reservation, occurrence, now) {
  const { singleSession, memberId, allocations: [allocation] } = reservation;
  if (singleSession) {
    if (singleSession.voidedAt || singleSession.plan.serviceId !== occurrence.serviceId) throw new Error('INELIGIBLE');
    if (singleSession.plan.type !== 'OFF_PEAK') return;
    if (!offPeakEligible({ offPeakWindows: singleSession.windows }, occurrence.startsAt, occurrence.durationMinutes) ||
        !offPeakEligible({ offPeakWindows: singleSession.windows }, now, 1, true)) throw new Error('INELIGIBLE');
    return;
  }
  if (!allocation) throw new Error('INELIGIBLE');
  const subscriptionId = allocation.use.subscriptionId;
  const classDate = studioDate(occurrence.startsAt);
  const scannedDate = studioDate(now);
  const [grant] = await listSubscriptions(tx, memberId, classDate, subscriptionId);
  if (!grant || grant.activatedAt > now) throw new Error('INELIGIBLE');
  if (scannedDate !== classDate) {
    const [current] = await listSubscriptions(tx, memberId, scannedDate, subscriptionId);
    if (current?.state !== 'ACTIVE') throw new Error('INELIGIBLE');
  }
  // The credit belongs to the existing allocation even when the remaining balance is zero.
  selectEligibleSubscription([{ ...grant, remaining: 1, activatedAt: +grant.activatedAt }], occurrence.serviceId,
    'PACKAGE_FIRST', subscriptionId, occurrence.startsAt, occurrence.durationMinutes);
  if (grant.planType === 'OFF_PEAK' && !offPeakEligible(grant, now, 1, true)) throw new Error('INELIGIBLE');
}

function checkIn(db, context, id, body, key, secret) {
  authorize(context, staff);
  fields(body, ['token']);
  const { memberId, expiresAt } = parseCard(secret, body.token);
  return db.$transaction(async tx => {
    await lockMember(tx, memberId);
    await lockSchedule(tx);
    if (!await lockOperator(tx, context)) throw new Error('ACCESS_DENIED');
    const previous = await tx.attendanceEvent.findUnique({
      where: { operatorId_operationKey: { operatorId: context.accountId, operationKey: key } },
      include: { reservation: { select: { memberId: true, occurrenceId: true } } },
    });
    if (previous) {
      if (previous.source !== 'SCAN' || previous.reservation.memberId !== memberId ||
          previous.reservation.occurrenceId !== id) throw new Error('KEY_CONFLICT');
      return eventView(previous);
    }
    const now = new Date();
    if (expiresAt <= now || expiresAt - now > ttl) throw new Error('INVALID_QR');
    await requireMember(tx, memberId);
    const occurrence = await classForOperator(tx, context, id);
    if (occurrence.cancelledAt || now - occurrence.startsAt < -15 * 60000 ||
        now - occurrence.startsAt > 10 * 60000) throw new Error('CHECK_IN_UNAVAILABLE');
    const reservation = await tx.reservation.findFirst({ where: { occurrenceId: id, memberId, cancelledAt: null, paymentPending: false },
      include: { allocations: activeAllocation, singleSession: { include: { plan: true } }, attendanceEvents: latestEvent } });
    if (!reservation) throw new Error('NOT_FOUND');
    const [current] = reservation.attendanceEvents;
    if (current?.status === 'PRESENT') throw new Error('ALREADY_CHECKED_IN');
    if (current || await tx.classAttendanceClosure.findUnique({ where: { occurrenceId: id } })) {
      throw new Error('CHECK_IN_UNAVAILABLE');
    }
    await verifyAllocatedAccess(tx, reservation, occurrence, now);
    return eventView(await tx.attendanceEvent.create({ data: {
      reservationId: reservation.id, allocationId: reservation.allocations[0]?.id,
      operatorId: context.accountId, operationKey: key, source: 'SCAN', status: 'PRESENT', recordedAt: now,
    } }));
  }, txOptions);
}

function closureView({ occurrenceId, closedAt, present, noShows }) {
  return { occurrenceId, closedAt, present, noShows };
}

function closeClass(db, context, id, body, key) {
  authorize(context, classOperators);
  fields(body, []);
  return db.$transaction(async tx => {
    await lockSchedule(tx);
    if (!await lockOperator(tx, context)) throw new Error('ACCESS_DENIED');
    const occurrence = await classForOperator(tx, context, id);
    const operatorId = context.accountId;
    const previous = await tx.classAttendanceClosure.findUnique({
      where: { operatorId_operationKey: { operatorId, operationKey: key } },
    });
    if (previous) {
      if (previous.occurrenceId !== id) throw new Error('KEY_CONFLICT');
      return closureView(previous);
    }
    if (await tx.classAttendanceClosure.findUnique({ where: { occurrenceId: id } })) throw new Error('CLASS_CLOSED');
    const now = new Date();
    const { attendanceStartsAt } = await tx.noShowSettings.findUniqueOrThrow({ where: { id: 1 },
      select: { attendanceStartsAt: true } });
    if (occurrence.cancelledAt || occurrence.endsAt > now || occurrence.startsAt < attendanceStartsAt) {
      throw new Error('CLOSURE_UNAVAILABLE');
    }
    const reservations = await tx.reservation.findMany({ where: { occurrenceId: id, cancelledAt: null, paymentPending: false },
      include: { allocations: activeAllocation, attendanceEvents: latestEvent } });
    const absent = reservations.filter(row => row.attendanceEvents[0]?.status !== 'PRESENT');
    if (absent.length) await tx.attendanceEvent.createMany({ data: absent.map(row => ({
      reservationId: row.id, allocationId: row.allocations[0]?.id, operatorId, source: 'CLOSE',
      status: 'NO_SHOW', recordedAt: now,
    })) });
    return closureView(await tx.classAttendanceClosure.create({ data: { occurrenceId: id, operatorId,
      operationKey: key, closedAt: now, present: reservations.length - absent.length, noShows: absent.length } }));
  }, txOptions);
}

function correct(db, context, id, body, key) {
  authorize(context, ['MANAGER']);
  fields(body, ['status', 'reason']);
  const { status, reason } = body;
  if (!['PRESENT', 'NO_SHOW'].includes(status) || typeof reason !== 'string' || !reason.trim() || reason.length > 500) {
    throw new Error('INVALID_REQUEST');
  }
  return db.$transaction(async tx => {
    const reservation = await tx.reservation.findUnique({ where: { id }, select: { memberId: true } });
    if (!reservation) throw new Error('NOT_FOUND');
    await lockMember(tx, reservation.memberId);
    await lockSchedule(tx);
    if (!await lockOperator(tx, context)) throw new Error('ACCESS_DENIED');
    const operatorId = context.accountId;
    const previous = await tx.attendanceEvent.findUnique({
      where: { operatorId_operationKey: { operatorId, operationKey: key } },
    });
    if (previous) {
      if (previous.source !== 'CORRECTION' || previous.reservationId !== id ||
          previous.status !== status || previous.reason !== reason.trim()) throw new Error('KEY_CONFLICT');
      return eventView(previous);
    }
    const current = await tx.reservation.findUniqueOrThrow({ where: { id }, include: {
      occurrence: { include: { attendanceClosure: true } }, allocations: activeAllocation,
    } });
    if (current.cancelledAt || current.paymentPending || !current.occurrence.attendanceClosure) throw new Error('CLOSURE_UNAVAILABLE');
    return eventView(await tx.attendanceEvent.create({ data: { reservationId: id,
      allocationId: current.allocations[0]?.id, operatorId, operationKey: key, source: 'CORRECTION',
      status, reason: reason.trim(), recordedAt: new Date() } }));
  }, txOptions);
}

function roster(db, context, id) {
  authorize(context, [...staff, 'INSTRUCTOR']);
  return db.$transaction(async tx => {
    if (!await lockOperator(tx, context)) throw new Error('ACCESS_DENIED');
    const occurrence = await classForOperator(tx, context, id);
    const closure = await tx.classAttendanceClosure.findUnique({ where: { occurrenceId: id } });
    const namesVisible = ['INSTRUCTOR', 'RECEPTIONIST'].includes(context.activeRole);
    const rows = await tx.reservation.findMany({ where: { occurrenceId: id, cancelledAt: null, paymentPending: false },
      orderBy: { id: 'asc' }, include: {
        attendanceEvents: latestEvent, member: namesVisible && { select: { firstName: true, lastName: true } },
      } });
    return { occurrenceId: occurrence.id, closedAt: closure?.closedAt ?? null, reservations: rows.map(row => ({
      reservationId: row.id, memberId: row.memberId, status: row.attendanceEvents[0]?.status ?? null,
      ...(namesVisible ? row.member : {}),
    })) };
  }, { isolationLevel: 'RepeatableRead' });
}

export function attendanceRoutes(app, db, authenticated, csrf, secret) {
  const route = (run, { write = false } = {}) => async (request, response) => {
    try {
      const id = request.params.id;
      const key = request.get('Idempotency-Key');
      if (Object.keys(request.query).length || (id && !isUuid(id)) || (write && !isUuid(key))) {
        throw new Error('INVALID_REQUEST');
      }
      response.json(await run(response.locals.context, id?.toLowerCase(), request.body, key?.toLowerCase()));
    } catch (error) {
      const code = error.code === 'P2002' ? 'KEY_CONFLICT' : error.message;
      const statuses = { INVALID_REQUEST: 400, INVALID_QR: 400, ACCESS_DENIED: 403, NOT_FOUND: 404,
        CHECK_IN_UNAVAILABLE: 409, ALREADY_CHECKED_IN: 409, CLASS_CLOSED: 409, CLOSURE_UNAVAILABLE: 409, KEY_CONFLICT: 409,
        INELIGIBLE: 422, MEMBER_REQUIRED: 422 };
      if (!Object.hasOwn(statuses, code)) throw error;
      response.status(statuses[code]).json({ code });
    }
  };
  const mutation = run => route(run, { write: true });
  app.get('/api/me/qr-card', authenticated, route(context => issueCard(db, context, secret)));
  app.get('/api/classes/:id/attendance', authenticated, route((context, id) => roster(db, context, id)));
  app.post('/api/classes/:id/check-ins', authenticated, csrf, mutation((...args) => checkIn(db, ...args, secret)));
  app.post('/api/classes/:id/attendance/close', authenticated, csrf, mutation((...args) => closeClass(db, ...args)));
  app.post('/api/reservations/:id/attendance', authenticated, csrf, mutation((...args) => correct(db, ...args)));
  app.get('/api/settings/no-show', authenticated, route(context => noShowSettings(db, context, null)));
  app.put('/api/settings/no-show', authenticated, csrf,
    mutation((context, _id, body, key) => noShowSettings(db, context, body, key)));
}
