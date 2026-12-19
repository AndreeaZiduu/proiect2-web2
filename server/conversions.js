import { createHmac } from 'node:crypto';
import { validWindows } from './subscription-selection.js';
import { permits } from './authorization.js';
import { bani, contract, money, requireFinancialBasis } from './collections.js';
import { priceConversion } from './conversion-pricing.js';
import { conversionValidity } from './conversion-validity.js';
import { canActivatePlan, iso, studioDate } from './subscriptions.js';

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

async function calculate(tx, sub, plan, instant, secret) {
  checkCompatibility(sub, plan);
  const date = studioDate(instant);
  const freezes = sub.freezes.map(f => ({ id: f.id, startDate: iso(f.startDate), endExclusive: iso(f.endExclusive) }));
  const uses = sub.creditEntries;
  // C-011 debits are not check-ins. Do not recover possibly exercised access.
  if (uses.some(e => e.classStart > instant ||
      (sub.planType === 'UNLIMITED' && studioDate(e.classStart) === date))) throw new Error('AMBIGUOUS_ACCESS');
  const calendar = conversionValidity({ ...sub, startDate: iso(sub.startDate),
    originalExpiryDate: iso(sub.originalExpiryDate), freezes }, { ...plan, planType: plan.type }, instant, []);
  const source = contract(sub);
  const unlimited = sub.planType === 'UNLIMITED';
  if (unlimited && source.units !== calendar.consumedActiveDays + calendar.remainingActiveDays) {
    throw new Error('UNKNOWN_CONTRACT_TERMS');
  }
  const consumedUnits = unlimited ? calendar.consumedActiveDays : uses.length;
  if (consumedUnits >= source.units) throw new Error('SUBSCRIPTION_EXHAUSTED');
  const carry = sub.incoming ? {
    numerator: BigInt(sub.incoming.remainderNumerator.toFixed()),
    denominator: BigInt(sub.incoming.remainderDenominator.toFixed()),
  } : undefined;
  const { target, sourceEffectiveExpiry, effectiveExpiry } = calendar;
  const quote = priceConversion(source, consumedUnits, {
    planType: plan.type, referencePrice: bani(plan.price), units: target.grantedActiveDays ?? plan.sessionLimit,
    referenceDays: target.referenceDays,
  }, carry);
  const basis = await requireFinancialBasis(tx, sub.id, 0n);
  if (-quote.settlement > basis) throw new Error('INSUFFICIENT_REFUND_BASIS');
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
  // Ordered projections exclude request time, operator and unrelated contracts.
  const snapshot = { result, basis: String(basis), root: sub.rootSubscriptionId, service: sub.serviceId,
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
  'OVERLAP', 'INVALID_ACTIVATION', 'INVALID_VALIDITY', 'UNVERIFIED_FINANCIAL_BASIS', 'INSUFFICIENT_REFUND_BASIS']);

export async function previewConversion(db, context, subscriptionId, targetPlanId, secret) {
  try {
    const body = await db.$transaction(async tx => {
      await tx.$executeRaw`SET TRANSACTION READ ONLY`;
      const { accountId, activeRole, tokenHash } = context;
      if (!permits(context, ['MEMBER', 'RECEPTIONIST', 'MANAGER']) ||
          !await tx.session.findFirst({ where: { accountId, activeRole, tokenHash, expiresAt: { gt: new Date() },
            account: { enabled: true, roles: { some: { role: activeRole } } } }, select: { tokenHash: true } })) {
        throw new Error('ACCESS_DENIED');
      }
      const sub = await tx.subscription.findFirst({
        where: { id: subscriptionId, ...(activeRole === 'MEMBER' ? { accountId } : {}),
          account: { enabled: true, roles: { some: { role: 'MEMBER' } } } },
        include: {
          incoming: { select: { remainderNumerator: true, remainderDenominator: true } },
          freezes: { where: { processedAt: null }, orderBy: { id: 'asc' } },
          creditEntries: { where: { kind: 'USE', reversals: { none: {} } },
            select: { id: true, classStart: true }, orderBy: { id: 'asc' } },
        },
      });
      if (!sub) throw new Error('SUBSCRIPTION_NOT_FOUND');
      const plan = await tx.subscriptionPlan.findUnique({ where: { id: targetPlanId }, include: {
        service: { select: { type: true, durationMinutes: true } },
        windows: { select: { weekday: true, startMinute: true, endMinute: true },
          orderBy: [{ weekday: 'asc' }, { startMinute: 'asc' }, { endMinute: 'asc' }] },
      } });
      if (!plan) throw new Error('PLAN_NOT_FOUND');
      return calculate(tx, sub, plan, new Date(), secret);
    }, { isolationLevel: 'RepeatableRead' });
    return { status: 200, body };
  } catch (error) {
    const code = error.message === 'INSUFFICIENT_BASIS' ? 'UNVERIFIED_FINANCIAL_BASIS' : error.message;
    const status = { ACCESS_DENIED: 403, SUBSCRIPTION_NOT_FOUND: 404, PLAN_NOT_FOUND: 404,
      SUBSCRIPTION_REPLACED: 409 }[code] ?? (incompatible.has(code) ? 422 : null);
    if (!status) throw error;
    return { status, body: { eligible: false, code, reasons: [code] } };
  }
}
