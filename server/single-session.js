import { lockOperator, permits } from './authorization.js';
import { checkReferences, lockReferences, refundDue } from './collections.js';
import { selectEligibleSubscription } from './subscription-selection.js';
import { lockMember, requireMember } from './subscriptions.js';

export async function singleSessionTerms(tx, planId, occurrence) {
  const plan = await tx.subscriptionPlan.findUnique({ where: { id: planId }, include: { windows: true } });
  if (!plan?.source || plan.sessionLimit !== 1 || !['PACKAGE', 'OFF_PEAK'].includes(plan.type) ||
      !plan.price?.isFinite() || !plan.price.gt(0) || plan.price.decimalPlaces() > 2 ||
      !/^[A-Z]{3}$/.test(plan.currency)) throw new Error('INELIGIBLE');
  const windows = plan.windows.map(({ weekday, startMinute, endMinute }) => ({ weekday, startMinute, endMinute }));
  selectEligibleSubscription([{ id: plan.id, serviceId: plan.serviceId, planType: plan.type,
    state: 'ACTIVE', remaining: 1, offPeakWindows: windows }], occurrence.serviceId,
  'PACKAGE_FIRST', plan.id, occurrence.startsAt, occurrence.durationMinutes);
  return { planId, price: plan.price, currency: plan.currency, windows };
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

export async function collectSingleSession(db, context, reservationId, operationKey, body) {
  if (!permits(context, ['RECEPTIONIST', 'MANAGER'])) throw new Error('ACCESS_DENIED');
  if (Object.keys(body).some(key => key !== 'evidence') ||
      (body.evidence !== undefined && (typeof body.evidence !== 'string' || !body.evidence.trim()))) {
    throw new Error('INVALID_REQUEST');
  }
  const evidence = body.evidence?.trim() ?? null;
  return db.$transaction(async tx => {
    const purchase = await tx.singleSessionPurchase.findUnique({ where: { reservationId }, include: { reservation: true } });
    if (!purchase) throw new Error('NOT_FOUND');
    const op = { operationKey, evidence };
    await lockReferences(tx, op);
    await lockMember(tx, purchase.reservation.memberId);
    if (!await lockOperator(tx, context)) throw new Error('ACCESS_DENIED');
    await requireMember(tx, purchase.reservation.memberId);
    const where = { operatorId_operationKey: { operatorId: context.accountId, operationKey } };
    let entry = await tx.financialEntry.findUnique({ where });
    if (entry && (entry.singleSessionId !== purchase.id || entry.kind !== 'COLLECTION' ||
        entry.evidence !== evidence)) throw new Error('KEY_CONFLICT');
    if (!entry) {
      const current = await tx.singleSessionPurchase.findUniqueOrThrow({ where: { id: purchase.id } });
      if (current.voidedAt) throw new Error('CLASS_UNAVAILABLE');
      await checkReferences(tx, op);
      if (await tx.subscriptionConversion.findUnique({ where }) || await tx.financialAdjustment.findUnique({ where })) {
        throw new Error('KEY_CONFLICT');
      }
      const now = new Date();
      entry = await tx.financialEntry.create({ data: {
        operatorId: context.accountId, operationKey, singleSessionId: current.id,
        kind: 'COLLECTION', amount: current.price, currency: current.currency,
        occurredAt: now, recordedAt: now, evidence,
      } });
    }
    return { reservationId, entryId: entry.id, amount: entry.amount.toFixed(2), currency: entry.currency,
      occurredAt: entry.occurredAt };
  }, { isolationLevel: 'ReadCommitted' });
}
