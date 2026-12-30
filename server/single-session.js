import { createHash } from 'node:crypto';
import { advanceBookingBlocked } from './no-shows.js';
import { lockSchedule } from './schedule-lock.js';
import { lockSettings } from './consumption-settings.js';
import { completeOffer, verifyWaitlistPlace } from './waitlist.js';
import { lockOperator, permits } from './authorization.js';
import { checkReferences, lockReferences, refundDue } from './collections.js';
import { selectEligibleSubscription } from './subscription-selection.js';
import { lockMember, requireMember } from './subscriptions.js';

export function singleSessionQuote(plan, occurrence) {
  if (!plan?.source || plan.sessionLimit !== 1 || !['PACKAGE', 'OFF_PEAK'].includes(plan.type) ||
      !plan.price?.isFinite() || !plan.price.gt(0) || plan.price.decimalPlaces() > 2 ||
      !/^[A-Z]{3}$/.test(plan.currency)) throw new Error('INELIGIBLE');
  const windows = plan.windows.map(({ weekday, startMinute, endMinute }) => ({ weekday, startMinute, endMinute }));
  selectEligibleSubscription([{ id: plan.id, serviceId: plan.serviceId, planType: plan.type,
    state: 'ACTIVE', remaining: 1, offPeakWindows: windows }], occurrence.serviceId,
  'PACKAGE_FIRST', plan.id, occurrence.startsAt, occurrence.durationMinutes);
  return { planId: plan.id, price: plan.price, currency: plan.currency, windows };
}

export async function singleSessionTerms(tx, planId, occurrence) {
  const plan = await tx.subscriptionPlan.findUnique({ where: { id: planId }, include: { windows: true } });
  return singleSessionQuote(plan, occurrence);
}

export async function cancelSingleSession(tx, purchase, cancelledAt) {
  const payment = await tx.financialEntry.findUnique({ where: { singleSessionId_kind: {
    singleSessionId: purchase.id, kind: 'COLLECTION',
  } } });
  if (!payment) {
    await tx.singleSessionPurchase.update({ where: { id: purchase.id }, data: { voidedAt: cancelledAt } });
    return;
  }
  await tx.refundObligation.create({ data: {
    singleSessionId: purchase.id, amount: purchase.price, currency: purchase.currency,
    confirmedAt: cancelledAt, dueDate: new Date(refundDue(cancelledAt)),
  } });
}

export const paymentOccurrenceVersion = { _count: { select: { revisions: true } } };
export const paymentOfferVersion = { select: { id: true, status: true, offeredAt: true, expiresAt: true } };

export function paymentRequestVersion(reservation, purchase, occurrence) {
  const offer = reservation.pendingOffer;
  const snapshot = [
    reservation.id, reservation.memberId, reservation.occurrenceId, reservation.paymentPending, reservation.cancelledAt,
    purchase.id, purchase.planId, purchase.price.toFixed(2), purchase.currency, purchase.voidedAt,
    occurrence._count.revisions, occurrence.roomId, occurrence.instructorId, occurrence.serviceId,
    occurrence.startsAt, occurrence.endsAt, occurrence.durationMinutes, occurrence.capacity, occurrence.cancelledAt,
    offer && [offer.id, offer.status, offer.offeredAt, offer.expiresAt],
  ];
  return createHash('sha256').update(JSON.stringify(snapshot)).digest('base64url');
}

export async function collectSingleSession(db, context, reservationId, operationKey, body) {
  if (!permits(context, ['RECEPTIONIST', 'MANAGER'])) throw new Error('ACCESS_DENIED');
  const manager = context.activeRole === 'MANAGER';
  const allowedFields = manager ? ['evidence', 'amount', 'memberId', 'requestVersion'] : ['evidence', 'amount'];
  if (Object.keys(body).some(key => !allowedFields.includes(key)) ||
      (manager && (typeof body.memberId !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(body.memberId) ||
        typeof body.requestVersion !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(body.requestVersion))) ||
      (body.evidence !== undefined && (typeof body.evidence !== 'string' || !body.evidence.trim()))) {
    throw new Error('INVALID_REQUEST');
  }
  const evidence = body.evidence?.trim() ?? null;
  return db.$transaction(async tx => {
    const purchase = await tx.singleSessionPurchase.findUnique({ where: { reservationId }, include: { reservation: true } });
    if (!purchase) throw new Error('NOT_FOUND');
    const op = { operationKey, evidence };
    await lockReferences(tx, op);
    const memberId = purchase.reservation.memberId;
    await lockMember(tx, memberId);
    const { policy } = await lockSettings(tx);
    await lockSchedule(tx);
    if (!await lockOperator(tx, context)) throw new Error('ACCESS_DENIED');
    if (!manager) await requireMember(tx, memberId);
    if (!manager && body.amount !== undefined && body.amount !== purchase.price.toFixed(2)) throw new Error('PAYMENT_CONFIRMATION_REQUIRED');
    const where = { operatorId_operationKey: { operatorId: context.accountId, operationKey } };
    let entry = await tx.financialEntry.findUnique({ where });
    if (entry && (entry.singleSessionId !== purchase.id || entry.kind !== 'COLLECTION' ||
        entry.evidence !== evidence || (manager && (memberId !== body.memberId ||
          entry.paymentRequestVersion !== body.requestVersion ||
          (body.amount !== undefined && body.amount !== entry.amount.toFixed(2)))))) throw new Error('KEY_CONFLICT');
    if (!entry) {
      const current = await tx.singleSessionPurchase.findUniqueOrThrow({ where: { id: purchase.id },
        include: { plan: { select: { serviceId: true, type: true } }, reservation: { include: {
          occurrence: manager ? { include: paymentOccurrenceVersion } : true,
          ...(manager ? { pendingOffer: paymentOfferVersion } : {}),
        } } } });
      const now = new Date();
      const { reservation, plan } = current;
      const { occurrence, paymentPending, pendingOfferId, pendingOffer } = reservation;
      if (manager) {
        if (reservation.memberId !== memberId || reservation.memberId !== body.memberId || !paymentPending ||
            current.voidedAt || reservation.cancelledAt || occurrence.cancelledAt || occurrence.startsAt <= now ||
            (pendingOfferId && (pendingOffer?.status !== 'OFFERED' || !pendingOffer.expiresAt || pendingOffer.expiresAt <= now)) ||
            paymentRequestVersion(reservation, current, occurrence) !== body.requestVersion) {
          throw new Error('PAYMENT_REQUEST_STALE');
        }
        await requireMember(tx, memberId);
        if (body.amount !== undefined && body.amount !== current.price.toFixed(2)) throw new Error('PAYMENT_CONFIRMATION_REQUIRED');
      }
      if (current.voidedAt) throw new Error('CLASS_UNAVAILABLE');
      await checkReferences(tx, op);
      if (await tx.subscriptionConversion.findUnique({ where }) || await tx.financialAdjustment.findUnique({ where })) {
        throw new Error('KEY_CONFLICT');
      }
      let offer = null;
      if (paymentPending) {
        if (reservation.cancelledAt || occurrence.cancelledAt || occurrence.startsAt <= now) throw new Error('CLASS_UNAVAILABLE');
        if (!pendingOfferId && await advanceBookingBlocked(tx, memberId, now)) throw new Error('ADVANCE_BOOKING_RESTRICTED');
        offer = await verifyWaitlistPlace(tx, occurrence, memberId, pendingOfferId, now, policy);
        if (await tx.reservation.findFirst({ where: { memberId, paymentPending: false, cancelledAt: null, occurrence: {
          startsAt: { lt: occurrence.endsAt }, endsAt: { gt: occurrence.startsAt },
        } }, select: { id: true } })) throw new Error('RESERVATION_CONFLICT');
        selectEligibleSubscription([{ id: current.id, serviceId: plan.serviceId, planType: plan.type,
          state: 'ACTIVE', remaining: 1, offPeakWindows: current.windows }], occurrence.serviceId,
          'PACKAGE_FIRST', current.id, occurrence.startsAt, occurrence.durationMinutes);
      }
      entry = await tx.financialEntry.create({ data: {
        operatorId: context.accountId, operationKey, singleSessionId: current.id,
        kind: 'COLLECTION', amount: current.price, currency: current.currency,
        occurredAt: now, recordedAt: now, evidence,
        ...(manager ? { paymentRequestVersion: body.requestVersion } : {}),
      } });
      if (paymentPending) {
        await tx.reservation.update({ where: { id: reservationId }, data: { paymentPending: false } });
        await completeOffer(tx, offer, occurrence, reservationId, now);
      }
    }
    return { reservationId, entryId: entry.id, amount: entry.amount.toFixed(2), currency: entry.currency,
      occurredAt: entry.occurredAt };
  }, { isolationLevel: 'ReadCommitted' });
}
