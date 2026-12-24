import { versions, projectGrant } from './contract-corrections.js';
import { lockOperator, permits } from './authorization.js';
import { priceConversion } from './conversion-pricing.js';
import { activateSubscription, iso, isUuid, lockMember, requireMember, studioDate } from './subscriptions.js';

export function bani(value) {
  if (!value?.isFinite() || value.decimalPlaces() > 2) throw new Error('INSUFFICIENT_BASIS');
  return BigInt(value.toFixed(2).replace('.', ''));
}

export function money(n) {
  if (n < 0n) return '-' + money(-n);
  const digits = n.toString().padStart(3, '0');
  return digits.slice(0, -2) + '.' + digits.slice(-2);
}

export function contract(row) {
  if (!row.contractNumerator || !row.contractDenominator) throw new Error('INSUFFICIENT_BASIS');
  return {
    planType: row.planType, referencePrice: bani(row.referencePrice),
    units: row.planType === 'UNLIMITED' ? row.grantedActiveDays : row.initialSessionLimit,
    referenceDays: row.referenceDays,
    contractValue: { numerator: BigInt(row.contractNumerator.toFixed()), denominator: BigInt(row.contractDenominator.toFixed()) },
  };
}

function matches(value, numerator, denominator) {
  return value.numerator * BigInt(denominator.toFixed()) === value.denominator * BigInt(numerator.toFixed());
}

export function initialReceipts(row) {
  return row.financialEntries.filter(e => !e.conversionId && !e.resolvedAdjustment &&
    e.kind === 'COLLECTION' && !e.adjustments.some(a => a.snapshot?.action === 'REPORT'));
}

function sameMovement(a, b) {
  return a.id === b.id && a.kind === b.kind && a.currency === b.currency &&
    a.subscriptionId === b.subscriptionId && a.conversionId === b.conversionId &&
    bani(a.amount) === bani(b.amount) && a.occurredAt?.getTime() === b.occurredAt?.getTime();
}

// REPORT reserves its own receipt and optional return, never a contractual obligation.
// Only the subscription's entries establish that cash moved; nested copies must agree.
function classifyInitialMovements(root) {
  const entries = new Map();
  const reports = new Map();
  for (const item of root.adjustments) {
    if (item.snapshot?.action !== 'REPORT') continue;
    if (!nonempty(item.id) || reports.has(item.id) || item.subscriptionId !== root.id ||
        item.currency !== root.currency || item.conversionId || bani(item.amount) >= 0n) return null;
    reports.set(item.id, item);
  }
  for (const entry of root.financialEntries) {
    const links = entry.adjustments.filter(a => a.snapshot?.action === 'REPORT');
    const resolved = entry.resolvedAdjustment;
    if (links.length > 1 || (links.length && reports.get(links[0].id)?.originalEntryId !== entry.id) ||
        (resolved?.snapshot?.action === 'REPORT' && reports.get(resolved.id)?.settlementId !== entry.id)) return null;
    const previous = entries.get(entry.id);
    if (previous && (!sameMovement(previous, entry) ||
        previous.resolvedAdjustment?.id !== resolved?.id ||
        previous.resolvedAdjustment?.snapshot?.action !== resolved?.snapshot?.action ||
        previous.adjustments.find(a => a.snapshot?.action === 'REPORT')?.id !== links[0]?.id)) return null;
    if (entry.id != null) entries.set(entry.id, entry);
  }
  const incidents = new Map();
  for (const report of reports.values()) {
    const receipt = entries.get(report.originalEntryId);
    const received = receipt?.occurredAt?.getTime?.();
    if (!Number.isFinite(received) || !nonempty(receipt.id) || incidents.has(receipt.id) || receipt.kind !== 'COLLECTION' ||
        receipt.conversionId || receipt.resolvedAdjustment || receipt.currency !== root.currency ||
        (receipt.subscriptionId != null && receipt.subscriptionId !== root.id) ||
        !receipt.adjustments.some(a => a.id === report.id && a.snapshot?.action === 'REPORT') ||
        bani(receipt.amount) !== -bani(report.amount) ||
        (report.originalEntry && !sameMovement(receipt, report.originalEntry))) return null;
    incidents.set(receipt.id, receipt);
    if (report.settlementId == null) {
      if (report.settlement) return null;
      continue;
    }
    const refund = entries.get(report.settlementId);
    if (!refund || !nonempty(refund.id) || incidents.has(refund.id) ||
        refund.resolvedAdjustment?.id !== report.id || refund.resolvedAdjustment.snapshot?.action !== 'REPORT' ||
        !matchesSettlement(refund, report, { difference: bani(report.amount), approved: received }) ||
        (report.settlement && !sameMovement(refund, report.settlement))) return null;
    incidents.set(refund.id, refund);
  }
  const contractual = [];
  for (const entry of root.financialEntries) {
    if (incidents.has(entry.id)) continue;
    if (entry.resolvedAdjustment?.snapshot?.action === 'REPORT' ||
        entry.adjustments.some(a => a.snapshot?.action === 'REPORT')) return null;
    contractual.push(entry);
  }
  return { incidents, contractual };
}

// A pending obligation already reserves the money. Its eventual payment is not a second debit.
function documented(change, amount) {
  const { movement, refund, currency } = change;
  if (amount === 0n) return !movement && !refund;
  if (amount > 0n) return !refund && movement?.kind === 'COLLECTION' &&
    movement.currency === currency && bani(movement.amount) === amount;
  return refund?.currency === currency && bani(refund.amount) === -amount &&
    (refund.settlementId ? movement?.id === refund.settlementId && movement.kind === 'REFUND' &&
      movement.currency === currency && bani(movement.amount) === -amount : !movement);
}

// A signed correction of the initial settlement must preserve the purchased rights.
// Approval is an input to this calculation, not an authorization granted here.
function initialCorrection(root, receipts, item) {
  const { originalEntryId, before, corrected, calculation, approval, action } = item.snapshot ?? {};
  const receipt = receipts.find(entry => entry.id === originalEntryId);
  if (item.contractCorrection) {
    const { identity, version, kind } = item.snapshot;
    const approved = item.recordedAt.getTime();
    if (version !== 1 || kind !== 'OMITTED_FREEZE' || action !== 'RETROACTIVE' ||
        identity.adjustmentId !== item.id || item.originalEntryId !== originalEntryId || !receipt ||
        root.id !== item.subscriptionId || root.currency !== item.currency || item.conversionId ||
        item.operatorId !== approval.operatorId || approval.role !== 'MANAGER' ||
        approved !== Date.parse(approval.approvedAt) || approved < receipt.occurredAt.getTime() ||
        !receipt.adjustments.some(link => link.id === item.id)) return null;
    const difference = bani(item.amount);
    const deltas = calculation.settlementChanges;
    const start = before.subscriptions.findIndex(s => s.subscriptionId === item.snapshot.request.subscriptionId);
    if (start < 0 || deltas.length !== before.conversions.length - start ||
        corrected.conversions.length !== before.conversions.length) return null;
    let sum = 0n;
    for (const [i, delta] of deltas.entries()) {
      const prior = before.conversions[start + i], after = corrected.conversions[start + i];
      if (prior.conversionId !== delta.conversionId || after.conversionId !== delta.conversionId ||
          prior.settlement !== delta.before || after.settlement !== delta.corrected) return null;
      const change = BigInt(after.settlement.replace('.', '')) - BigInt(prior.settlement.replace('.', ''));
      if (money(change) !== delta.difference) return null;
      sum += change;
    }
    return sum === difference && money(sum) === calculation.economicDifference ? { approved, difference } : null;
  }
  if (action !== 'RETROACTIVE' || !nonempty(item.id) || !nonempty(originalEntryId) || !receipt ||
      item.originalEntryId !== originalEntryId || item.subscriptionId !== root.id ||
      item.currency !== root.currency || item.conversionId ||
      !receipt.adjustments.some(link => link.id === item.id) || !nonempty(item.reason) ||
      approval?.role !== 'MANAGER' || !nonempty(approval.operatorId) || !nonempty(approval.approvedAt) ||
      (item.operatorId != null && item.operatorId !== approval.operatorId)) return null;

  const approved = Date.parse(approval.approvedAt);
  if (!Number.isFinite(approved) || !Number.isFinite(receipt.occurredAt?.getTime()) ||
      approved < receipt.occurredAt.getTime() ||
      (item.approvedAt != null && item.approvedAt.getTime?.() !== approved)) return null;

  const states = [before, corrected];
  if (states.some(state => typeof state?.settlement !== 'string' ||
      !/^-?\d+\.\d{2}$/.test(state.settlement) || state.units !== root.initialSessionLimit ||
      state.referencePrice !== money(bani(root.referencePrice)))) return null;
  const [prior, after] = states.map(state => BigInt(state.settlement.replace('.', '')));
  const difference = after - prior;
  if (before.settlement !== money(prior) || corrected.settlement !== money(after) ||
      difference !== bani(item.amount) || calculation?.difference !== money(difference)) return null;
  return { prior, after, difference, approved };
}

function matchesSettlement(entry, item, change) {
  const { difference, approved } = change;
  return difference !== 0n && entry?.id === item.settlementId &&
    entry.kind === (difference < 0n ? 'REFUND' : 'COLLECTION') && !entry.conversionId &&
    (entry.subscriptionId == null || entry.subscriptionId === item.subscriptionId) &&
    entry.currency === item.currency && bani(entry.amount) === (difference < 0n ? -difference : difference) &&
    entry.occurredAt?.getTime() >= approved;
}

// The subscription's entries are authoritative. An included settlement is another
// view of the same payment and cannot replace a missing movement.
function adjustmentPayments(root, receipts, changes) {
  const payments = new Map();
  const initial = new Set(receipts.map(entry => entry.id));
  for (const entry of root.financialEntries) {
    if (!entry.resolvedAdjustment) continue;
    const item = entry.resolvedAdjustment;
    const change = changes.get(item.id);
    if (!change || item.snapshot?.action !== 'RETROACTIVE' || item.subscriptionId !== root.id ||
        item.currency !== root.currency || bani(item.amount) !== change.difference ||
        !nonempty(entry.id) || initial.has(entry.id) ||
        !matchesSettlement(entry, item, change)) return null;
    const previous = payments.get(entry.id);
    if (previous && (previous.resolvedAdjustment.id !== item.id ||
        previous.occurredAt.getTime() !== entry.occurredAt.getTime())) return null;
    payments.set(entry.id, entry);
  }
  let paid = 0n, received = 0n;
  for (const item of root.adjustments) {
    if (item.settlementId == null) {
      if (item.settlement) return null;
      continue;
    }
    const entry = payments.get(item.settlementId);
    if (!entry || entry.resolvedAdjustment.id !== item.id ||
        !matchesSettlement(entry, item, changes.get(item.id))) return null;
    if (item.settlement && (!matchesSettlement(item.settlement, item, changes.get(item.id)) ||
        item.settlement.occurredAt.getTime() !== entry.occurredAt.getTime())) return null;
    if (entry.kind === 'COLLECTION') received += bani(entry.amount);
    else paid += bani(entry.amount);
    changes.get(item.id).payment = entry;
    payments.delete(entry.id);
  }
  return payments.size === 0 ? { paid, received } : null;
}

// When several changes start at the same state, taking a final departure
// too early would strand the others. Only a path back can precede them.
function canReturn(change, outgoing) {
  const reachable = new Set([change.after]);
  for (const state of reachable) {
    if (state === change.prior) return true;
    for (const next of outgoing.get(state) ?? []) reachable.add(next.after);
  }
  return false;
}

function uniqueSequence(changes) {
  let state = 0n;
  const groups = Map.groupBy(changes, change => change.approved);
  for (const time of [...groups.keys()].sort((a, b) => a - b)) {
    const outgoing = Map.groupBy(groups.get(time), change => change.prior);
    for (let remaining = groups.get(time).length; remaining > 0; remaining--) {
      const options = outgoing.get(state);
      if (!options?.length) return false;
      const candidates = options.length === 1 ? options : options.filter(change => canReturn(change, outgoing));
      if (candidates.length !== 1) return false;
      const [next] = candidates;
      options.splice(options.indexOf(next), 1);
      state = next.after;
    }
  }
  return true;
}

function paymentsOf({ payment, regularizationSettlements = [] }) {
  return payment ? [payment] : regularizationSettlements;
}

export function settledBani(payments, accepts = () => true) {
  return payments.reduce((total, entry) => total + (accepts(entry) ? bani(entry.amount) : 0n), 0n);
}

function initialObligations(root, receipts) {
  const byId = new Map();
  let recognized = 0n;
  for (const item of root.adjustments) {
    if (item.snapshot?.action === 'REPORT') continue;
    const change = initialCorrection(root, receipts, item);
    if (!change || byId.has(item.id)) return null;
    byId.set(item.id, { ...change, regularizationSettlements: item.regularizationSettlements });
    if (change.difference < 0n) recognized -= change.difference;
  }
  const corrections = versions(root);
  if (corrections.length ? corrections.length !== byId.size : !uniqueSequence(byId.values())) return null;
  const payments = adjustmentPayments(root, receipts, byId);
  return payments && { recognized, ...payments, changes: byId };
}

// Follow links, not timestamps (several conversions can occur on the same day).
function verifiedBalance(rows, root, collected, verifiedInitial, history) {
  const corrected = new Map(versions(root).map(a => [a.contractCorrection.subscriptionId, a.contractCorrection]));
  const grants = new Map(rows.map(row => [row.id, row]));
  let current = root, balance = collected, carry;
  const initial = contract(root);
  if (initial.referencePrice !== collected ||
      initial.contractValue.numerator !== collected * initial.contractValue.denominator) return null;
  while (current && grants.delete(current.id)) {
    if (current.currency !== root.currency || current.rootSubscriptionId !== root.id ||
        (current !== root && initialReceipts(current).length)) return null;
    // Unverified corrections cannot be silently ignored or turned into spendable funds.
    if ((!verifiedInitial && current.adjustments.some(a => a.snapshot?.action !== 'REPORT')) ||
        current.financialEntries.some(e => e.currency !== root.currency ||
          (!e.conversionId && e.kind === 'REFUND' && !e.resolvedAdjustment))) return null;
    const change = current.outgoing;
    if (!change) return grants.size ? null : { balance, subscriptionId: current.id };
    const next = grants.get(change.targetId);
    if (!next || change.currency !== root.currency) return null;
    const revision = corrected.get(current.id);
    if ((change.snapshot?.correctionId ?? null) !== (revision?.adjustmentId ?? null)) return null;
    if (revision) carry = { numerator: BigInt(revision.remainderNumerator.toFixed()),
      denominator: BigInt(revision.remainderDenominator.toFixed()) };
    const source = contract(projectGrant(current, revision)), target = contract(next);
    if (change.grantedUnits !== source.units || bani(change.sourceReferencePrice) !== source.referencePrice ||
        bani(change.targetReferencePrice) !== target.referencePrice) return null;
    const quote = priceConversion(source, change.consumedUnits, target, carry);
    if (!matches(quote.target.contractValue, next.contractNumerator, next.contractDenominator) ||
        !matches(quote.difference, change.differenceNumerator, change.differenceDenominator) ||
        !matches(quote.remainder, change.remainderNumerator, change.remainderDenominator) ||
        quote.settlement !== bani(change.settlement) || !documented(change, quote.settlement)) return null;
    balance += quote.settlement;
    if (history) history.push(change);
    else if (balance < 0n) return null;
    carry = quote.remainder;
    current = next;
  }
  return null;
}

function registeredBy(payment, instant) {
  return payment.recordedAt instanceof Date && payment.recordedAt.getTime() <= instant.getTime();
}

// Follow the already priced chain. Check the cap at each confirmation,
// before any later correction or receipt can change the available funds.
function conversionHistory(chain, entries, initial, corrections, price) {
  const events = [];
  const ids = new Set();
  let previous = -Infinity;
  for (const entry of initial.values()) previous = Math.max(previous, entry.occurredAt.getTime());
  let balance = price;
  for (const change of chain) {
    const { id, confirmedAt, refund, movement } = change;
    const approved = confirmedAt?.getTime();
    const difference = bani(change.settlement);
    if (!nonempty(id) || ids.has(id) || !Number.isFinite(approved) || approved < previous ||
        (change.effectiveDate && iso(change.effectiveDate) !== studioDate(confirmedAt))) return null;
    ids.add(id);
    previous = approved;
    if (refund && (!nonempty(refund.id) || refund.conversionId !== id || refund.confirmedAt?.getTime() !== approved ||
        !Number.isFinite(refund.dueDate?.getTime()) || iso(refund.dueDate) !== refundDue(approved))) return null;
    const payment = movement && entries.get(movement.id);
    if (movement) {
      if (!payment || payment.conversionId !== id ||
          (payment.subscriptionId !== change.targetId && payment.subscriptionId !== change.sourceId) || !sameMovement(payment, movement) ||
          !Number.isFinite(payment.occurredAt?.getTime()) || payment.occurredAt < confirmedAt ||
          (difference > 0n && payment.occurredAt.getTime() !== approved) ||
          (refund?.settlement && !sameMovement(payment, refund.settlement))) return null;
      entries.delete(payment.id);
    } else if (refund?.settlement) return null;

    let available = balance;
    for (const correction of corrections) {
      if (correction.approved > approved) continue;
      if (correction.approved === approved && correction.difference !== 0n) return null;
      if (correction.difference > 0n && settledBani(paymentsOf(correction),
        payment => payment.occurredAt < confirmedAt && registeredBy(payment, confirmedAt)) !== correction.difference) return null;
      available += correction.difference;
    }
    if (difference < 0n && available + difference < 0n) return null;
    balance += difference;
    events.push({ approved, difference, payment, regularizationSettlements: refund?.regularizationSettlements, targetId: change.targetId });
  }
  return entries.size ? null : events;
}

// Validate the full evidence first. A future settlement remains linked even
// when it has no economic effect yet at the requested instant.
function historicalBasis(rows, root, receipts, result, asOf, confirming) {
  const cutoff = asOf instanceof Date ? asOf.getTime() : NaN;
  if (!Number.isFinite(cutoff)) throw new Error('INVALID_DATE');
  const failure = { ...result, collected: null, fullyPaid: false };
  if (!result.fullyPaid || root.id !== root.rootSubscriptionId ||
      new Set(rows.map(row => row.id)).size !== rows.length) return failure;
  const initial = new Map(), incidents = new Map(), conversions = new Map();
  const ids = new Map();
  let obligations;
  for (const row of rows) {
    if (row.outgoing && row.outgoing.sourceId !== row.id) return failure;
    const movements = classifyInitialMovements(row);
    if (!movements) return failure;
    for (const entry of row.financialEntries) {
      if (!nonempty(entry.id) || !Number.isFinite(entry.occurredAt?.getTime()) ||
          (entry.subscriptionId != null && entry.subscriptionId !== row.id) ||
          (ids.has(entry.id) && ids.get(entry.id) !== row.id) || bani(entry.amount) <= 0n) return failure;
      ids.set(entry.id, row.id);
    }
    for (const [id, entry] of movements.incidents) incidents.set(id, entry);
    const adjustments = row.adjustments.filter(a => a.snapshot?.action !== 'REPORT');
    const financialEntries = [];
    for (const entry of movements.contractual) {
      if (entry.conversionId) {
        if (entry.resolvedAdjustment) return failure;
        conversions.set(entry.id, entry);
      } else {
        if (row !== root) return failure;
        if (receipts.includes(entry)) initial.set(entry.id, entry);
        else if (entry.resolvedAdjustment?.snapshot?.action !== 'RETROACTIVE') return failure;
        financialEntries.push(entry);
      }
    }
    if (row !== root && adjustments.length) return failure;
    if (row === root) {
      obligations = initialObligations({ ...root, financialEntries, adjustments }, receipts);
      if (!obligations) return failure;
      for (const item of adjustments) {
        const { approved, difference } = obligations.changes.get(item.id);
        if (!/(Z|[+-]\d\d:\d\d)$/.test(item.snapshot.approval.approvedAt) ||
            (item.dueDate != null && (difference >= 0n || !Number.isFinite(item.dueDate.getTime?.()) ||
              iso(item.dueDate) !== refundDue(approved)))) return failure;
      }
    }
  }
  const chain = [];
  const price = bani(root.purchasePrice);
  if (!verifiedBalance(rows, root, price, true, chain)) return failure;
  const corrections = [...obligations.changes.values()];
  const events = conversionHistory(chain, conversions, initial, corrections, price);
  if (!events) return failure;
  // D-057 requires both effective collection and registration. The economic
  // cash totals below still follow occurredAt alone (D-056).
  const unpaidPositiveAdjustment = corrections.some(change =>
    change.approved <= cutoff && change.difference > 0n && settledBani(paymentsOf(change),
      payment => payment.occurredAt <= asOf && registeredBy(payment, asOf)) !== change.difference);
  // C-014: a new confirmation must be replayable by conversionHistory.
  // Registration may coincide with confirmation, economic events must precede it.
  if (confirming && !unpaidPositiveAdjustment && corrections.some(change =>
    (change.difference !== 0n && change.approved === cutoff) || (change.approved < cutoff && change.difference > 0n &&
      paymentsOf(change).some(payment => payment.occurredAt.getTime() === cutoff)))) return failure;
  let subscriptionId = root.id;
  let collected = 0n;
  for (const entry of initial.values()) {
    if (entry.occurredAt.getTime() <= cutoff) collected += bani(entry.amount);
  }
  const today = studioDate(asOf);
  let recognized = 0n, paid = 0n, received = 0n, overdue = 0n;
  for (const change of [...corrections, ...events]) {
    const { difference, approved } = change;
    if (approved > cutoff) continue;
    if (change.targetId) subscriptionId = change.targetId;
    const paidAmount = settledBani(paymentsOf(change), payment => payment.occurredAt.getTime() <= cutoff);
    if (difference < 0n) {
      recognized -= difference;
      paid += paidAmount;
      if (today > refundDue(approved)) overdue += -difference - paidAmount;
    } else if (difference > 0n) received += paidAmount;
  }
  let totalCollected = collected + received, totalRefunded = paid;
  for (const entry of incidents.values()) {
    if (entry.occurredAt.getTime() > cutoff) continue;
    if (entry.kind === 'COLLECTION') totalCollected += bani(entry.amount);
    else totalRefunded += bani(entry.amount);
  }
  for (const row of rows) {
    for (const item of row.adjustments) {
      if (item.snapshot?.action === 'REPORT') {
        totalRefunded += settledBani(item.regularizationSettlements ?? [], payment => payment.occurredAt <= asOf);
      }
    }
  }
  const net = collected + received - recognized;
  const fullyPaid = collected === price;
  return { ...result, subscriptionId, collected: money(collected), fullyPaid, unpaidPositiveAdjustment,
    refundable: fullyPaid ? money(net > 0n ? net : 0n) : null,
    netFinancialBalance: money(net), financialDeficit: money(net < 0n ? -net : 0n),
    totalRefundObligations: money(recognized), paidRefundObligations: money(paid),
    outstandingRefunds: money(recognized - paid), overdueRefunds: money(overdue),
    totalCollected: money(totalCollected), totalRefunded: money(totalRefunded),
    netCashFlow: money(totalCollected - totalRefunded) };
}

// UTC arithmetic on a civil date preserves the local day across DST changes.
export function refundDue(approved) {
  const date = new Date(studioDate(new Date(approved)));
  date.setUTCDate(date.getUTCDate() + 9);
  return iso(date);
}

export function chainBasis(rows, { asOf, confirming = false } = {}) {
  const root = rows.find(row => row.id === row.rootSubscriptionId) ?? rows[0];
  const receipts = initialReceipts(root);
  const seen = new Map();
  let collected = 0n, conflictingReceipt = false;
  for (const entry of receipts) {
    const previous = seen.get(entry.id);
    if (previous) {
      if (!sameMovement(previous, entry)) conflictingReceipt = true;
      continue;
    }
    if (entry.id != null) seen.set(entry.id, entry);
    collected += bani(entry.amount);
  }
  const result = { subscriptionId: root.id, rootSubscriptionId: root.rootSubscriptionId,
    currency: root.currency, collected: money(collected), fullyPaid: false, refundable: null };
  try {
    result.fullyPaid = !conflictingReceipt && collected > 0n && collected === bani(root.purchasePrice) &&
      receipts.every(e => e.currency === root.currency);
    const hasRegularizations = rows.some(row => row.outgoing?.refund?.regularizationSettlements?.length ||
      row.adjustments.some(item => item.regularizationSettlements?.length));
    if (asOf === undefined && (root.adjustments.some(a => a.contractCorrection) || hasRegularizations)) {
      // Aggregate callers include all known events independently of the wall clock.
      const last = rows.reduce((time, row) => Math.max(time, row.outgoing?.confirmedAt?.getTime() ?? 0,
        ...row.adjustments.map(a => a.recordedAt.getTime()),
        ...(row.outgoing?.refund?.regularizationSettlements ?? []).map(entry => +entry.recordedAt),
        ...row.adjustments.flatMap(a => (a.regularizationSettlements ?? []).map(entry => +entry.recordedAt)),
        ...row.financialEntries.flatMap(e => [+e.occurredAt, +e.recordedAt])), 0);
      return historicalBasis(rows, root, receipts, result, new Date(last), confirming);
    }
    if (asOf !== undefined) return historicalBasis(rows, root, receipts, result, asOf, confirming);
    if (result.fullyPaid && root.id === root.rootSubscriptionId) {
      const single = rows.length === 1 && !root.outgoing;
      const movements = single ? classifyInitialMovements(root) : null;
      if (single && !movements) return result;
      const initialChain = single && receipts.length + movements.contractual.filter(e =>
        e.resolvedAdjustment?.snapshot?.action === 'RETROACTIVE').length === movements.contractual.length;
      const obligations = initialChain ? initialObligations({
        ...root, financialEntries: movements.contractual,
        adjustments: root.adjustments.filter(a => a.snapshot?.action !== 'REPORT'),
      }, receipts) : { recognized: 0n, paid: 0n, received: 0n };
      if (obligations === null) return result;
      const verified = verifiedBalance(rows, root, collected, initialChain);
      if (!verified) return result;
      // Recognition reduces contractual funds once. Payment only reduces cash and outstanding debt.
      const { recognized, paid, received } = obligations;
      const net = verified.balance + received - recognized;
      result.subscriptionId = verified.subscriptionId;
      result.refundable = money(net > 0n ? net : 0n);
      if (initialChain) Object.assign(result, {
        totalRefundObligations: money(recognized), paidRefundObligations: money(paid),
        outstandingRefunds: money(recognized - paid),
        netFinancialBalance: money(net), financialDeficit: money(net < 0n ? -net : 0n),
      });
      if (initialChain) {
        let totalCollected = collected + received;
        let totalRefunded = paid;
        for (const entry of movements.incidents.values()) {
          if (entry.kind === 'COLLECTION') totalCollected += bani(entry.amount);
          if (entry.kind === 'REFUND') totalRefunded += bani(entry.amount);
        }
        result.totalCollected = money(totalCollected);
        result.totalRefunded = money(totalRefunded);
        result.netCashFlow = money(totalCollected - totalRefunded);
      }
    }
  } catch (error) {
    if (!['INSUFFICIENT_BASIS', 'INVALID_PRODUCT', 'INVALID_REFERENCE_DAYS', 'INVALID_CONTRACT',
      'INVALID_CONSUMPTION', 'SUBSCRIPTION_EXHAUSTED'].includes(error.message)) throw error;
    if (asOf !== undefined) return { ...result, collected: null, fullyPaid: false };
  }
  return result;
}

const include = {
  financialEntries: { include: { adjustments: true, resolvedAdjustment: true } },
  outgoing: { include: { movement: true, refund: { include: { regularizationSettlements: true } } } },
  adjustments: { include: { contractCorrection: true, regularizationSettlements: true } },
};

export { include as financialRelations };

// Read the entire verified chain in the caller's transaction, using the
// same instant as the contract and validity calculation.
export async function conversionBasis(tx, source, asOf, { confirming = false } = {}) {
  if (!source?.rootSubscriptionId) throw new Error('INSUFFICIENT_BASIS');
  const rows = await tx.subscription.findMany({ where: {
    accountId: source.accountId, rootSubscriptionId: source.rootSubscriptionId,
  }, include });
  const result = chainBasis(rows, { asOf, confirming });
  if (result.subscriptionId !== source.id || !result.fullyPaid || result.refundable == null) {
    throw new Error('INSUFFICIENT_BASIS');
  }
  return {
    available: BigInt(result.refundable.replace('.', '')),
    unpaidPositiveAdjustment: result.unpaidPositiveAdjustment,
    balance: result.netFinancialBalance,
    obligations: result.totalRefundObligations,
  };
}

// Preserve the original BigInt and INSUFFICIENT_BASIS interface for direct callers.
export async function requireFinancialBasis(tx, subscriptionId, refundBani) {
  if (typeof refundBani !== 'bigint' || refundBani < 0n) throw new Error('INSUFFICIENT_BASIS');
  const source = await tx.subscription.findUnique({ where: { id: subscriptionId } });
  const basis = await conversionBasis(tx, source, new Date());
  if (basis.unpaidPositiveAdjustment || refundBani > basis.available) throw new Error('INSUFFICIENT_BASIS');
  return basis.available;
}

function view(entry) {
  const { id, operationKey, subscriptionId, operatorId, kind, amount, currency,
    occurredAt, recordedAt, evidence, conversionId } = entry;
  return { id, operationKey, subscriptionId, operatorId, kind, amount: amount.toFixed(2), currency,
    occurredAt, recordedAt, evidence, conversionId };
}

const staff = ['RECEPTIONIST', 'MANAGER'];

function nonempty(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function parseOperation(body, key, id) {
  const action = id ? 'COLLECT' : body.action;
  const fields = ['amount', 'currency', 'evidence', 'occurredAt'];
  if (!id) {
    fields.push('action', 'subscriptionId');
    if (action === 'REPORT') fields.push('originalOperationKey', 'reason');
    else if (action === 'SETTLE') fields.push('adjustmentId');
    else throw new Error('INVALID_REQUEST');
  }
  const subscriptionId = id ?? body.subscriptionId;
  if (!isUuid(key) || !isUuid(subscriptionId) || Object.keys(body).some(k => !fields.includes(k)) ||
      typeof body.amount !== 'string' || !/^(0|[1-9]\d*)\.\d{2}$/.test(body.amount) || body.amount === '0.00' ||
      typeof body.currency !== 'string' || !/^[A-Z]{3}$/.test(body.currency) ||
      (body.evidence !== undefined && !nonempty(body.evidence)) ||
      (action === 'REPORT' && (!isUuid(body.originalOperationKey) || !nonempty(body.reason))) ||
      (action === 'SETTLE' && !isUuid(body.adjustmentId))) throw new Error('INVALID_REQUEST');
  let occurredAt;
  if (!id || body.occurredAt !== undefined) {
    occurredAt = new Date(body.occurredAt);
    if (!nonempty(body.evidence) || !Number.isFinite(occurredAt.getTime()) ||
        occurredAt.toISOString() !== body.occurredAt || occurredAt > new Date()) throw new Error('INVALID_REQUEST');
  }
  return { action, operationKey: key.toLowerCase(), subscriptionId: subscriptionId.toLowerCase(),
    amount: body.amount, currency: body.currency, occurredAt, evidence: body.evidence?.trim() ?? null,
    reason: body.reason?.trim(), originalOperationKey: body.originalOperationKey?.toLowerCase(),
    adjustmentId: body.adjustmentId?.toLowerCase() };
}

function replay(entry, op) {
  const report = entry.adjustments.find(a => a.snapshot?.action === 'REPORT');
  const adjustment = report ?? entry.resolvedAdjustment;
  const action = report ? 'REPORT' : adjustment ? 'SETTLE' : 'COLLECT';
  if (entry.conversionId || action !== op.action || entry.subscriptionId !== op.subscriptionId ||
      entry.currency !== op.currency || entry.amount.toFixed(2) !== op.amount || entry.evidence !== op.evidence ||
      entry.occurredAt.getTime() !== (op.occurredAt ?? entry.recordedAt).getTime() ||
      (report && (report.reason !== op.reason || report.snapshot.originalOperationKey !== op.originalOperationKey)) ||
      (action === 'SETTLE' && adjustment.id !== op.adjustmentId)) throw new Error('KEY_CONFLICT');
  return { entry: view(entry), adjustmentId: adjustment?.id };
}

function checkPurchase(sub, op) {
  if ((sub.rootSubscriptionId && sub.rootSubscriptionId !== sub.id) ||
      (!sub.rootSubscriptionId && !op.occurredAt) || !sub.purchasePrice || sub.currency !== op.currency) {
    throw new Error('INSUFFICIENT_BASIS');
  }
  const receipts = initialReceipts(sub);
  const total = receipts.reduce((sum, e) => sum + bani(e.amount), BigInt(op.amount.replace('.', '')));
  if (receipts.some(e => e.currency !== sub.currency) || total > bani(sub.purchasePrice)) {
    throw new Error('INSUFFICIENT_BASIS');
  }
}

// C-018 may return an incident or collect a positive correction. Only
// C-016 settles a contractual debt, including on an idempotent retry.
async function checkAdjustment(tx, op, previous) {
  const adjustment = await tx.financialAdjustment.findUnique({
    where: { id: op.adjustmentId }, include: { originalEntry: true, contractCorrection: true },
  });
  if (!adjustment || adjustment.subscriptionId !== op.subscriptionId) throw new Error('ADJUSTMENT_NOT_FOUND');
  if (await tx.regularizationSettlement.count({ where: { adjustmentId: adjustment.id } })) throw new Error('KEY_CONFLICT');
  if (adjustment.settlementId !== (previous?.id ?? null)) throw new Error('KEY_CONFLICT');
  const original = adjustment.originalEntry;
  const incident = adjustment.snapshot?.action === 'REPORT' && adjustment.amount.lt(0) &&
    !adjustment.conversionId && original?.kind === 'COLLECTION' && !original.conversionId &&
    original.amount.equals(adjustment.amount.abs()) && original.operationKey === adjustment.operationKey;
  const positive = adjustment.snapshot?.action === 'RETROACTIVE' && adjustment.amount.gt(0);
  if (!incident && !positive) throw new Error('KEY_CONFLICT');
  if (adjustment.currency !== op.currency || !adjustment.amount.abs().equals(op.amount) ||
      (adjustment.originalEntry && op.occurredAt < adjustment.originalEntry.occurredAt)) {
    throw new Error('INSUFFICIENT_BASIS');
  }
  if (incident) return 'REFUND';
  if (previous) {
    // Check the original proof and payment, independently of subsequent balances.
    const root = await tx.subscription.findUnique({ where: { id: op.subscriptionId }, include });
    const change = root && root.rootSubscriptionId === root.id && initialCorrection(root, initialReceipts(root), adjustment);
    if (!change || !matchesSettlement(previous, adjustment, change)) throw new Error('KEY_CONFLICT');
    return 'COLLECTION';
  }
  const rows = await tx.subscription.findMany({ where: { rootSubscriptionId: op.subscriptionId }, include });
  if (!rows.length || chainBasis(rows, { asOf: new Date() }).refundable == null ||
      op.occurredAt < new Date(adjustment.snapshot.approval.approvedAt)) throw new Error('INSUFFICIENT_BASIS');
  return 'COLLECTION';
}

// Serialize identifiers in a stable order across members. An incident reserves the failed
// operation key, but never credits the original purchase or a later conversion.
export async function lockReferences(tx, op) {
  const keys = [op.operationKey, op.originalOperationKey, op.evidence && 'receipt:' + op.evidence];
  for (const key of keys.filter(Boolean).sort()) {
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${key}::text, 0))`;
  }
}

export async function checkReferences(tx, op) {
  const keys = [op.operationKey, op.originalOperationKey].filter(Boolean);
  if (await tx.financialAdjustment.findFirst({ where: { OR: keys.map(key => ({
    snapshot: { path: ['originalOperationKey'], equals: key },
  })) } })) throw new Error('KEY_CONFLICT');
  if (await tx.regularizationSettlement.findFirst({ where: { OR: [
    { operationKey: { in: keys } }, ...(op.evidence ? [{ evidence: op.evidence }] : []),
  ] } })) throw new Error('KEY_CONFLICT');
  if (op.evidence && await tx.financialEntry.findFirst({ where: { evidence: op.evidence } })) {
    throw new Error('KEY_CONFLICT');
  }
  if (op.originalOperationKey) {
    const where = { operationKey: op.originalOperationKey };
    // A successful approval owns its key even when it moved no cash.
    if (await tx.financialEntry.findFirst({ where }) || await tx.subscriptionConversion.findFirst({ where }) ||
        await tx.financialAdjustment.findFirst({ where: { ...where, contractCorrection: { isNot: null } } })) {
      throw new Error('KEY_CONFLICT');
    }
  }
}

export function recordFinancialOperation(db, context, body, key, id) {
  const op = parseOperation(body ?? {}, key, id);
  const roles = op.occurredAt ? ['MANAGER'] : staff;
  if (!permits(context, roles)) throw new Error('ACCESS_DENIED');
  const { subscriptionId, operationKey, amount, currency, evidence } = op;
  const operatorId = context.accountId;
  return db.$transaction(async tx => {
    const target = await tx.subscription.findUnique({ where: { id: subscriptionId }, select: { accountId: true } });
    if (!target) throw new Error('SUBSCRIPTION_NOT_FOUND');
    await lockReferences(tx, op);
    await lockMember(tx, target.accountId);
    await tx.$queryRaw`SELECT id FROM "Subscription" WHERE id = ${subscriptionId}::uuid FOR UPDATE`;
    if (!await lockOperator(tx, context)) throw new Error('ACCESS_DENIED');
    await requireMember(tx, target.accountId);
    const previous = await tx.financialEntry.findUnique({
      where: { operatorId_operationKey: { operatorId, operationKey } }, include: include.financialEntries.include,
    });
    if (previous) {
      const result = replay(previous, op);
      if (op.action === 'SETTLE') await checkAdjustment(tx, op, previous);
      return result;
    }
    await checkReferences(tx, op);
    if (await tx.financialAdjustment.findFirst({ where: { operatorId, operationKey,
      contractCorrection: { isNot: null } } })) throw new Error('KEY_CONFLICT');
    const sub = await tx.subscription.findUnique({ where: { id: subscriptionId }, include });
    if (!sub || sub.accountId !== target.accountId) throw new Error('SUBSCRIPTION_NOT_FOUND');
    if (op.action === 'REPORT' && sub.currency !== currency) throw new Error('INSUFFICIENT_BASIS');
    if (op.action === 'COLLECT') checkPurchase(sub, op);
    const kind = op.action === 'SETTLE' ? await checkAdjustment(tx, op) : 'COLLECTION';
    const recordedAt = new Date();
    const entry = await tx.financialEntry.create({ data: {
      subscriptionId, operationKey, operatorId, amount, currency, evidence, kind, recordedAt,
      occurredAt: op.occurredAt ?? recordedAt,
    } });
    let adjustmentId = op.adjustmentId;
    if (op.action === 'REPORT') {
      const adjustment = await tx.financialAdjustment.create({ data: {
        subscriptionId, operationKey, operatorId, originalEntryId: entry.id, reason: op.reason,
        amount: '-' + amount, currency, snapshot: { action: op.action, originalOperationKey: op.originalOperationKey },
      } });
      adjustmentId = adjustment.id;
    } else if (op.action === 'SETTLE') {
      const result = await tx.financialAdjustment.updateMany({
        where: { id: adjustmentId, settlementId: null }, data: { settlementId: entry.id },
      });
      if (!result.count) throw new Error('KEY_CONFLICT');
    }
    return { entry: view(entry), adjustmentId };
  }, { isolationLevel: 'ReadCommitted' });
}

export function activatePaidSubscription(db, context, memberId, planId, id, operationKey, payment) {
  if (!permits(context, staff)) throw new Error('ACCESS_DENIED');
  if (payment === undefined) throw new Error('PAYMENT_CONFIRMATION_REQUIRED');
  if (!payment || Array.isArray(payment) || typeof payment !== 'object' ||
      Object.keys(payment).some(name => !['amount', 'currency', 'evidence'].includes(name)) ||
      typeof payment.amount !== 'string' || !/^(0|[1-9]\d{0,14})\.\d{2}$/.test(payment.amount) ||
      payment.amount === '0.00' || typeof payment.currency !== 'string' || !/^[A-Z]{3}$/.test(payment.currency) ||
      (payment.evidence !== undefined && (typeof payment.evidence !== 'string' || !payment.evidence.trim()))) {
    throw new Error('INVALID_REQUEST');
  }
  const { amount, currency } = payment;
  const evidence = payment.evidence?.trim() ?? null;
  const operatorId = context.accountId;
  const key = { operatorId_operationKey: { operatorId, operationKey } };
  return db.$transaction(async tx => {
    await lockReferences(tx, { operationKey, evidence });
    const row = await activateSubscription(tx, memberId, planId, new Date(), id, context);
    const previous = await tx.financialEntry.findUnique({ where: key });
    if (previous) {
      if (previous.subscriptionId !== id || previous.kind !== 'COLLECTION' || previous.conversionId ||
          previous.amount.toFixed(2) !== amount || previous.currency !== currency || previous.evidence !== evidence ||
          +previous.occurredAt !== +row.activatedAt) throw new Error('KEY_CONFLICT');
      return { row, payment: view(previous) };
    }
    await checkReferences(tx, { operationKey, evidence });
    if (await tx.subscriptionConversion.findUnique({ where: key }) ||
        await tx.financialAdjustment.findUnique({ where: key }) ||
        await tx.financialEntry.count({ where: { subscriptionId: id } })) throw new Error('KEY_CONFLICT');
    if (row.purchasePrice.toFixed(2) !== amount || row.currency !== currency) throw new Error('PAYMENT_CONFIRMATION_REQUIRED');
    const entry = await tx.financialEntry.create({ data: { subscriptionId: id, operationKey, operatorId, amount,
      currency, evidence, kind: 'COLLECTION', occurredAt: row.activatedAt, recordedAt: row.activatedAt } });
    return { row, payment: view(entry) };
  }, { isolationLevel: 'ReadCommitted' });
}
