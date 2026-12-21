import {
  annualUsage, calculateEffectiveExpiry, calculateOriginalExpiry, getSubscriptionState, interval, studioDate,
} from './subscriptions.js';

function daysBetween(startDate, endExclusive) {
  const { start, end } = interval(startDate, endExclusive);
  return end - start;
}

// Only verified accesses to this right on the current studio day. An empty list
// means no access; missing evidence must not silently refund a day already used.
function usedToday(source, instant, date, accessToday) {
  if (source.planType !== 'UNLIMITED') return 0;
  if (!Array.isArray(accessToday) || accessToday.some(access =>
    studioDate(access) !== date || access > instant || access < source.activatedAt)) {
    throw new Error('AMBIGUOUS_ACCESS');
  }
  return accessToday.length ? 1 : 0;
}

// D-048. Start without any future extensions, then replay each eligible one once.
// The start must precede the expiry available before this interval is applied.
function reconcile(future, originalExpiryDate, freezeEligible) {
  if (typeof freezeEligible !== 'boolean') throw new Error('UNKNOWN_CONTRACT_TERMS');
  let effectiveExpiry = originalExpiryDate;
  const freezes = [];
  const cancelledFreezes = [];
  future.sort((a, b) => a.startDate.localeCompare(b.startDate) || a.id.localeCompare(b.id));
  for (const freeze of future) {
    if (freezeEligible && freeze.startDate < effectiveExpiry) {
      effectiveExpiry = calculateEffectiveExpiry(effectiveExpiry, [freeze]);
      freezes.push(freeze);
    } else {
      cancelledFreezes.push(freeze);
    }
  }
  const releasedDays = annualUsage(cancelledFreezes).map(({ year, usedDays }) => ({ year, days: usedDays }));
  return { effectiveExpiry, freezes, cancelledFreezes, releasedDays };
}

// Inputs come from the trusted chain snapshot and server clock. The root is
// the only grant with an unused reset. Persistence assigns each successor a new id.
export function conversionValidity(source, plan, instant, accessToday) {
  const { id, rootSubscriptionId, startDate, originalExpiryDate, freezes, activatedAt } = source;
  if (!id || !rootSubscriptionId) throw new Error('UNKNOWN_CHAIN');
  if (source.replacedAt) throw new Error('SUBSCRIPTION_REPLACED');
  const date = studioDate(instant);
  if (activatedAt != null && studioDate(activatedAt) !== startDate) throw new Error('INVALID_ACTIVATION');
  if (instant < activatedAt) throw new Error('SUBSCRIPTION_NOT_STARTED');
  const state = getSubscriptionState(source, date);
  if (state !== 'ACTIVE') throw new Error('SUBSCRIPTION_' + state);

  const total = daysBetween(startDate, originalExpiryDate);
  if (freezes.some(freeze => freeze.startDate < startDate)) throw new Error('INVALID_FREEZE_HISTORY');
  const completed = freezes.filter(freeze => freeze.endExclusive <= date);
  const future = freezes.filter(freeze => freeze.startDate > date);
  // Original expiry plus completed extensions equals effective expiry minus ALL future ones.
  const earnedExpiry = calculateEffectiveExpiry(originalExpiryDate, completed);
  const sourceEffectiveExpiry = calculateEffectiveExpiry(earnedExpiry, future);
  if (date >= earnedExpiry) throw new Error('SUBSCRIPTION_EXPIRED');
  const remainingActiveDays = daysBetween(date, earnedExpiry) - usedToday(source, instant, date, accessToday);
  if (!remainingActiveDays) throw new Error('SUBSCRIPTION_EXHAUSTED');
  if (remainingActiveDays > total) throw new Error('INVALID_FREEZE_HISTORY');
  const consumedActiveDays = total - remainingActiveDays;

  const resetApplied = id === rootSubscriptionId;
  const standardExpiry = calculateOriginalExpiry(date, plan.validityValue, plan.validityUnit);
  const base = resetApplied ? standardExpiry : earnedExpiry;
  const schedule = reconcile(future, base, plan.freezeEligible);
  const target = {
    rootSubscriptionId, planType: plan.planType, startDate: date, activatedAt: new Date(instant),
    originalExpiryDate: base, freezes: schedule.freezes,
  };
  if (plan.planType === 'UNLIMITED') {
    target.referenceDays = daysBetween(date, standardExpiry);
    target.grantedActiveDays = daysBetween(date, base);
  }
  return {
    sourceEffectiveExpiry, consumedActiveDays, remainingActiveDays, resetApplied, target,
    effectiveExpiry: schedule.effectiveExpiry, cancelledFreezes: schedule.cancelledFreezes,
    releasedDays: schedule.releasedDays,
  };
}
