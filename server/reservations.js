import { attendanceHistory } from './class-timing.js';
import { advanceBookingBlocked } from './no-shows.js';
import { completeOffer, verifyWaitlistPlace } from './waitlist.js';
import { lockSchedule } from './schedule-lock.js';
import { cancelSingleSession, collectSingleSession, paymentOccurrenceVersion, paymentOfferVersion,
  paymentRequestVersion, singleSessionQuote, singleSessionTerms } from './single-session.js';
import { createHmac, randomUUID } from 'node:crypto';
import { hashToken, lockOperator, permits } from './authorization.js';
import { consumeSession, lockCreditPortfolio, refundSession } from './session-credits.js';
import { eligibleSubscriptions, refundable, selectEligibleSubscription } from './subscription-selection.js';
import { isUuid, listSubscriptions, lockMember, portfolio, requireMember, studioDate } from './subscriptions.js';

const roles = ['MEMBER', 'RECEPTIONIST', 'MANAGER'];

function operationId(operatorId, key) {
  const hex = hashToken('reservation:' + operatorId + ':' + key);
  return [hex.slice(0, 8), hex.slice(8, 12), '8' + hex.slice(13, 16),
    'a' + hex.slice(17, 20), hex.slice(20, 32)].join('-');
}

function uuid(value) {
  if (!isUuid(value)) throw new Error('INVALID_REQUEST');
  return value.toLowerCase();
}

function fields(body, allowed) {
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).some(name => !allowed.includes(name))) throw new Error('INVALID_REQUEST');
  return body;
}

function view(row, use) {
  return { id: row.id, occurrenceId: row.occurrenceId, memberId: row.memberId,
    subscriptionId: use?.subscriptionId ?? null,
    ...(row.singleSession ? { singleSession: { planId: row.singleSession.planId,
      price: row.singleSession.price.toFixed(2), currency: row.singleSession.currency } } : {}),
    createdAt: row.createdAt, cancelledAt: row.cancelledAt, ...(row.paymentPending ? { paymentPending: true } : {}) };
}

const activeAllocation = { where: { endedAt: null }, include: { use: true } };
const originalAllocation = { orderBy: { startedAt: 'asc' }, take: 1, include: { use: true } };


function book(db, context, occurrenceId, body, operationKey, offerId = null) {
  if (!permits(context, roles)) throw new Error('ACCESS_DENIED');
  fields(body, ['memberId', 'selectedId', 'singleSessionPlanId']);
  const memberId = body.memberId === undefined ? context.accountId : uuid(body.memberId);
  if (context.activeRole !== 'MEMBER' && body.memberId === undefined) throw new Error('INVALID_REQUEST');
  if (context.activeRole === 'MEMBER' && memberId !== context.accountId) throw new Error('ACCESS_DENIED');
  const requestedId = body.selectedId === undefined ? null : uuid(body.selectedId);
  const singleSessionPlanId = body.singleSessionPlanId === undefined ? null : uuid(body.singleSessionPlanId);
  if (requestedId && singleSessionPlanId) throw new Error('INVALID_REQUEST');
  const id = operationId(context.accountId, operationKey);
  return db.$transaction(async tx => {
    const policy = await lockCreditPortfolio(tx, context, memberId, id);
    if (singleSessionPlanId) await tx.$queryRaw`SELECT id FROM "SubscriptionPlan" WHERE id = ${singleSessionPlanId}::uuid FOR UPDATE`;
    await lockSchedule(tx);
    if (!await lockOperator(tx, context)) throw new Error('ACCESS_DENIED');
    const previous = await tx.reservation.findUnique({
      where: { createdById_operationKey: { createdById: context.accountId, operationKey } },
      include: { allocations: originalAllocation, singleSession: true, waitlistEntry: { select: { id: true } } },
    });
    if (previous) {
      if (previous.memberId !== memberId || previous.occurrenceId !== occurrenceId ||
          previous.requestedId !== requestedId || (previous.singleSession?.planId ?? null) !== singleSessionPlanId ||
          (previous.waitlistEntry?.id ?? previous.pendingOfferId ?? null) !== offerId) throw new Error('KEY_CONFLICT');
      return view({ ...previous, cancelledAt: null }, previous.allocations[0]?.use);
    }

    const occurrence = await tx.classOccurrence.findUnique({ where: { id: occurrenceId } });
    if (!occurrence) throw new Error('NOT_FOUND');
    if (occurrence.cancelledAt || occurrence.startsAt <= new Date()) throw new Error('CLASS_UNAVAILABLE');
    const active = { cancelledAt: null, paymentPending: false };
    const instant = new Date();
    if (!offerId && await advanceBookingBlocked(tx, memberId, instant)) throw new Error('ADVANCE_BOOKING_RESTRICTED');
    const offer = await verifyWaitlistPlace(tx, occurrence, memberId, offerId, instant, policy);
    if (await tx.reservation.findFirst({ where: { ...active, memberId, occurrence: {
      startsAt: { lt: occurrence.endsAt }, endsAt: { gt: occurrence.startsAt },
    } } })) throw new Error('RESERVATION_CONFLICT');

    const allocationId = randomUUID();
    const purchase = singleSessionPlanId ? await singleSessionTerms(tx, singleSessionPlanId, occurrence) : null;
    const use = purchase ? null : await consumeSession(tx, context, { id, reservationId: allocationId,
      memberId, selectedId: requestedId, classStart: occurrence.startsAt, serviceId: occurrence.serviceId,
      durationMinutes: occurrence.durationMinutes });
    const now = new Date();
    if (occurrence.startsAt <= now || (offer && offer.expiresAt <= now)) throw new Error('OFFER_UNAVAILABLE');
    const row = await tx.reservation.create({ data: {
      occurrenceId, memberId, createdById: context.accountId, operationKey, requestedId, createdAt: now,
      paymentPending: !!purchase, pendingOfferId: purchase ? offer?.id : null,
      ...(use ? { allocations: { create: { id: allocationId, useId: use.id, startedAt: now } } }
        : { singleSession: { create: purchase } }),
    }, include: { singleSession: true } });
    if (!purchase) await completeOffer(tx, offer, occurrence, row.id, now);
    return view(row, use);
  }, { isolationLevel: 'ReadCommitted' });
}

async function confirmWaitlist(db, context, offerId, body, operationKey) {
  if (!permits(context, ['MEMBER'])) throw new Error('ACCESS_DENIED');
  fields(body, ['selectedId', 'singleSessionPlanId']);
  const offer = await db.waitlistEntry.findFirst({ where: { id: offerId, memberId: context.accountId },
    select: { occurrenceId: true, selectedId: true, singleSessionPlanId: true } });
  if (!offer) throw new Error('NOT_FOUND');
  const chosen = Object.keys(body).length ? body : {
    ...(offer.selectedId ? { selectedId: offer.selectedId } : {}),
    ...(offer.singleSessionPlanId ? { singleSessionPlanId: offer.singleSessionPlanId } : {}),
  };
  return book(db, context, offer.occurrenceId, chosen, operationKey, offerId);
}

const cancellationRelations = { occurrence: true, allocations: activeAllocation, singleSession: true };

function cancellationQuote(row, now, secret) {
  const { occurrence, paymentPending, singleSession, allocations: [allocation] } = row;
  const eligible = refundable(occurrence.startsAt, now);
  const status = paymentPending ? 'PAYMENT_PENDING' : 'CONFIRMED';
  const effect = paymentPending ? 'CANCEL_REQUEST'
    : singleSession ? (eligible ? 'REFUND_DUE' : 'PAYMENT_RETAINED')
    : (eligible ? 'CREDIT_RESTORED' : 'CREDIT_RETAINED');
  const cancellationVersion = createHmac('sha256', secret).update(JSON.stringify([
    'reservation-cancellation', row.id, row.memberId, occurrence.id, row.cancelledAt, status, effect, eligible,
    occurrence.startsAt, occurrence.endsAt, occurrence.serviceId, occurrence.roomId, occurrence.cancelledAt,
    allocation?.id, allocation?.use.id, allocation?.use.subscriptionId,
    singleSession?.id, singleSession?.voidedAt, singleSession?.price.toFixed(2), singleSession?.currency,
  ])).digest('base64url');
  return { status, effect, cancellationVersion };
}

function previewCancellation(db, context, id, body, secret) {
  if (!permits(context, ['RECEPTIONIST'])) throw new Error('ACCESS_DENIED');
  const memberId = uuid(fields(body, ['memberId']).memberId);
  return db.$transaction(async tx => {
    if (!await lockOperator(tx, context)) throw new Error('ACCESS_DENIED');
    const row = await tx.reservation.findFirst({ where: { id, memberId }, include: cancellationRelations });
    if (!row) throw new Error('NOT_FOUND');
    const now = new Date();
    if (row.cancelledAt || row.occurrence.cancelledAt || row.occurrence.startsAt <= now) {
      throw new Error('CANCELLATION_STALE');
    }
    await requireMember(tx, memberId);
    return cancellationQuote(row, now, secret);
  }, { isolationLevel: 'RepeatableRead' });
}

function cancel(db, context, id, body, operationKey, secret) {
  if (!permits(context, roles)) throw new Error('ACCESS_DENIED');
  const reception = context.activeRole === 'RECEPTIONIST';
  fields(body, reception ? ['memberId', 'cancellationVersion'] : []);
  const memberId = reception ? uuid(body.memberId) : null;
  if (reception && (typeof body.cancellationVersion !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(body.cancellationVersion))) {
    throw new Error('INVALID_REQUEST');
  }
  return db.$transaction(async tx => {
    const target = await tx.reservation.findUnique({ where: { id }, select: { memberId: true } });
    if (!target || (context.activeRole === 'MEMBER' && target.memberId !== context.accountId)) {
      throw new Error('NOT_FOUND');
    }
    if (reception && target.memberId !== memberId) throw new Error('CANCELLATION_STALE');
    const creditOperationId = operationId(context.accountId, operationKey);
    await lockCreditPortfolio(tx, context, target.memberId, creditOperationId);
    await lockSchedule(tx);
    if (!await lockOperator(tx, context)) throw new Error('ACCESS_DENIED');
    const previous = await tx.reservation.findUnique({ where: {
      cancelledById_cancelKey: { cancelledById: context.accountId, cancelKey: operationKey },
    }, include: { singleSession: true, allocations: { orderBy: { startedAt: 'desc' }, take: 1, include: { use: true } } } });
    if (previous) {
      if (previous.id !== id) throw new Error('KEY_CONFLICT');
      return view(previous, previous.allocations[0]?.use);
    }
    const row = await tx.reservation.findUniqueOrThrow({ where: { id }, include: cancellationRelations });
    const cancelledAt = new Date();
    if (reception && (row.memberId !== memberId || row.cancelledAt || row.occurrence.cancelledAt ||
        row.occurrence.startsAt <= cancelledAt ||
        cancellationQuote(row, cancelledAt, secret).cancellationVersion !== body.cancellationVersion)) {
      throw new Error('CANCELLATION_STALE');
    }
    if (row.cancelledAt) throw new Error('ALREADY_CANCELLED');
    if (row.occurrence.startsAt <= cancelledAt) throw new Error('CLASS_UNAVAILABLE');
    const [allocation] = row.allocations;
    if (allocation) await refundSession(tx, context, { id: creditOperationId, reservationId: allocation.id,
      memberId: row.memberId, cancelledAt, scheduledStart: row.occurrence.startsAt });
    if (allocation) await tx.reservationAllocation.update({ where: { id: allocation.id }, data: { endedAt: cancelledAt } });
    const updated = await tx.reservation.update({ where: { id }, data: {
      cancelledAt, cancelledById: context.accountId, cancelKey: operationKey, cancellationOrigin: 'MEMBER', cancelledClassStart: row.occurrence.startsAt,
    } });
    if (row.singleSession && refundable(row.occurrence.startsAt, cancelledAt)) {
      await cancelSingleSession(tx, row.singleSession, cancelledAt);
    }
    return view({ ...updated, singleSession: row.singleSession }, allocation?.use);
  }, { isolationLevel: 'ReadCommitted' });
}

function bookingOptions(db, context, id, memberId, operatorRole) {
  if (!permits(context, [operatorRole])) throw new Error('ACCESS_DENIED');
  return db.$transaction(async tx => {
    if (!await lockOperator(tx, context)) throw new Error('ACCESS_DENIED');
    if (operatorRole === 'RECEPTIONIST') await requireMember(tx, memberId);
    const row = await tx.classOccurrence.findFirst({ where: { id, cancelledAt: null } });
    if (!row) throw new Error('NOT_FOUND');
    if (row.startsAt <= new Date()) throw new Error('CLASS_UNAVAILABLE');
    const { policy } = await tx.consumptionSettings.findUniqueOrThrow({ where: { id: 1 } });
    const purchases = await portfolio(tx, memberId, studioDate(row.startsAt));
    const subscriptions = eligibleSubscriptions(purchases, row.serviceId, policy, row.startsAt, row.durationMinutes)
      .map(({ id, planId, remaining }) => ({ id, planId, remaining }));
    const plans = await tx.subscriptionPlan.findMany({ where: { serviceId: row.serviceId, sessionLimit: 1 },
      include: { windows: true }, orderBy: [{ source: 'asc' }, { id: 'asc' }] });
    const singleSessions = [];
    for (const plan of plans) {
      try {
        const { planId, price, currency } = singleSessionQuote(plan, row);
        singleSessions.push({ planId, price: price.toFixed(2), currency });
      } catch (error) {
        if (error.message !== 'INELIGIBLE') throw error;
      }
    }
    return { subscriptions, automaticSubscriptionId: subscriptions[0]?.id ?? null, singleSessions };
  }, { isolationLevel: 'RepeatableRead' });
}

export function reservationRoutes(app, db, authenticated, csrf, authSecret) {
  function handler(status, run, read = false) {
    return async (req, res) => {
      try {
        res.status(status).json(await run(db, res.locals.context, req.params.id === undefined ? undefined : uuid(req.params.id), req.body,
          read ? undefined : uuid(req.get('Idempotency-Key'))));
      } catch (error) {
        const code = error.code === 'P2002' ? 'KEY_CONFLICT' : error.message;
        const statuses = { INVALID_REQUEST: 400, ACCESS_DENIED: 403, NOT_FOUND: 404,
          CLASS_UNAVAILABLE: 409, CLASS_FULL: 409, RESERVATION_CONFLICT: 409, KEY_CONFLICT: 409, PAYMENT_REQUEST_STALE: 409,
          ALREADY_CANCELLED: 409, CANCELLATION_STALE: 409, ADVANCE_BOOKING_RESTRICTED: 409, WAITLIST_PRIORITY: 409, OFFER_UNAVAILABLE: 409, INELIGIBLE: 422, PAYMENT_CONFIRMATION_REQUIRED: 422, MEMBER_REQUIRED: 422, SUBSCRIPTION_REPLACED: 422 };
        if (!Object.hasOwn(statuses, code)) throw error;
        res.status(statuses[code]).json({ code });
      }
    };
  }
  app.get('/api/classes/:id/reservations', authenticated, handler(200,
    (_db, context, id) => listClassReservations(db, context, id), true));
  app.get('/api/classes/:id/payment-requests', authenticated, handler(200, listPaymentRequests, true));
  app.get('/api/me/reservation-notices', authenticated, handler(200, listOwnNotices, true));
  app.get('/api/me/classes/:id/booking-options', authenticated, handler(200,
    (database, context, id) => bookingOptions(database, context, id, context.accountId, 'MEMBER'), true));
  app.post('/api/classes/:id/booking-options', authenticated, csrf, handler(200, (database, context, id, body) => {
    if (!permits(context, ['RECEPTIONIST'])) throw new Error('ACCESS_DENIED');
    const { memberId } = fields(body, ['memberId']);
    return bookingOptions(database, context, id, uuid(memberId), 'RECEPTIONIST');
  }, true));
  app.get('/api/me/reservations', authenticated, handler(200,
    (_db, context) => listOwnReservations(db, context), true));
  app.post('/api/classes/:id/reservations', authenticated, csrf, handler(201, book));
  app.post('/api/reservations/:id/single-session/collections', authenticated, csrf,
    handler(201, (database, context, id, body, key) =>
      collectSingleSession(database, context, id, key, fields(body, ['evidence', 'amount', 'memberId', 'requestVersion']))));
  app.post('/api/reservations/:id/cancel/preview', authenticated, csrf, handler(200,
    (database, context, id, body) => previewCancellation(database, context, id, body, authSecret), true));
  app.post('/api/reservations/:id/cancel', authenticated, csrf, handler(200,
    (database, context, id, body, key) => cancel(database, context, id, body, key, authSecret)));
  app.post('/api/waitlist/:id/confirm', authenticated, csrf, handler(201, confirmWaitlist));
}

export function reservationSelection(ids) {
  if (ids === undefined || ids === null) return null;
  if (!Array.isArray(ids) || ids.length > 1000) throw new Error('INVALID_REQUEST');
  const selected = ids.map(uuid).sort();
  if (new Set(selected).size !== selected.length) throw new Error('INVALID_REQUEST');
  return selected;
}

export async function activeBookingsForGrant(tx, subscriptionId) {
  return tx.reservationAllocation.findMany({
    where: { endedAt: null, use: { subscriptionId }, reservation: { cancelledAt: null } },
    include: { use: true, attendanceEvents: attendanceHistory, reservation: { include: { occurrence: true } } },
    orderBy: { reservationId: 'asc' },
  });
}

export async function refundBookingCredit(tx, allocation, operatorId, cancelledAt) {
  const { use } = allocation;
  return tx.sessionCreditEntry.create({ data: {
    id: randomUUID(), reservationId: use.reservationId, kind: 'REFUND', originalKind: 'USE',
    reversalOfId: use.id, subscriptionId: use.subscriptionId, serviceId: use.serviceId,
    classStart: use.classStart, cancelledAt, createdById: operatorId,
  } });
}

export async function applyConversionBookings(tx, context, quote, target, conversionId, confirmedAt) {
  await applyBookingCancellations(tx, context.accountId, quote.reservationsToCancel ?? [], confirmedAt, 'CONVERSION');
  for (const item of quote.reservationsToTransfer ?? []) {
    const row = await tx.reservationAllocation.findUniqueOrThrow({ where: { id: item.allocationId },
      include: { use: true } });
    await tx.reservationAllocation.update({ where: { id: row.id },
      data: { transferId: conversionId, endedAt: confirmedAt } });
    const id = randomUUID();
    const use = await tx.sessionCreditEntry.create({ data: {
      id: randomUUID(), reservationId: id, kind: 'USE', serviceId: row.use.serviceId,
      subscriptionId: target.id, classStart: new Date(item.startsAt), createdById: context.accountId,
    } });
    await tx.reservationAllocation.create({ data: {
      id, reservationId: row.reservationId, previousId: row.id, useId: use.id, startedAt: confirmedAt,
    } });
  }
}

export function conversionBookings(bookings, destination, selection, instant) {
  const details = bookings.filter(({ reservation }) => reservation.occurrence.startsAt > instant)
    .map(({ id, reservation, use }) => {
      const cls = reservation.occurrence;
      const date = studioDate(cls.startsAt);
      const frozen = destination.freezes.some(f => f.startDate <= date && date < f.endExclusive);
      const state = date < destination.startDate || date >= destination.effectiveExpiry || frozen ? 'FROZEN' : 'ACTIVE';
      let eligible = true;
      try {
        selectEligibleSubscription([{ ...destination, state }], cls.serviceId, 'UNLIMITED_FIRST',
          null, cls.startsAt, cls.durationMinutes);
      } catch (error) {
        if (error.message !== 'INELIGIBLE') throw error;
        eligible = false;
      }
      return { reservationId: reservation.id, occurrenceId: cls.id, allocationId: id, useId: use.id,
        startsAt: cls.startsAt.toISOString(), durationMinutes: cls.durationMinutes,
        required: !refundable(cls.startsAt, instant), eligible };
    });
  const eligible = details.filter(row => row.eligible);
  const required = details.filter(row => row.required);
  if (required.some(row => !row.eligible) || required.length > destination.remaining) {
    throw new Error('MANDATORY_RESERVATION_INCOMPATIBLE');
  }
  if (selection === null && eligible.length > destination.remaining) {
    const error = new Error('RESERVATION_SELECTION_REQUIRED');
    error.reservations = details.map(({ reservationId, occurrenceId, startsAt, durationMinutes, required, eligible }) =>
      ({ reservationId, occurrenceId, startsAt, durationMinutes, required, eligible }));
    throw error;
  }
  const transfer = selection === null ? eligible : eligible.filter(row => selection.includes(row.reservationId));
  if (selection !== null && transfer.length !== selection.length) throw new Error('INVALID_RESERVATION_SELECTION');
  if (transfer.length > destination.remaining || required.some(row => !transfer.includes(row))) {
    throw new Error('MANDATORY_RESERVATION_INCOMPATIBLE');
  }
  return { transfer, cancel: details.filter(row => !transfer.includes(row)) };
}


export async function applyBookingCancellations(tx, operatorId, items, cancelledAt, cancellationOrigin) {
  for (const item of items) {
    const row = await tx.reservationAllocation.findUniqueOrThrow({ where: { id: item.allocationId },
      include: { use: true, reservation: { include: { occurrence: true } } } });
    if (item.creditRestored) await refundBookingCredit(tx, row, operatorId, cancelledAt);
    await tx.reservationAllocation.update({ where: { id: row.id }, data: { endedAt: cancelledAt } });
    await tx.reservation.update({ where: { id: row.reservationId }, data: {
      cancelledAt, cancelledById: operatorId, cancelKey: randomUUID(), cancellationOrigin, cancelledClassStart: row.reservation.occurrence.startsAt,
    } });
  }
}

export async function cancelStudioClass(db, context, occurrenceId) {
  if (!permits(context, ['MANAGER'])) throw new Error('ACCESS_DENIED');
  return db.$transaction(async tx => {
    const where = { occurrenceId, cancelledAt: null };
    const owners = await tx.reservation.findMany({ where, select: { memberId: true },
      distinct: ['memberId'], orderBy: { memberId: 'asc' } });
    for (const { memberId } of owners) await lockMember(tx, memberId);
    await lockSchedule(tx);
    if (!await lockOperator(tx, context)) throw new Error('ACCESS_DENIED');
    const row = await tx.classOccurrence.findUnique({ where: { id: occurrenceId } });
    if (!row) throw new Error('NOT_FOUND');
    if (row.cancelledAt) return row;
    const cancelledAt = new Date();
    if (row.startsAt <= cancelledAt) throw new Error('CLASS_STARTED');
    const bookings = await tx.reservation.findMany({ where, include: { allocations: activeAllocation, singleSession: true } });
    const locked = new Set(owners.map(owner => owner.memberId));
    if (bookings.some(b => !locked.has(b.memberId))) throw new Error('RESERVATION_CONFLICT');
    await tx.classRevision.create({ data: { occurrenceId, operatorId: context.accountId,
      recordedAt: cancelledAt, before: JSON.parse(JSON.stringify(row)) } });
    const result = await tx.classOccurrence.update({ where: { id: occurrenceId },
      data: { cancelledAt, exception: !!row.seriesId } });
    await applyBookingCancellations(tx, context.accountId,
      bookings.filter(b => !b.singleSession).map(b => ({ allocationId: b.allocations[0].id, creditRestored: true })),
      cancelledAt, 'STUDIO');
    for (const booking of bookings.filter(b => b.singleSession)) {
      await tx.reservation.update({ where: { id: booking.id }, data: {
        cancelledAt, cancelledById: context.accountId, cancelKey: randomUUID(), cancellationOrigin: 'STUDIO', cancelledClassStart: row.startsAt,
      } });
      await cancelSingleSession(tx, booking.singleSession, cancelledAt);
    }
    return result;
  }, { isolationLevel: 'ReadCommitted' });
}

export async function listClassReservations(db, context, occurrenceId) {
  if (!permits(context, ['MANAGER', 'RECEPTIONIST', 'INSTRUCTOR'])) throw new Error('ACCESS_DENIED');
  return db.$transaction(async tx => {
    if (!await lockOperator(tx, context)) throw new Error('ACCESS_DENIED');
    const occurrence = await tx.classOccurrence.findFirst({ where: { id: occurrenceId,
      ...(context.activeRole === 'INSTRUCTOR' ? { instructorId: context.accountId } : {}) },
    });
    if (!occurrence) throw new Error('NOT_FOUND');
    const reservations = await tx.reservation.findMany({ where: { occurrenceId, cancelledAt: null, paymentPending: false },
      select: { id: true, memberId: true,
        ...(context.activeRole === 'MANAGER' ? { member: { select: { email: true } } } : {}) },
      orderBy: { createdAt: 'asc' } });
    return { occurrenceId, reservations: reservations.map(({ member, ...reservation }) => ({
      ...reservation,
      ...(context.activeRole === 'MANAGER' ? { memberEmail: member.email } : {}),
    })) };
  }, { isolationLevel: 'RepeatableRead' });
}

function listPaymentRequests(db, context, occurrenceId) {
  if (!permits(context, ['RECEPTIONIST', 'MANAGER'])) throw new Error('ACCESS_DENIED');
  return db.$transaction(async tx => {
    if (!await lockOperator(tx, context)) throw new Error('ACCESS_DENIED');
    const occurrence = await tx.classOccurrence.findUnique({ where: { id: occurrenceId },
      include: paymentOccurrenceVersion });
    if (!occurrence) throw new Error('NOT_FOUND');
    const now = new Date();
    if (occurrence.cancelledAt || occurrence.startsAt <= now) return { requests: [] };
    const rows = await tx.reservation.findMany({ where: { occurrenceId, paymentPending: true, cancelledAt: null,
      OR: [{ pendingOfferId: null }, { pendingOffer: { status: 'OFFERED', expiresAt: { gt: now } } }] },
      include: { singleSession: true, pendingOffer: paymentOfferVersion },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    return { requests: rows.map(row => ({ ...view(row, null), ...(row.singleSession
      ? { requestVersion: paymentRequestVersion(row, row.singleSession, occurrence) } : {}) })) };
  }, { isolationLevel: 'RepeatableRead' });
}

async function listOwnNotices(db, context) {
  if (!permits(context, ['MEMBER'])) throw new Error('ACCESS_DENIED');
  return db.$transaction(async tx => {
    if (!await lockOperator(tx, context)) throw new Error('ACCESS_DENIED');
    const rows = await tx.bookingScheduleNotice.findMany({ where: { reservation: { memberId: context.accountId } },
      orderBy: [{ revision: { recordedAt: 'desc' } }, { revisionId: 'asc' }, { reservationId: 'asc' }],
      include: { revision: { select: { occurrenceId: true, recordedAt: true } } } });
    return { notices: rows.map(({ revision, ...row }) => ({ ...row, ...revision })) };
  }, { isolationLevel: 'RepeatableRead' });
}

export async function listOwnReservations(db, context) {
  if (!permits(context, ['MEMBER'])) throw new Error('ACCESS_DENIED');
  return db.$transaction(async tx => {
    if (!await lockOperator(tx, context)) throw new Error('ACCESS_DENIED');
    const rows = await tx.reservation.findMany({ where: { memberId: context.accountId },
      include: { occurrence: true, singleSession: true,
        allocations: { orderBy: { startedAt: 'desc' }, take: 1, include: { use: true } },
        attendanceEvents: { orderBy: { sequence: 'desc' }, take: 1, select: { status: true } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }] });
    return { reservations: rows.map(row => ({ ...view(row, row.allocations[0]?.use),
      serviceId: row.occurrence.serviceId, startsAt: row.occurrence.startsAt, durationMinutes: row.occurrence.durationMinutes,
      attendanceStatus: row.cancelledAt || row.paymentPending ? null : row.attendanceEvents[0]?.status ?? null })) };
  }, { isolationLevel: 'RepeatableRead' });
}

export async function validateBookingChanges(tx, row, proposed) {
  const bookings = await tx.reservation.findMany({ where: { occurrenceId: row.id, cancelledAt: null, paymentPending: false },
    include: { allocations: activeAllocation, singleSession: { include: { plan: { select: { type: true } } } },
      attendanceEvents: { orderBy: { sequence: 'desc' }, take: 1, select: { status: true } } } });
  if (proposed.capacity < bookings.length) throw new Error('RESERVATION_CONFLICT');
  if (!bookings.length || (proposed.serviceId === row.serviceId && +proposed.startsAt === +row.startsAt &&
      proposed.durationMinutes === row.durationMinutes)) return bookings.length;
  if (proposed.serviceId !== row.serviceId || bookings.some(booking => booking.attendanceEvents[0]?.status === 'PRESENT')) {
    throw new Error('RESERVATION_CONFLICT');
  }
  const date = studioDate(proposed.startsAt);
  for (const booking of bookings) {
    if (await tx.reservation.findFirst({ where: { id: { not: booking.id }, cancelledAt: null,
      memberId: booking.memberId, paymentPending: false, occurrence: {
        startsAt: { lt: proposed.endsAt }, endsAt: { gt: proposed.startsAt },
      } } })) throw new Error('RESERVATION_CONFLICT');
    const purchase = booking.singleSession;
    const subscriptionId = booking.allocations[0]?.use.subscriptionId;
    const [grant] = purchase ? [{ id: purchase.id, serviceId: row.serviceId, planType: purchase.plan.type,
      offPeakWindows: purchase.windows, state: 'ACTIVE' }]
      : await listSubscriptions(tx, booking.memberId, date, subscriptionId);
    if (!grant) throw new Error('RESERVATION_CONFLICT');
    try {
      // The reservation already owns this credit. Recheck the grant and class without taking a second credit.
      selectEligibleSubscription([{ ...grant, remaining: 1 }], proposed.serviceId,
        'PACKAGE_FIRST', grant.id, proposed.startsAt, proposed.durationMinutes);
    } catch (error) {
      if (error.message !== 'INELIGIBLE') throw error;
      throw new Error('RESERVATION_CONFLICT', { cause: error });
    }
  }
  return bookings.length;
}
