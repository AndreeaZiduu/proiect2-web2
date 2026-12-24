import { attendanceEvidence, scheduledUseStart } from './class-timing.js';
import { versions } from './contract-corrections.js';
import { isDeepStrictEqual } from 'node:util';
import { verifiedReversal } from './session-credits.js';
import { bani, chainBasis, contract, money } from './collections.js';
import { priceConversion } from './conversion-pricing.js';
import { conversionValidity } from './conversion-validity.js';
import {
  annualUsage, calculateEffectiveExpiry, calculateOriginalExpiry, freezePolicy, getSubscriptionState,
  interval, iso, studioDate, validateFreeze,
} from './subscriptions.js';

function requireHistory(condition) {
  if (!condition) throw new Error('INSUFFICIENT_HISTORY');
}

function orderedChain(rows) {
  const remaining = new Map(rows.map(row => [row.id, row]));
  const root = rows.find(row => row.rootSubscriptionId === row.id);
  requireHistory(root && remaining.size === rows.length && root.serviceId);
  const chain = [];
  let id = root.id;
  while (id) {
    const row = remaining.get(id);
    requireHistory(row && row.rootSubscriptionId === root.id && row.accountId === root.accountId &&
      row.serviceId === root.serviceId && row.currency === root.currency && row.planSource &&
      ['DAY', 'WEEK', 'MONTH'].includes(row.validityUnit) && row.validityValue && typeof row.freezeEligible === 'boolean' &&
      row.activatedAt && studioDate(row.activatedAt) === iso(row.startDate) &&
      row.referencePrice && row.purchasePrice && row.referencePrice.equals(row.purchasePrice) &&
      row.contractNumerator && row.contractDenominator);
    if (row.planType === 'UNLIMITED') {
      const start = iso(row.startDate);
      const reference = interval(start, calculateOriginalExpiry(start, row.validityValue, row.validityUnit));
      const granted = interval(start, iso(row.originalExpiryDate));
      requireHistory(row.grantedActiveDays === granted.end - granted.start &&
        row.referenceDays === reference.end - reference.start);
    } else requireHistory(row.initialSessionLimit > 1);
    if (row.adjustments.some(a => a.snapshot?.action !== 'REPORT' && !a.contractCorrection)) {
      // Existing financial snapshots do not demonstrate previously corrected grants and freezes.
      throw new Error('UNVERIFIED_PRIOR_ADJUSTMENT');
    }
    remaining.delete(id);
    chain.push(row);
    const change = row.outgoing;
    requireHistory(change ? change.sourceId === id && change.targetId &&
      +change.confirmedAt === +row.replacedAt : !row.replacedAt);
    id = change?.targetId;
  }
  requireHistory(!remaining.size);
  return chain;
}

function range(f) {
  return { id: f.id, startDate: iso(f.startDate), endExclusive: iso(f.endExclusive) };
}

function fraction(value) {
  return { numerator: String(value.numerator), denominator: String(value.denominator) };
}

function sameFraction(value, n, d) {
  return n != null && d != null && BigInt(d) > 0n &&
    value.numerator * BigInt(d) === value.denominator * BigInt(n);
}

function verifyConversion(row, next, calendar, quote, consumed) {
  const c = row.outgoing;
  const q = c.snapshot?.quote;
  requireHistory(q && q.subscriptionId === row.id && q.sourcePlanId === row.planId &&
    q.targetPlanId === next.planId && q.targetFreezeEligible === next.freezeEligible &&
    q.targetOriginalExpiry === calendar.target.originalExpiryDate &&
    q.sourceExpiry === calendar.sourceEffectiveExpiry && q.targetExpiry === calendar.effectiveExpiry &&
    q.consumedActiveDays === calendar.consumedActiveDays && q.remainingActiveDays === calendar.remainingActiveDays &&
    c.resetApplied === calendar.resetApplied && +next.activatedAt === +c.confirmedAt &&
    iso(c.sourceExpiry) === calendar.sourceEffectiveExpiry && iso(c.targetExpiry) === calendar.effectiveExpiry &&
    iso(next.originalExpiryDate) === calendar.target.originalExpiryDate && c.consumedUnits === consumed &&
    q.difference === money(quote.settlement) && bani(c.settlement) === quote.settlement &&
    sameFraction(quote.previousRemainder, c.previousNumerator, c.previousDenominator) &&
    sameFraction(quote.remainder, c.remainderNumerator, c.remainderDenominator) &&
    sameFraction(quote.target.contractValue, next.contractNumerator, next.contractDenominator));
  if (q.exactBani) {
    for (const [k, v] of Object.entries({ difference: quote.difference, previousRemainder: quote.previousRemainder,
      remainder: quote.remainder, targetContractValue: quote.target.contractValue })) {
      const exact = fraction(v);
      requireHistory(q.exactBani[k]?.numerator === exact.numerator && q.exactBani[k]?.denominator === exact.denominator);
    }
  }
  if (next.planType === 'UNLIMITED') {
    requireHistory(next.grantedActiveDays === calendar.target.grantedActiveDays &&
      next.referenceDays === calendar.target.referenceDays);
  }
  for (const [actual, saved] of [[calendar.target.freezes, q.freezesToKeep], [calendar.cancelledFreezes, q.freezesToCancel]]) {
    requireHistory(Array.isArray(saved) && saved.length === actual.length);
    for (const f of actual) {
      requireHistory(saved.some(s => s.id === f.id && s.startDate === f.startDate && s.endExclusive === f.endExclusive));
      const source = row.freezes.find(x => x.id === f.id);
      requireHistory(source?.conversionId === c.id && +source.processedAt === +c.confirmedAt);
      if (actual === calendar.target.freezes) {
        const copy = next.freezes.find(x => x.id === source.transferredToId);
        requireHistory(copy && iso(copy.startDate) === f.startDate && iso(copy.endExclusive) === f.endExclusive);
      } else requireHistory(source.cancellationReason && !source.transferredToId);
    }
  }
}

function activeUses(row) {
  const refunds = new Map(row.creditEntries.filter(e => e.kind === 'REFUND').map(e => [e.reversalOfId, e]));
  return row.creditEntries.filter(e => e.kind === 'USE' &&
    !(row.outgoing && e.allocation?.transferId === row.outgoing.id) && !verifiedReversal(e, refunds.get(e.id)));
}

function elapsed(start, date, expiry, freezes) {
  const end = date < expiry ? date : expiry;
  if (end <= start) return 0;
  const total = interval(start, end);
  return total.end - total.start - freezes.reduce((sum, f) => {
    if (f.startDate >= end) return sum;
    const days = interval(f.startDate, f.endExclusive < end ? f.endExclusive : end);
    return sum + days.end - days.start;
  }, 0);
}

// A transferred freeze is counted only in the grant where it ends. Replay the
// schedule, mapping retained copies to their persisted ids for the next step.
function replay(chain, other, asOf, candidate) {
  const previous = versions(chain[0]).at(-1)?.snapshot.corrected;
  const subscriptions = [], conversions = [], counted = [...other];
  let base = iso(chain[0].originalExpiryDate);
  let source = contract(chain[0]);
  let carry;
  let inherited = [];
  for (const [index, row] of chain.entries()) {
    const startDate = iso(row.startDate);
    const next = chain[index + 1];
    const c = row.outgoing;
    const instant = c?.confirmedAt ?? asOf;
    const date = studioDate(instant);
    requireHistory(instant <= asOf && instant >= row.activatedAt);
    const copies = new Set(chain[index - 1]?.freezes.map(f => f.transferredToId));
    const freezes = [...inherited, ...row.freezes.filter(f => !copies.has(f.id)).map(range)];
    if (row.id === candidate?.subscriptionId) {
      if (!row.freezeEligible || row.initialSessionLimit === 1) throw new Error('INELIGIBLE');
      if (candidate.startDate < startDate || candidate.startDate >= calculateEffectiveExpiry(base, freezes) ||
          (c && candidate.startDate > date)) throw new Error('OUTSIDE_VALIDITY');
      freezes.push({ id: 'omitted', startDate: candidate.startDate, endExclusive: candidate.endExclusive });
    }
    freezes.sort((a, b) => a.startDate.localeCompare(b.startDate) || a.id.localeCompare(b.id));
    const expiry = calculateEffectiveExpiry(base, freezes);
    if (!candidate) {
      requireHistory(row.freezes.every(f => iso(f.startDate) >= startDate &&
        (f.processedAt ? c && iso(f.startDate) > date : !c || iso(f.endExclusive) <= date)));
    }
    const uses = activeUses(row);
    const accessToday = [];
    if (uses.some(e => {
      const startsAt = scheduledUseStart(e, instant);
      const reservation = e.allocation?.reservation;
      const proof = attendanceEvidence(e, instant);
      if (proof?.accessedAt && studioDate(proof.accessedAt) === date) accessToday.push(proof.accessedAt);
      const future = !c && reservation && !e.allocation.endedAt && startsAt > instant && !proof?.accessedAt;
      const retainedPenalty = reservation?.cancellationOrigin === 'FREEZE' &&
        reservation.cancelledAt <= instant && reservation.cancelledAt < startsAt;
      if (future || retainedPenalty) return false;
      const day = studioDate(startsAt);
      return (c && startsAt > instant && !proof?.accessedAt) || (source.planType === 'UNLIMITED' && day === date && !proof) ||
        day < startDate || day >= expiry || freezes.some(f => f.startDate <= day && day < f.endExclusive);
    })) throw new Error('AMBIGUOUS_ACCESS');

    const state = { id: row.id, rootSubscriptionId: row.rootSubscriptionId, planType: row.planType,
      startDate, originalExpiryDate: base, freezes, activatedAt: row.activatedAt };
    // This historical projection has no replacedAt. Never pass it to a commercial write.
    const calendar = next && conversionValidity(state, next, instant, accessToday);
    if (calendar && source.planType === 'UNLIMITED') {
      requireHistory(calendar.consumedActiveDays + calendar.remainingActiveDays === source.units);
    }
    const consumed = source.planType === 'UNLIMITED'
      ? calendar?.consumedActiveDays ?? elapsed(startDate, date, expiry, freezes) + Number(accessToday.length > 0) : uses.length;
    requireHistory(consumed >= 0 && consumed <= source.units);
    subscriptions.push({ subscriptionId: row.id, planType: row.planType, startDate,
      originalExpiryDate: base, effectiveExpiryDate: expiry, state: getSubscriptionState(state, date),
      grantedUnits: source.units, consumedUnits: consumed, remainingUnits: source.units - consumed,
      contractValue: fraction(source.contractValue), referencePrice: money(source.referencePrice), referenceDays: source.referenceDays ?? null, freezes,
      resetApplied: chain[index - 1]?.outgoing.resetApplied ?? false });
    if (!next) {
      counted.push(...freezes);
      break;
    }
    counted.push(...freezes.filter(f => f.endExclusive <= date));
    const destination = contract(next);
    if (next.planType === 'UNLIMITED') {
      destination.units = calendar.target.grantedActiveDays;
      destination.referenceDays = calendar.target.referenceDays;
    }
    const quote = priceConversion(source, consumed, destination, carry);
    const saved = previous?.conversions[index];
    if (!candidate && !saved) verifyConversion(row, next, calendar, quote, consumed);
    const { difference, previousRemainder, remainder, unusedValue, consumedValue, unitValue } = quote;
    const exact = { difference, previousRemainder, remainder, unusedValue, consumedValue, unitValue,
      sourceContractValue: source.contractValue, targetContractValue: quote.target.contractValue };
    conversions.push({ conversionId: c.id, sourceId: row.id, targetId: next.id, confirmedAt: instant,
      sourceExpiry: expiry, targetExpiry: calendar.effectiveExpiry, consumedUnits: consumed,
      resetApplied: calendar.resetApplied, settlement: money(quote.settlement),
      exactBani: Object.fromEntries(Object.entries(exact).map(([k, v]) => [k, fraction(v)])),
      transferred: calendar.target.freezes, cancelled: calendar.cancelledFreezes });
    if (!candidate && saved) {
      // Snapshot dates are ISO strings after persistence. Freeze array order is contractual.
      requireHistory(isDeepStrictEqual(saved, JSON.parse(JSON.stringify(conversions.at(-1)))));
    }
    inherited = calendar.target.freezes.map(f => ({ ...f,
      id: row.freezes.find(x => x.id === f.id)?.transferredToId ?? f.id }));
    base = calendar.target.originalExpiryDate;
    source = quote.target;
    carry = remainder;
  }
  return { rootSubscriptionId: chain[0].id, currentSubscriptionId: chain.at(-1).id, currency: chain[0].currency,
    subscriptions, conversions, annualFreezeUsage: annualUsage(counted, freezePolicy.maxDays) };
}

function cents(value) {
  return BigInt(value.replace('.', ''));
}

// D-061: settlement already includes carry. Never add grant or remainder deltas.
export function aggregateSettlements(changes) {
  const ids = new Set();
  let total = 0n, positive = false, negative = false;
  for (const { conversionId, difference } of changes) {
    requireHistory(conversionId && !ids.has(conversionId));
    ids.add(conversionId);
    const delta = cents(difference);
    total += delta;
    positive ||= delta > 0n;
    negative ||= delta < 0n;
  }
  return { economicDecisionRequired: false, economicDifference: money(total), mixedSigns: positive && negative };
}

function compare(before, corrected, basis, start) {
  const settlementChanges = corrected.conversions.slice(start).map((c, i) => {
    const prior = before.conversions[start + i].settlement;
    return { conversionId: c.conversionId, before: prior, corrected: c.settlement,
      difference: money(cents(c.settlement) - cents(prior)) };
  });
  const economic = aggregateSettlements(settlementChanges);
  const position = { netFinancialBalance: basis.netFinancialBalance, financialDeficit: basis.financialDeficit,
    totalRefundObligations: basis.totalRefundObligations, outstandingRefunds: basis.outstandingRefunds,
    netCashFlow: basis.netCashFlow, refundable: basis.refundable };
  before.financialPosition = position;
  const delta = cents(economic.economicDifference);
  const effects = { settlementChanges, ...economic };
  const refund = delta < 0n ? -delta : 0n;
  const net = cents(position.netFinancialBalance) - refund;
  corrected.financialPosition = { ...position, netFinancialBalance: money(net),
    financialDeficit: money(net < 0n ? -net : 0n), refundable: money(net > 0n ? net : 0n),
    totalRefundObligations: money(cents(position.totalRefundObligations) + refund),
    outstandingRefunds: money(cents(position.outstandingRefunds) + refund) };
  return { ...effects, additionalRefundObligations: money(refund),
    additionalCollectionsRequired: money(delta > 0n ? delta : 0n) };
}

export function reconstruct(rows, other, input, asOf) {
  const chain = orderedChain(rows);
  const root = chain[0];
  const start = chain.findIndex(row => row.id === input.subscriptionId);
  requireHistory(start >= 0 && iso(root.originalExpiryDate) ===
    calculateOriginalExpiry(iso(root.startDate), root.validityValue, root.validityUnit));
  if (input.startDate >= studioDate(asOf)) throw new Error('INVALID_DATE');
  const basis = chainBasis(chain, { asOf });
  requireHistory(basis.refundable != null && basis.subscriptionId === chain.at(-1).id);
  // Independent purchases affect only the years whose totals can change.
  const before = replay(chain, other, asOf);
  const corrected = replay(chain, other, asOf, input);
  validateFreeze(input, before.subscriptions[start].freezes, freezePolicy, input, corrected.annualFreezeUsage);
  const years = new Set(annualUsage([input], freezePolicy.maxDays).map(y => y.year));
  const previous = new Map(before.annualFreezeUsage.map(y => [y.year, y.usedDays]));
  for (const y of corrected.annualFreezeUsage) {
    if (y.usedDays !== (previous.get(y.year) ?? 0)) {
      years.add(y.year);
      if (y.usedDays > freezePolicy.maxDays && y.usedDays > (previous.get(y.year) ?? 0) &&
          !input.overrideAnnualLimit) throw new Error('MAX_DAYS');
    }
  }
  for (const view of [before, corrected]) {
    view.annualFreezeUsage = view.annualFreezeUsage.filter(y => years.has(y.year));
  }
  const effects = compare(before, corrected, basis, start);
  return { before, corrected, effects };
}
