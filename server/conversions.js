import { attendanceEvidence, attendanceHistory, scheduledUseStart } from './class-timing.js';
import { lockSchedule } from './schedule-lock.js';
import { isDeepStrictEqual } from 'node:util';
import { activeBookingsForGrant, applyConversionBookings, conversionBookings, reservationSelection } from './reservations.js';
import { projectGrant, terminalGrant } from './contract-corrections.js';
import { createHmac, randomUUID } from 'node:crypto';
import { verifiedReversal } from './session-credits.js';
import { validWindows } from './subscription-selection.js';
import { lockSettings } from './consumption-settings.js';
import { canManageSubscriptions, lockOperator, permits } from './authorization.js';
import { bani, checkReferences, contract, conversionBasis, lockReferences, money } from './collections.js';
import { priceConversion } from './conversion-pricing.js';
import { conversionValidity } from './conversion-validity.js';
import { canActivatePlan, iso, isUuid, lockMember, requireMember, studioDate, subscriptionView } from './subscriptions.js';

export function needsManager(direction, settlement) {
  return direction === 'DOWNGRADE' || settlement < 0n;
}

function checkCompatibility(sub, plan) {
  if (sub.replacedAt) throw new Error('SUBSCRIPTION_REPLACED');
  if (sub.initialSessionLimit === 1 || plan.sessionLimit === 1) throw new Error('SINGLE_SESSION_NOT_CONVERTIBLE');
  if (sub.planId === plan.id) throw new Error('SAME_PRODUCT');
  if (!sub.rootSubscriptionId || !sub.activatedAt || !sub.planSource || !sub.serviceId ||
      !sub.validityUnit || !sub.validityValue || !sub.planType || !sub.durationMinutes ||
      !sub.referencePrice || !sub.contractNumerator || !sub.contractDenominator ||
      typeof sub.freezeEligible !== 'boolean' || typeof plan.freezeEligible !== 'boolean' ||
      !plan.service?.durationMinutes || !sub.currency || !sub.serviceType ||
      (sub.planType === 'UNLIMITED' ? !sub.grantedActiveDays || !sub.referenceDays : !(sub.initialSessionLimit > 1))) {
    throw new Error('UNKNOWN_CONTRACT_TERMS');
  }
  if (sub.serviceId !== plan.serviceId || sub.serviceType !== plan.service.type) throw new Error('INCOMPATIBLE_SERVICE');
  if ((plan.type === 'OFF_PEAK' && !validWindows(plan.windows)) ||
      (sub.planType === 'OFF_PEAK' && !validWindows(sub.offPeakWindows))) throw new Error('OFF_PEAK_NOT_CONFIGURED');
  if (plan.currency !== sub.currency || !canActivatePlan(plan) || plan.price.decimalPlaces() > 2) {
    throw new Error('UNKNOWN_CONTRACT_TERMS');
  }
}

function fraction({ numerator, denominator }) {
  return { numerator: String(numerator), denominator: String(denominator) };
}

// Decimal expansion for presentation only. Exact fractions in bani accompany the response.
function displayDecimal({ numerator, denominator }) {
  const scale = 100000000n;
  const digits = (numerator * scale / denominator).toString().padStart(11, '0');
  return digits.slice(0, -10) + '.' + digits.slice(-10).replace(/0+$/, '').padEnd(2, '0');
}

async function calculate(tx, sub, plan, instant, secret, options) {
  checkCompatibility(sub, plan);
  const date = studioDate(instant);
  const freezes = sub.freezes.map(f => ({ id: f.id, startDate: iso(f.startDate), endExclusive: iso(f.endExclusive) }));
  const uses = sub.creditEntries.filter(use => {
    const refunds = use.reversals ?? [];
    if (refunds.length > 1) throw new Error('AMBIGUOUS_ACCESS');
    return refunds.length === 0 || !verifiedReversal(use, refunds[0]);
  });
  // Only reservations without proved access can be transferred.
  const evidence = new Map(uses.map(use => [use.id, attendanceEvidence(use, instant)]));
  const bookings = (await activeBookingsForGrant(tx, sub.id)).filter(booking => !evidence.get(booking.useId)?.accessedAt);
  const future = new Set(bookings.filter(b => b.reservation.occurrence.startsAt > instant).map(b => b.useId));
  const unallocatedUses = uses.filter(e => !future.has(e.id));
  const accessToday = [];
  for (const use of unallocatedUses) {
    const startsAt = scheduledUseStart(use);
    const proof = evidence.get(use.id);
    if ((startsAt > instant && !proof?.accessedAt) ||
        (sub.planType === 'UNLIMITED' && studioDate(startsAt) === date && !proof)) {
      throw new Error('AMBIGUOUS_ACCESS');
    }
    if (proof?.accessedAt && studioDate(proof.accessedAt) === date) accessToday.push(proof.accessedAt);
  }
  const calendar = conversionValidity({ ...sub, startDate: iso(sub.startDate),
    originalExpiryDate: iso(sub.originalExpiryDate), freezes }, { ...plan, planType: plan.type }, instant, accessToday);
  const source = contract(sub);
  const unlimited = sub.planType === 'UNLIMITED';
  if (unlimited && source.units !== calendar.consumedActiveDays + calendar.remainingActiveDays) {
    throw new Error('UNKNOWN_CONTRACT_TERMS');
  }
  const consumedUnits = unlimited ? calendar.consumedActiveDays : unallocatedUses.length;
  if (consumedUnits >= source.units) throw new Error('SUBSCRIPTION_EXHAUSTED');
  const correction = sub.correctedGrants[0];
  const prior = correction ?? sub.incoming;
  const carry = sub.incoming ? {
    numerator: BigInt(prior.remainderNumerator.toFixed()),
    denominator: BigInt(prior.remainderDenominator.toFixed()),
  } : undefined;
  const { target, sourceEffectiveExpiry, effectiveExpiry } = calendar;
  const allocation = conversionBookings(bookings, {
    serviceId: sub.serviceId, planType: plan.type, startDate: date, effectiveExpiry,
    freezes: target.freezes, remaining: plan.sessionLimit ?? Infinity, offPeakWindows: plan.windows,
  }, options?.selection ?? null, instant);
  const quote = priceConversion(source, consumedUnits, {
    planType: plan.type, referencePrice: bani(plan.price), units: target.grantedActiveDays ?? plan.sessionLimit,
    referenceDays: target.referenceDays,
  }, carry);
  const basis = await conversionBasis(tx, sub, instant, options);
  if (basis.unpaidPositiveAdjustment) throw new Error('UNPAID_POSITIVE_ADJUSTMENT');
  // D-047/D-058: only a negative settlement can worsen a verified deficit.
  if (-quote.settlement > basis.available) throw new Error('INSUFFICIENT_REFUND_BASIS');
  const values = { sourceContractValue: source.contractValue, targetContractValue: quote.target.contractValue,
    unitValue: quote.unitValue, consumedValue: quote.consumedValue, unusedValue: quote.unusedValue };
  const exact = { ...values, difference: quote.difference, previousRemainder: quote.previousRemainder,
    remainder: quote.remainder };
  const warnings = [];
  if (effectiveExpiry < sourceEffectiveExpiry) warnings.push('EARLIER_EXPIRY');
  if (calendar.cancelledFreezes.length) warnings.push('FREEZES_CANCELLED');
  const result = {
    eligible: true, reasons: [], warnings, subscriptionId: sub.id, sourcePlanId: sub.planId, targetPlanId: plan.id,
    sourceOrigin: sub.planSource, targetOrigin: plan.source, sourceType: sub.planType, targetType: plan.type,
    direction: quote.direction, currency: sub.currency, sourceReferencePrice: money(source.referencePrice),
    targetReferencePrice: money(quote.target.referencePrice), grantedUnits: source.units, consumedUnits,
    ...Object.fromEntries(Object.entries(values).map(([key, value]) => [key, displayDecimal(value)])),
    exactBani: Object.fromEntries(Object.entries(exact).map(([key, value]) => [key, fraction(value)])),
    difference: money(quote.settlement), financialAction: quote.financialAction,
    managerApprovalRequired: needsManager(quote.direction, quote.settlement),
    effectiveDate: date, sourceExpiry: sourceEffectiveExpiry, targetExpiry: effectiveExpiry,
    targetOriginalExpiry: target.originalExpiryDate, validityResetApplied: calendar.resetApplied,
    consumedActiveDays: calendar.consumedActiveDays, remainingActiveDays: calendar.remainingActiveDays,
    targetSessionLimit: plan.sessionLimit, targetActiveDays: target.grantedActiveDays ?? null,
    targetReferenceDays: target.referenceDays ?? null, targetFreezeEligible: plan.freezeEligible,
    targetOffPeakWindows: plan.windows, freezesToKeep: target.freezes,
    freezesToCancel: calendar.cancelledFreezes, releasedDays: calendar.releasedDays,
  };
  if (allocation.transfer.length || allocation.cancel.length) {
    result.reservationsToTransfer = allocation.transfer;
    result.reservationsToCancel = allocation.cancel.map(row => ({ ...row, creditRestored: true }));
  }
  // Ordered projections exclude request time, operator and unrelated contracts.
  // Bind the signed position even when availability stays zero. Payment
  // of an already recognized obligation does not change this position.
  const snapshot = { result, correctionId: correction?.adjustmentId, balance: basis.balance, obligations: basis.obligations,
    root: sub.rootSubscriptionId, service: sub.serviceId,
    start: sub.startDate, activation: sub.activatedAt, expiry: sub.originalExpiryDate,
    duration: sub.durationMinutes, sourceWindows: sub.offPeakWindows, sourceFreeze: sub.freezeEligible,
    targetDuration: plan.service.durationMinutes, validity: [plan.validityUnit, plan.validityValue],
    freezes, uses };
  const previewVersion = createHmac('sha256', secret).update(JSON.stringify(snapshot)).digest('base64url');
  return { ...result, previewVersion };
}

const incompatible = new Set(['SINGLE_SESSION_NOT_CONVERTIBLE', 'SAME_PRODUCT', 'INCOMPATIBLE_SERVICE',
  'UNKNOWN_CONTRACT_TERMS', 'OFF_PEAK_NOT_CONFIGURED', 'SUBSCRIPTION_FROZEN', 'SUBSCRIPTION_EXPIRED',
  'SUBSCRIPTION_NOT_STARTED', 'SUBSCRIPTION_EXHAUSTED', 'AMBIGUOUS_ACCESS', 'INVALID_FREEZE_HISTORY',
  'OVERLAP', 'INVALID_ACTIVATION', 'INVALID_VALIDITY', 'UNVERIFIED_FINANCIAL_BASIS', 'INSUFFICIENT_REFUND_BASIS',
  'UNPAID_POSITIVE_ADJUSTMENT', 'MANDATORY_RESERVATION_INCOMPATIBLE',
  'INVALID_RESERVATION_SELECTION', 'RESERVATION_SELECTION_REQUIRED']);

async function inputs(tx, subscriptionId, targetPlanId, accountId) {
  const sub = await tx.subscription.findFirst({
    where: { id: subscriptionId, accountId,
      account: { enabled: true, roles: { some: { role: 'MEMBER' } } } },
    include: {
      correctedGrants: terminalGrant,
      incoming: { select: { remainderNumerator: true, remainderDenominator: true } },
      freezes: { where: { processedAt: null }, orderBy: { id: 'asc' } },
      creditEntries: { where: { kind: 'USE' }, include: { reversals: true, allocation: { include: { attendanceEvents: attendanceHistory, reservation: { include: { occurrence: true } } } } }, orderBy: { id: 'asc' } },
    },
  });
  if (!sub) throw new Error('SUBSCRIPTION_NOT_FOUND');
  const plan = await tx.subscriptionPlan.findUnique({ where: { id: targetPlanId }, include: {
    service: { select: { type: true, durationMinutes: true } },
    windows: { select: { weekday: true, startMinute: true, endMinute: true },
      orderBy: [{ weekday: 'asc' }, { startMinute: 'asc' }, { endMinute: 'asc' }] },
  } });
  if (!plan) throw new Error('PLAN_NOT_FOUND');
  const correction = sub.correctedGrants[0];
  return { sub: projectGrant(sub, correction), plan };
}

export async function previewConversion(db, context, subscriptionId, targetPlanId, secret, selection = null) {
  try {
    const body = await db.$transaction(async tx => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      const { accountId, activeRole, tokenHash } = context;
      if (!permits(context, ['MEMBER', 'RECEPTIONIST', 'MANAGER']) ||
          !await tx.session.findFirst({ where: { accountId, activeRole, tokenHash, expiresAt: { gt: new Date() },
            account: { enabled: true, roles: { some: { role: activeRole } } } }, select: { tokenHash: true } })) {
        throw new Error('ACCESS_DENIED');
      }
      const { sub, plan } = await inputs(tx, subscriptionId, targetPlanId, activeRole === 'MEMBER' ? accountId : undefined);
      return calculate(tx, sub, plan, new Date(), secret, { selection });
    }, { isolationLevel: 'RepeatableRead' });
    return { status: 200, body };
  } catch (error) {
    const code = error.message === 'INSUFFICIENT_BASIS' ? 'UNVERIFIED_FINANCIAL_BASIS' : error.message;
    const status = { ACCESS_DENIED: 403, SUBSCRIPTION_NOT_FOUND: 404, PLAN_NOT_FOUND: 404,
      SUBSCRIPTION_REPLACED: 409 }[code] ?? (incompatible.has(code) ? 422 : null);
    if (!status) throw error;
    return { status, body: { eligible: false, code, reasons: [code],
      ...(error.reservations ? { reservations: error.reservations } : {}) } };
  }
}

function acceptance(body, key) {
  const { targetPlanId, previewVersion, acceptedDifference, paymentReceived,
    selectedReservationIds, acceptReservationCancellations } = body ?? {};
  if (!isUuid(key) || !isUuid(targetPlanId) || typeof previewVersion !== 'string' || !previewVersion.trim() ||
      typeof acceptedDifference !== 'string' || !/^-?(0|[1-9]\d*)\.\d{2}$/.test(acceptedDifference) ||
      (paymentReceived !== undefined && typeof paymentReceived !== 'boolean') ||
      (acceptReservationCancellations !== undefined && typeof acceptReservationCancellations !== 'boolean') ||
      Object.keys(body).some(k => !['targetPlanId', 'previewVersion', 'acceptedDifference', 'paymentReceived',
        'selectedReservationIds', 'acceptReservationCancellations'].includes(k))) {
    throw new Error('INVALID_REQUEST');
  }
  return { targetPlanId: targetPlanId.toLowerCase(), previewVersion, acceptedDifference, paymentReceived: paymentReceived ?? null,
    ...(selectedReservationIds !== undefined ? { selectedReservationIds: reservationSelection(selectedReservationIds) } : {}),
    ...(acceptReservationCancellations !== undefined ? { acceptReservationCancellations } : {}) };
}

async function lockConfirmation(tx, context, sourceId, targetPlanId, operationKey) {
  const owner = await tx.subscription.findUnique({ where: { id: sourceId }, select: { accountId: true } });
  if (!owner) throw new Error('SUBSCRIPTION_NOT_FOUND');
  const { accountId } = owner;
  await lockReferences(tx, { operationKey });
  await lockMember(tx, accountId);
  await lockSettings(tx);
  await tx.$queryRaw`SELECT id FROM "Subscription" WHERE "accountId" = ${accountId}::uuid ORDER BY id FOR UPDATE`;
  // FOR UPDATE on the parent also blocks new windows through their foreign key.
  await tx.$queryRaw`SELECT id FROM "SubscriptionPlan" WHERE id = ${targetPlanId}::uuid FOR UPDATE`;
  await tx.$queryRaw`SELECT s.id FROM "Service" s JOIN "SubscriptionPlan" p ON p."serviceId" = s.id
    WHERE p.id = ${targetPlanId}::uuid FOR SHARE OF s`;
  await tx.$queryRaw`SELECT id FROM "OffPeakWindow" WHERE "planId" = ${targetPlanId}::uuid ORDER BY id FOR SHARE`;
  if (!canManageSubscriptions(context) || !await lockOperator(tx, context)) throw new Error('ACCESS_DENIED');
  await requireMember(tx, accountId);
  return accountId;
}

function authorize(role, managerRequired) {
  if (managerRequired && role !== 'MANAGER') throw new Error('MANAGER_APPROVAL_REQUIRED');
}

async function applyFreezes(tx, sub, quote, conversionId, targetId, processedAt) {
  const keep = new Set(quote.freezesToKeep.map(f => f.id));
  const cancel = new Set(quote.freezesToCancel.map(f => f.id));
  for (const f of sub.freezes) {
    if (!keep.has(f.id) && !cancel.has(f.id)) continue;
    const data = { processedAt, conversionId };
    if (keep.has(f.id)) {
      const { startDate, endExclusive, createdById, overrideAnnualLimit, overrideMinimumDuration, excessDays, reason } = f;
      const copy = await tx.subscriptionFreeze.create({ data: {
        subscriptionId: targetId, startDate, endExclusive, createdById, overrideAnnualLimit,
        overrideMinimumDuration, excessDays, reason,
      } });
      data.transferredToId = copy.id;
    } else {
      data.cancellationReason = quote.targetFreezeEligible ? 'OUTSIDE_VALIDITY' : 'INELIGIBLE';
    }
    await tx.subscriptionFreeze.update({ where: { id: f.id }, data });
  }
}

async function persist(tx, context, operationKey, request, sub, plan, q, confirmedAt) {
  const operatorId = context.accountId;
  const { accountId, rootSubscriptionId, serviceId, currency } = sub;
  const { difference, previousRemainder, remainder, targetContractValue } = q.exactBani;
  const effectiveDate = new Date(q.effectiveDate);
  const conversionId = randomUUID();
  await tx.subscription.update({ where: { id: sub.id }, data: { replacedAt: confirmedAt } });
  const target = await tx.subscription.create({ data: {
    accountId, rootSubscriptionId, serviceId, activatedAt: confirmedAt, startDate: effectiveDate,
    originalExpiryDate: new Date(q.targetOriginalExpiry), planId: plan.id, planType: plan.type,
    planSource: plan.source, durationMinutes: plan.service.durationMinutes, serviceType: plan.service.type,
    validityUnit: plan.validityUnit, validityValue: plan.validityValue, freezeEligible: plan.freezeEligible,
    offPeakWindows: plan.type === 'OFF_PEAK' ? plan.windows : undefined,
    initialSessionLimit: q.targetSessionLimit, grantedActiveDays: q.targetActiveDays, referenceDays: q.targetReferenceDays,
    purchasePrice: plan.price, referencePrice: plan.price, currency,
    contractNumerator: targetContractValue.numerator, contractDenominator: targetContractValue.denominator,
  } });
  const { direction, grantedUnits, consumedUnits, sourceReferencePrice, targetReferencePrice } = q;
  const financial = { difference: q.difference, currency, action: q.financialAction };
  if (q.financialAction === 'COLLECT') financial.entryId = randomUUID();
  if (q.financialAction === 'REFUND') {
    const due = new Date(effectiveDate);
    due.setUTCDate(due.getUTCDate() + 9);
    financial.obligationId = randomUUID();
    financial.dueDate = iso(due);
  }
  const response = {
    conversion: { id: conversionId, sourceId: sub.id, targetId: target.id, rootSubscriptionId, direction,
      confirmedAt: confirmedAt.toISOString(), resetApplied: q.validityResetApplied },
    destination: subscriptionView({ ...target, effectiveExpiry: q.targetExpiry }), financial,
    ...(q.reservationsToTransfer ? { reservationsToTransfer: q.reservationsToTransfer,
      reservationsToCancel: q.reservationsToCancel } : {}),
  };
  await tx.subscriptionConversion.create({ data: {
    id: conversionId, sourceId: sub.id, targetId: target.id, accountId, rootSubscriptionId, serviceId,
    operatorId, operatorRole: context.activeRole, operationKey, confirmedAt, effectiveDate,
    sourceExpiry: new Date(q.sourceExpiry), targetExpiry: new Date(q.targetExpiry), resetApplied: q.validityResetApplied,
    direction, grantedUnits, consumedUnits, sourceReferencePrice, targetReferencePrice, currency, settlement: q.difference,
    differenceNumerator: difference.numerator, differenceDenominator: difference.denominator,
    previousNumerator: previousRemainder.numerator, previousDenominator: previousRemainder.denominator,
    remainderNumerator: remainder.numerator, remainderDenominator: remainder.denominator,
    snapshot: { request, quote: q, response, correctionId: sub.correctedGrants[0]?.adjustmentId ?? null },
  } });
  await applyFreezes(tx, sub, q, conversionId, target.id, confirmedAt);
  await applyConversionBookings(tx, context, q, target, conversionId, confirmedAt);
  if (financial.entryId) await tx.financialEntry.create({ data: {
    id: financial.entryId, conversionId, subscriptionId: target.id, operatorId, operationKey,
    kind: 'COLLECTION', currency, amount: q.difference, occurredAt: confirmedAt, recordedAt: new Date(),
  } });
  if (financial.obligationId) await tx.refundObligation.create({ data: {
    id: financial.obligationId, conversionId, currency, amount: q.difference.slice(1),
    confirmedAt, dueDate: new Date(financial.dueDate),
  } });
  return response;
}

export async function confirmConversion(db, context, sourceId, body, key, secret) {
  const request = acceptance(body, key);
  const operationKey = key.toLowerCase();
  const operatorId_operationKey = { operatorId: context.accountId, operationKey };
  try {
    return await db.$transaction(async tx => {
      const accountId = await lockConfirmation(tx, context, sourceId, request.targetPlanId, operationKey);
      await lockSchedule(tx);
      if (!await lockOperator(tx, context)) throw new Error('ACCESS_DENIED');
      const previous = await tx.subscriptionConversion.findUnique({ where: { operatorId_operationKey } });
      if (previous) {
        authorize(context.activeRole, needsManager(previous.direction, bani(previous.settlement)));
        const { request: original, response } = previous.snapshot;
        if (previous.sourceId !== sourceId || !response || !isDeepStrictEqual(original, request)) {
          throw new Error('KEY_CONFLICT');
        }
        return { status: 201, body: response };
      }
      await checkReferences(tx, { operationKey });
      if (await tx.financialEntry.findUnique({ where: { operatorId_operationKey } }) ||
          await tx.financialAdjustment.findFirst({ where: { ...operatorId_operationKey, contractCorrection: { isNot: null } } })) throw new Error('KEY_CONFLICT');
      const { sub, plan } = await inputs(tx, sourceId, request.targetPlanId, accountId);
      const instant = new Date();
      const quote = await calculate(tx, sub, plan, instant, secret, { confirming: true, selection: request.selectedReservationIds });
      if (quote.previewVersion !== request.previewVersion || quote.difference !== request.acceptedDifference) {
        const reason = quote.previewVersion !== request.previewVersion ? 'CONDITIONS_CHANGED' : 'ACCEPTED_DIFFERENCE_MISMATCH';
        return { status: 409, body: { code: 'PREVIEW_STALE', reason } };
      }
      if (quote.reservationsToCancel?.length && !request.acceptReservationCancellations) {
        return { status: 422, body: { code: 'RESERVATION_CANCELLATION_CONSENT_REQUIRED' } };
      }
      authorize(context.activeRole, quote.managerApprovalRequired);
      if (quote.financialAction === 'COLLECT') {
        if (!request.paymentReceived) throw new Error('PAYMENT_CONFIRMATION_REQUIRED');
      } else if (request.paymentReceived !== null) throw new Error('INVALID_REQUEST');
      const result = await persist(tx, context, operationKey, request, sub, plan, quote, instant);
      return { status: 201, body: result };
    }, { isolationLevel: 'ReadCommitted' });
  } catch (error) {
    const code = error.message === 'INSUFFICIENT_BASIS' ? 'UNVERIFIED_FINANCIAL_BASIS' : error.message;
    if (incompatible.has(code) || code === 'PAYMENT_CONFIRMATION_REQUIRED') return { status: 422, body: { code } };
    if (code === 'PLAN_NOT_FOUND') return { status: 404, body: { code } };
    if (code === 'MANAGER_APPROVAL_REQUIRED') return { status: 403, body: { code } };
    if (['P2002', 'P2034'].includes(error.code)) return { status: 409, body: { code: 'KEY_CONFLICT' } };
    throw error;
  }
}
