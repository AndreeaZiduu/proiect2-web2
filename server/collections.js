import { lockOperator, permits } from './authorization.js';
import { priceConversion } from './conversion-pricing.js';
import { isUuid, lockMember, requireMember } from './subscriptions.js';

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

function initialReceipts(row) {
  return row.financialEntries.filter(e => !e.conversionId && !e.resolvedAdjustment &&
    e.kind === 'COLLECTION' && !e.adjustments.some(a => a.snapshot?.action === 'REPORT'));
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

  const difference = bani(item.amount);
  if (difference > 0n || typeof before?.settlement !== 'string' ||
      !/^-?\d+\.\d{2}$/.test(before.settlement) || !corrected ||
      calculation?.difference !== money(difference) ||
      [before, corrected].some(state => state.units !== root.initialSessionLimit ||
        state.referencePrice !== money(bani(root.referencePrice)))) return null;
  const prior = BigInt(before.settlement.replace('.', ''));
  if (before.settlement !== money(prior) || corrected.settlement !== money(prior + difference)) return null;
  return { prior, difference, approved };
}

function matchesRefund(entry, item, change) {
  return entry?.id === item.settlementId && entry.kind === 'REFUND' && !entry.conversionId &&
    (entry.subscriptionId == null || entry.subscriptionId === item.subscriptionId) &&
    entry.currency === item.currency && bani(entry.amount) === -change.difference &&
    entry.occurredAt?.getTime() >= change.approved;
}

// The subscription's entries are authoritative. An included settlement is another
// view of the same payment and cannot replace a missing movement.
function paidObligations(root, receipts, changes) {
  const payments = new Map();
  const initial = new Set(receipts.map(entry => entry.id));
  for (const entry of root.financialEntries) {
    if (!entry.resolvedAdjustment) continue;
    const item = entry.resolvedAdjustment;
    const change = changes.get(item.id);
    if (!change || change.difference >= 0n || !nonempty(entry.id) || initial.has(entry.id) ||
        !matchesRefund(entry, item, change)) return null;
    const previous = payments.get(entry.id);
    if (previous && (previous.resolvedAdjustment.id !== item.id ||
        previous.occurredAt.getTime() !== entry.occurredAt.getTime())) return null;
    payments.set(entry.id, entry);
  }
  let paid = 0n;
  for (const item of root.adjustments) {
    if (item.settlementId == null) {
      if (item.settlement) return null;
      continue;
    }
    const entry = payments.get(item.settlementId);
    if (!entry || entry.resolvedAdjustment.id !== item.id ||
        !matchesRefund(entry, item, changes.get(item.id))) return null;
    if (item.settlement && (!matchesRefund(item.settlement, item, changes.get(item.id)) ||
        item.settlement.occurredAt.getTime() !== entry.occurredAt.getTime())) return null;
    paid += bani(entry.amount);
    payments.delete(entry.id);
  }
  return payments.size === 0 ? paid : null;
}

// Non-positive corrections form a descending sequence of signed settlements.
// Equal approval timestamps do not imply an ordering of the rows returned by Prisma.
function initialObligations(root, receipts) {
  const changes = [];
  const byId = new Map();
  for (const item of root.adjustments) {
    if (item.snapshot?.action === 'REPORT') continue;
    const change = initialCorrection(root, receipts, item);
    if (!change || byId.has(item.id)) return null;
    byId.set(item.id, change);
    changes.push(change);
  }
  changes.sort((a, b) => {
    if (a.prior !== b.prior) return a.prior > b.prior ? -1 : 1;
    return a.approved - b.approved || Number(b.difference === 0n) - Number(a.difference === 0n);
  });
  let settlement = 0n, lastApproval = -Infinity;
  for (const change of changes) {
    if (change.prior !== settlement || change.approved < lastApproval) return null;
    settlement += change.difference;
    lastApproval = change.approved;
  }
  const paid = paidObligations(root, receipts, byId);
  return paid === null ? null : { recognized: -settlement, paid };
}

// Follow links, not timestamps (several conversions can occur on the same day).
function verifiedBalance(rows, root, collected, verifiedInitial) {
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
    const source = contract(current), target = contract(next);
    if (change.grantedUnits !== source.units || bani(change.sourceReferencePrice) !== source.referencePrice ||
        bani(change.targetReferencePrice) !== target.referencePrice) return null;
    const quote = priceConversion(source, change.consumedUnits, target, carry);
    if (!matches(quote.target.contractValue, next.contractNumerator, next.contractDenominator) ||
        !matches(quote.difference, change.differenceNumerator, change.differenceDenominator) ||
        !matches(quote.remainder, change.remainderNumerator, change.remainderDenominator) ||
        quote.settlement !== bani(change.settlement) || !documented(change, quote.settlement)) return null;
    balance += quote.settlement;
    if (balance < 0n) return null;
    carry = quote.remainder;
    current = next;
  }
  return null;
}

// Keep conversion eligibility and the staff API on their existing projection.
function commercialBasis(rows) {
  const { subscriptionId, rootSubscriptionId, currency, collected, fullyPaid, refundable } = chainBasis(rows);
  const corrected = rows.some(row => row.adjustments.some(a => a.snapshot?.action !== 'REPORT'));
  return { subscriptionId, rootSubscriptionId, currency, collected, fullyPaid,
    refundable: corrected ? null : refundable };
}

export function chainBasis(rows) {
  const root = rows.find(row => row.id === row.rootSubscriptionId) ?? rows[0];
  const receipts = initialReceipts(root);
  const seen = new Map();
  let collected = 0n, conflictingReceipt = false;
  for (const entry of receipts) {
    const previous = seen.get(entry.id);
    if (previous) {
      if (previous.currency !== entry.currency || bani(previous.amount) !== bani(entry.amount) ||
          previous.subscriptionId !== entry.subscriptionId ||
          previous.occurredAt?.getTime() !== entry.occurredAt?.getTime()) conflictingReceipt = true;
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
    if (result.fullyPaid && root.id === root.rootSubscriptionId) {
      const initialChain = rows.length === 1 && !root.outgoing &&
        receipts.length + root.financialEntries.filter(e =>
          e.resolvedAdjustment?.snapshot?.action === 'RETROACTIVE').length === root.financialEntries.length;
      const obligations = initialChain ? initialObligations(root, receipts) : { recognized: 0n, paid: 0n };
      if (obligations === null) return result;
      const verified = verifiedBalance(rows, root, collected, initialChain);
      if (!verified) return result;
      // Recognition reduces contractual funds once. Payment only reduces cash and outstanding debt.
      const { recognized, paid } = obligations;
      const net = verified.balance - recognized;
      result.subscriptionId = verified.subscriptionId;
      result.refundable = money(net > 0n ? net : 0n);
      if (initialChain) Object.assign(result, {
        totalRefundObligations: money(recognized), paidRefundObligations: money(paid),
        outstandingRefunds: money(recognized - paid),
        netFinancialBalance: money(net), financialDeficit: money(net < 0n ? -net : 0n),
        totalCollected: money(collected), totalRefunded: money(paid), netCashFlow: money(collected - paid),
      });
    }
  } catch (error) {
    if (!['INSUFFICIENT_BASIS', 'INVALID_PRODUCT', 'INVALID_REFERENCE_DAYS', 'INVALID_CONTRACT',
      'INVALID_CONSUMPTION', 'SUBSCRIPTION_EXHAUSTED'].includes(error.message)) throw error;
  }
  return result;
}

const include = {
  financialEntries: { include: { adjustments: true, resolvedAdjustment: true } },
  outgoing: { include: { movement: true, refund: true } },
  adjustments: true,
};

// Caller holds the member lock through confirmation. Even a zero refund requires proven funding.
export async function requireFinancialBasis(tx, subscriptionId, refundBani) {
  const source = await tx.subscription.findUnique({ where: { id: subscriptionId } });
  if (!source?.rootSubscriptionId || typeof refundBani !== 'bigint' || refundBani < 0n) {
    throw new Error('INSUFFICIENT_BASIS');
  }
  const rows = await tx.subscription.findMany({ where: {
    accountId: source.accountId, rootSubscriptionId: source.rootSubscriptionId,
  }, include });
  const result = commercialBasis(rows);
  if (result.subscriptionId !== subscriptionId || result.refundable === null) throw new Error('INSUFFICIENT_BASIS');
  const available = BigInt(result.refundable.replace('.', ''));
  if (refundBani > available) throw new Error('INSUFFICIENT_BASIS');
  return available;
}

function view({ amount, ...entry }) {
  delete entry.adjustments;
  delete entry.resolvedAdjustment;
  return { ...entry, amount: amount.toFixed(2) };
}

const staff = ['RECEPTIONIST', 'MANAGER'];
export function financialHistory(db, context, accountId) {
  return db.$transaction(async tx => {
    if (!permits(context, staff) || !await lockOperator(tx, context)) throw new Error('ACCESS_DENIED');
    if (!await tx.account.findUnique({ where: { id: accountId } })) throw new Error('MEMBER_NOT_FOUND');
    await requireMember(tx, accountId);
    const rows = await tx.subscription.findMany({ where: { accountId }, include });
    const groups = Map.groupBy(rows, s => s.rootSubscriptionId ?? s.id);
    const entries = rows.flatMap(s => s.financialEntries).sort((a,b) => a.occurredAt - b.occurredAt);
    return {
      chains: Array.from(groups.values(), commercialBasis), entries: entries.map(view),
      adjustments: rows.flatMap(s => s.adjustments).map(view),
      obligations: rows.flatMap(s => s.outgoing?.refund ? [view(s.outgoing.refund)] : []),
    };
  }, { isolationLevel: 'RepeatableRead' });
}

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

async function checkAdjustment(tx, op) {
  const adjustment = await tx.financialAdjustment.findUnique({
    where: { id: op.adjustmentId }, include: { originalEntry: true },
  });
  if (!adjustment || adjustment.subscriptionId !== op.subscriptionId) throw new Error('ADJUSTMENT_NOT_FOUND');
  if (adjustment.settlementId) throw new Error('KEY_CONFLICT');
  if (adjustment.currency !== op.currency || !adjustment.amount.abs().equals(op.amount) ||
      (adjustment.originalEntry && op.occurredAt < adjustment.originalEntry.occurredAt)) {
    throw new Error('INSUFFICIENT_BASIS');
  }
  return adjustment.amount.isNegative() ? 'REFUND' : 'COLLECTION';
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
  if (op.evidence && await tx.financialEntry.findFirst({ where: { evidence: op.evidence } })) {
    throw new Error('KEY_CONFLICT');
  }
  if (op.originalOperationKey) {
    const where = { operationKey: op.originalOperationKey };
    if (await tx.financialEntry.findFirst({ where }) || await tx.subscriptionConversion.findFirst({ where })) {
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
    if (previous) return replay(previous, op);
    await checkReferences(tx, op);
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
