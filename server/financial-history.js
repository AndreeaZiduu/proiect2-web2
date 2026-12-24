import { projectGrant, versions } from './contract-corrections.js';
import { lockOperator, permits } from './authorization.js';
import { bani, chainBasis, financialRelations, money, refundDue, settledBani } from './collections.js';
import { validWindows } from './subscription-selection.js';
import { calculateEffectiveExpiry, getSubscriptionState, iso, requireMember, studioDate, subscriptionView } from './subscriptions.js';

function position(rows, asOf, manager) {
  const basis = chainBasis(rows, { asOf });
  const { subscriptionId, rootSubscriptionId, currency, fullyPaid, refundable } = basis;
  // Partial and legacy purchases can still have documented initial receipts.
  const collected = basis.collected ?? chainBasis(rows).collected;
  const summary = { subscriptionId, rootSubscriptionId, currency, collected, fullyPaid, refundable };
  if (!manager || basis.netFinancialBalance == null) return summary;
  return { ...summary, totalCollected: basis.totalCollected, totalRefunded: basis.totalRefunded,
    netCashFlow: basis.netCashFlow, totalRefundObligations: basis.totalRefundObligations,
    paidRefundObligations: basis.paidRefundObligations, outstandingRefunds: basis.outstandingRefunds,
    overdueRefunds: basis.overdueRefunds, netFinancialBalance: basis.netFinancialBalance,
    financialDeficit: basis.financialDeficit };
}

function entryView(entry, manager) {
  const { id, subscriptionId, kind, amount, currency, conversionId, occurredAt } = entry;
  return { id, subscriptionId, kind, amount: amount.toFixed(2), currency, conversionId, occurredAt,
    ...(manager ? { recordedAt: entry.recordedAt } : {}) };
}

export function paymentState(dueDate, payment, asOf, regularizationSettlements = [], total = null) {
  const parts = regularizationSettlements.filter(item => item.occurredAt <= asOf)
    .sort((a, b) => a.occurredAt - b.occurredAt || a.id.localeCompare(b.id));
  const settled = settledBani(parts);
  const remaining = total === null ? null : bani(total.abs()) - settled;
  const paidAt = payment && payment.occurredAt <= asOf ? payment.occurredAt
    : remaining === 0n ? parts.at(-1)?.occurredAt ?? null : null;
  const status = paidAt ? 'SETTLED' : dueDate && studioDate(asOf) > dueDate ? 'OVERDUE' : 'PENDING';
  return { dueDate, paidAt, status,
    ...(parts.length ? { settledAmount: money(settled), remaining: money(remaining),
      settlements: parts.map(item => ({ id: item.id, amount: item.amount.toFixed(2), occurredAt: item.occurredAt })) } : {}) };
}

function project(rows, role, asOf) {
  const manager = role === 'MANAGER', owner = role === 'MEMBER';
  const chains = [], adjustments = [], obligations = [], entries = [];
  for (const group of Map.groupBy(rows, s => s.rootSubscriptionId ?? s.id).values()) {
    const summary = position(group, asOf, manager);
    if (!owner) chains.push(summary);
    const verified = summary.refundable != null;
    const movements = new Map(group.flatMap(s => s.financialEntries).map(e => [e.id, e]));
    const incidents = new Set();
    for (const row of group) {
      const refund = row.outgoing?.refund;
      if (refund && refund.confirmedAt <= asOf) {
        const { id, conversionId, amount, currency, confirmedAt, dueDate, settlementId } = refund;
        const payment = movements.get(settlementId);
        obligations.push({ id, conversionId, amount: amount.toFixed(2), currency, confirmedAt,
          ...(!owner ? { settlementId } : {}),
          ...(verified ? paymentState(iso(dueDate), payment, asOf, refund.regularizationSettlements, amount) : { dueDate: iso(dueDate), status: null, paidAt: null }) });
      }
      for (const item of row.adjustments) {
        const { id, subscriptionId, originalEntryId, settlementId, amount, currency } = item;
        const links = { id, subscriptionId, originalEntryId, settlementId };
        if (item.snapshot?.action === 'REPORT') {
          incidents.add(originalEntryId);
          incidents.add(settlementId);
          if (!owner) adjustments.push({ ...links, action: 'REPORT', amount: amount.toFixed(2), currency,
            ...paymentState(null, movements.get(item.settlementId), asOf, item.regularizationSettlements, amount),
            ...(manager ? { recordedAt: item.recordedAt } : {}) });
          continue;
        }
        // Only a demonstrated correction can be presented as approved to the holder.
        if (!verified || item.snapshot?.action !== 'RETROACTIVE') {
          if (manager) adjustments.push({ ...links, amount: amount.toFixed(2), currency, approvedAt: null });
          continue;
        }
        const approvedAt = new Date(item.snapshot.approval.approvedAt);
        const payment = movements.get(settlementId);
        const explanation = owner && item.snapshot.version === 1 && item.snapshot.kind === 'OMITTED_FREEZE'
          ? 'Recalculare determinată de înregistrarea unei perioade de suspendare omise.' : null;
        const adjustment = { id, amount: amount.toFixed(2), currency, approvedAt, explanation };
        if (approvedAt > asOf) continue;
        if (amount.lt(0)) {
          const state = paymentState(refundDue(approvedAt), payment, asOf, item.regularizationSettlements, amount);
          Object.assign(adjustment, state);
          obligations.push({ adjustmentId: id, amount: amount.abs().toFixed(2), currency, approvedAt,
            ...(!owner ? { settlementId } : {}), ...state });
        } else if (amount.gt(0)) {
          Object.assign(adjustment, paymentState(null, payment, asOf, item.regularizationSettlements, amount));
        }
        adjustments.push({ ...(!owner ? links : {}), ...adjustment,
          ...(manager ? { recordedAt: item.recordedAt } : {}) });
      }
    }
    for (const row of group) {
      const parts = [...(row.outgoing?.refund?.regularizationSettlements ?? []),
        ...row.adjustments.filter(item => !owner || item.snapshot?.action !== 'REPORT')
          .flatMap(item => item.regularizationSettlements ?? [])];
      entries.push(...parts.filter(part => part.occurredAt <= asOf).map(part => entryView({
        ...part, subscriptionId: row.id, conversionId: null,
      }, manager)));
    }
    for (const entry of movements.values()) {
      if (entry.occurredAt > asOf) continue;
      if (owner && (incidents.has(entry.id) || entry.resolvedAdjustment?.snapshot?.action === 'REPORT' ||
          entry.adjustments.some(a => a.snapshot?.action === 'REPORT'))) continue;
      entries.push(entryView(entry, manager));
    }
  }
  entries.sort((a, b) => a.occurredAt - b.occurredAt);
  return { ...(!owner ? { chains } : {}), entries, adjustments, obligations };
}

function subscriptionTerms(row, today) {
  const freezes = row.freezes.map(f => ({ id: f.id, startDate: iso(f.startDate), endExclusive: iso(f.endExclusive),
    transferredToId: f.transferredToId, cancelled: f.cancellationReason != null }));
  const dates = { startDate: iso(row.startDate), originalExpiryDate: iso(row.originalExpiryDate),
    freezes: freezes.filter(f => !f.transferredToId && !f.cancelled) };
  const effectiveExpiry = row.outgoing ? iso(row.outgoing.sourceExpiry) :
    calculateEffectiveExpiry(dates.originalExpiryDate, dates.freezes);
  const state = row.replacedAt ? 'REPLACED' : getSubscriptionState(dates, today);
  return { ...subscriptionView({ ...row, state, effectiveExpiry }), freezes,
    activatedAt: row.activatedAt, replacedAt: row.replacedAt, planSource: row.planSource,
    validityUnit: row.validityUnit, validityValue: row.validityValue, freezeEligible: row.freezeEligible,
    grantedActiveDays: row.grantedActiveDays, referenceDays: row.referenceDays,
    referencePrice: row.referencePrice?.toFixed(2) ?? null,
    contractNumerator: row.contractNumerator?.toFixed() ?? null,
    contractDenominator: row.contractDenominator?.toFixed() ?? null,
    offPeakWindows: validWindows(row.offPeakWindows) ? row.offPeakWindows.map(w => ({
      weekday: w.weekday, startMinute: w.startMinute, endMinute: w.endMinute })) : null };
}

function conversionTerms(c) {
  const { reservationsToTransfer, reservationsToCancel } = c.snapshot?.quote ?? {};
  const identity = item => ({ reservationId: item.reservationId, occurrenceId: item.occurrenceId,
    startsAt: item.startsAt });
  return { id: c.id, sourceId: c.sourceId, targetId: c.targetId, direction: c.direction,
    confirmedAt: c.confirmedAt, effectiveDate: iso(c.effectiveDate), resetApplied: c.resetApplied,
    sourceExpiry: iso(c.sourceExpiry), targetExpiry: iso(c.targetExpiry), currency: c.currency,
    grantedUnits: c.grantedUnits, consumedUnits: c.consumedUnits,
    sourceReferencePrice: c.sourceReferencePrice.toFixed(2), targetReferencePrice: c.targetReferencePrice.toFixed(2),
    settlement: c.settlement.toFixed(2), differenceNumerator: c.differenceNumerator.toFixed(),
    differenceDenominator: c.differenceDenominator.toFixed(), remainderNumerator: c.remainderNumerator.toFixed(),
    remainderDenominator: c.remainderDenominator.toFixed(),
    ...(reservationsToTransfer ? { reservationsToTransfer: reservationsToTransfer.map(identity),
      reservationsToCancel: reservationsToCancel.map(item => ({ ...identity(item), creditRestored: item.creditRestored })) } : {}) };

}

async function contractHistory(tx, context, accountId, subscriptionId, asOf) {
  const selected = await tx.subscription.findFirst({ where: { accountId, id: subscriptionId },
    select: { rootSubscriptionId: true } });
  if (!selected) throw new Error('SUBSCRIPTION_NOT_FOUND');
  const root = selected.rootSubscriptionId;
  const rows = await tx.subscription.findMany({
    where: { accountId, ...(root ? { rootSubscriptionId: root } : { id: subscriptionId }) },
    include: { ...financialRelations, freezes: { orderBy: { startDate: 'asc' } } },
  });
  const remaining = new Map(rows.map(s => [s.id, s]));
  const ordered = [];
  let id = root ?? subscriptionId;
  while (id) {
    const row = remaining.get(id);
    if (!row) throw new Error('INSUFFICIENT_BASIS');
    remaining.delete(id);
    ordered.push(row);
    id = row.outgoing?.targetId;
  }
  if (remaining.size) throw new Error('INSUFFICIENT_BASIS');
  const today = studioDate(asOf);
  const revision = versions(ordered[0]).at(-1);
  const corrected = new Map(revision?.snapshot.corrected.subscriptions.map(s => [s.subscriptionId, s]));
  return { ...project(ordered, context.activeRole, asOf),
    subscriptions: ordered.map(s => {
      const row = revision?.contractCorrection.subscriptionId === s.id ? projectGrant(s, revision.contractCorrection) : s;
      const terms = subscriptionTerms(row, today);
      const grant = corrected.get(s.id);
      if (grant && s.replacedAt && s.id !== revision.contractCorrection.subscriptionId) {
        terms.effectiveExpiry = grant.effectiveExpiryDate;
        terms.originalExpiryDate = grant.originalExpiryDate;
        terms.contractNumerator = grant.contractValue.numerator;
        terms.contractDenominator = grant.contractValue.denominator;
        if (s.planType === 'UNLIMITED') terms.grantedActiveDays = grant.grantedUnits;
      }
      return terms;
    }),
    conversions: ordered.flatMap(s => s.outgoing ? [conversionTerms(s.outgoing)] : []) };
}

export function financialHistory(db, context, accountId, subscriptionId) {
  return db.$transaction(async tx => {
    const own = subscriptionId && context.accountId === accountId && permits(context, ['MEMBER']);
    if ((!own && !permits(context, ['RECEPTIONIST', 'MANAGER'])) || !await lockOperator(tx, context)) {
      throw new Error('ACCESS_DENIED');
    }
    const asOf = new Date();
    if (!await tx.account.findUnique({ where: { id: accountId } })) throw new Error('MEMBER_NOT_FOUND');
    await requireMember(tx, accountId);
    if (subscriptionId) return contractHistory(tx, context, accountId, subscriptionId, asOf);
    const rows = await tx.subscription.findMany({ where: { accountId }, include: financialRelations });
    const result = project(rows, context.activeRole, asOf);
    const purchases = await tx.singleSessionPurchase.findMany({ where: { reservation: { memberId: accountId } },
      include: { reservation: { select: { paymentPending: true } }, movements: { where: { occurredAt: { lte: asOf } },
        orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }] }, refund: { include: { settlement: true, regularizationSettlements: true } } } });
    if (purchases.length) result.singleSessions = purchases.map(p => ({
      reservationId: p.reservationId, amount: p.price.toFixed(2), currency: p.currency, voidedAt: p.voidedAt,
      ...(p.reservation.paymentPending ? { paymentPending: true } : {}),
      movements: [...p.movements, ...(p.refund?.regularizationSettlements ?? []).filter(entry => entry.occurredAt <= asOf)]
        .sort((a, b) => a.occurredAt - b.occurredAt || a.id.localeCompare(b.id))
        .map(entry => entryView(entry, context.activeRole === 'MANAGER')),
      refund: p.refund ? paymentState(iso(p.refund.dueDate), p.refund.settlement, asOf,
        p.refund.regularizationSettlements, p.refund.amount) : null,
      ...(p.refund ? { refundId: p.refund.id } : {}),
    }));
    return result;
  }, { isolationLevel: 'RepeatableRead' });
}

export async function receivables(db, context, memberId) {
  const view = await financialHistory(db, context, memberId);
  const position = (row, amount) => ({ id: row.id ?? row.adjustmentId, amount, currency: row.currency,
    dueDate: row.dueDate ?? null, status: row.status,
    settledAmount: row.settledAmount ?? (row.status === 'SETTLED' ? amount : '0.00'),
    remaining: row.remaining ?? (row.status === 'SETTLED' ? '0.00' : amount),
    settlements: row.settlements ?? [],
  });
  const memberDebts = view.adjustments.filter(row => row.approvedAt && row.amount !== '0.00' && row.amount[0] !== '-')
    .map(row => position(row, row.amount));
  const studioDebts = view.obligations.map(row => position(row, row.amount));
  for (const purchase of view.singleSessions ?? []) {
    if (purchase.refund) studioDebts.push({ ...position({ ...purchase.refund, id: purchase.refundId,
      currency: purchase.currency }, purchase.amount), reservationId: purchase.reservationId });
    else if (!purchase.paymentPending && !purchase.voidedAt && !purchase.movements.some(entry => entry.kind === 'COLLECTION')) {
      memberDebts.push({ ...position({ id: purchase.reservationId, dueDate: null, status: 'PENDING',
        currency: purchase.currency }, purchase.amount), reservationId: purchase.reservationId });
    }
  }
  const incidents = view.adjustments.filter(row => row.action === 'REPORT')
    .map(row => position(row, row.amount.replace('-', '')));
  const movements = [...view.entries, ...(view.singleSessions ?? []).flatMap(purchase =>
    purchase.movements.map(entry => ({ ...entry, reservationId: purchase.reservationId })))]
    .sort((a, b) => a.occurredAt - b.occurredAt || a.id.localeCompare(b.id));
  return { memberDebts, studioDebts, incidents, movements,
    contractualDeficits: view.chains.filter(chain => chain.financialDeficit && chain.financialDeficit !== '0.00')
      .map(chain => ({ rootSubscriptionId: chain.rootSubscriptionId, currency: chain.currency, amount: chain.financialDeficit })) };
}
