import { lockOperator, permits } from './authorization.js';
import { chainBasis, checkReferences, financialRelations, lockReferences, refundDue } from './collections.js';
import { paymentState } from './financial-history.js';
import { iso, isUuid, lockMember } from './subscriptions.js';

async function authorize(tx, context) {
  if (!permits(context, ['MANAGER']) || !await lockOperator(tx, context)) throw new Error('ACCESS_DENIED');
}

function contractual(item) {
  return item.snapshot?.action === 'RETROACTIVE' && item.amount.lt(0);
}

function registerChain(rows, asOf) {
  const basis = chainBasis(rows, { asOf });
  const verified = basis.refundable != null;
  const movements = new Map(rows.flatMap(row => row.financialEntries).map(e => [e.id, e]));
  const refunds = [];
  for (const row of rows) {
    const add = (debt, origin, dates, dueDate) => {
      const { id, amount, currency, settlementId } = debt;
      const payment = movements.get(settlementId);
      const state = verified ? paymentState(dueDate, payment, asOf, debt.regularizationSettlements, amount) : { status: null, paidAt: null };
      refunds.push({ id, origin, memberId: row.accountId, subscriptionId: row.id,
        rootSubscriptionId: row.rootSubscriptionId, amount: amount.abs().toFixed(2), currency,
        ...dates, dueDate, ...state, settlementId, recordedAt: state.paidAt ? payment?.recordedAt ?? state.paidAt : null,
        financialDeficit: verified ? basis.financialDeficit : null });
    };
    const debt = row.outgoing?.refund;
    if (debt && debt.confirmedAt <= asOf) {
      add(debt, 'CONVERSION', { conversionId: debt.conversionId, adjustmentId: null,
        confirmedAt: debt.confirmedAt }, iso(debt.dueDate));
    }
    for (const item of row.adjustments.filter(contractual)) {
      const approvedAt = verified ? new Date(item.snapshot.approval.approvedAt) : null;
      if (approvedAt && approvedAt > asOf) continue;
      add(item, 'RETROACTIVE', { conversionId: null, adjustmentId: item.id, approvedAt },
        approvedAt ? refundDue(approvedAt) : null);
    }
  }
  return refunds;
}

export function listRefunds(db, context, query) {
  if (!permits(context, ['MANAGER'])) throw new Error('ACCESS_DENIED');
  const { memberId, status } = query;
  if (Object.keys(query).some(k => !['memberId', 'status'].includes(k)) ||
      (memberId !== undefined && !isUuid(memberId)) ||
      (status !== undefined && !['PENDING', 'OVERDUE', 'SETTLED'].includes(status))) throw new Error('INVALID_REQUEST');
  return db.$transaction(async tx => {
    await authorize(tx, context);
    const asOf = new Date();
    const sources = await tx.subscription.findMany({ where: {
      ...(memberId ? { accountId: memberId } : {}),
      OR: [{ outgoing: { refund: { isNot: null } } },
        { adjustments: { some: { amount: { lt: 0 }, snapshot: { path: ['action'], equals: 'RETROACTIVE' } } } }],
    }, select: { id: true, rootSubscriptionId: true } });
    const roots = [...new Set(sources.map(s => s.rootSubscriptionId ?? s.id))];
    const rows = await tx.subscription.findMany({ where: {
      OR: [{ rootSubscriptionId: { in: roots } }, { id: { in: roots } }],
    }, include: financialRelations });
    const groups = Map.groupBy(rows, s => s.rootSubscriptionId ?? s.id);
    const refunds = Array.from(groups.values()).flatMap(group => registerChain(group, asOf));
    const sessions = await tx.refundObligation.findMany({ where: {
      singleSessionId: { not: null }, confirmedAt: { lte: asOf },
      ...(memberId ? { singleSession: { reservation: { memberId } } } : {}),
    }, include: { settlement: true, regularizationSettlements: true, singleSession: { include: { reservation: true } } } });
    for (const row of sessions) {
      const state = paymentState(iso(row.dueDate), row.settlement, asOf, row.regularizationSettlements, row.amount);
      refunds.push({ id: row.id, origin: 'SINGLE_SESSION', memberId: row.singleSession.reservation.memberId,
        reservationId: row.singleSession.reservationId, amount: row.amount.toFixed(2), currency: row.currency,
        confirmedAt: row.confirmedAt, ...state, settlementId: row.settlementId,
        recordedAt: state.paidAt ? row.settlement?.recordedAt ?? state.paidAt : null });
    }
    return { refunds: status ? refunds.filter(item => item.status === status) : refunds };
  }, { isolationLevel: 'RepeatableRead' });
}

function parsePayment(body, key) {
  if (!isUuid(key) || !body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).some(k => !['occurredAt', 'reason', 'evidence'].includes(k))) throw new Error('INVALID_REQUEST');
  const op = { operationKey: key.toLowerCase(), occurredAt: null, reason: null, evidence: null };
  if (!Object.keys(body).length) return op;
  const occurredAt = new Date(body.occurredAt);
  if (!Number.isFinite(occurredAt.getTime()) || occurredAt.toISOString() !== body.occurredAt ||
      occurredAt > new Date() || ![body.reason, body.evidence].every(s => typeof s === 'string' && s.trim())) {
    throw new Error('INVALID_REQUEST');
  }
  return { ...op, occurredAt, reason: body.reason.trim(), evidence: body.evidence.trim() };
}

async function locate(tx, id) {
  const select = { id: true, accountId: true, rootSubscriptionId: true };
  const debt = await tx.refundObligation.findUnique({ where: { id },
    include: { conversion: { select: { source: { select } } },
      singleSession: { include: { reservation: true } } } });
  const item = await tx.financialAdjustment.findUnique({ where: { id }, include: { subscription: { select } } });
  if (debt && item && contractual(item)) throw new Error('AMBIGUOUS_REFUND');
  if (debt?.singleSession) return { debt, origin: 'SINGLE_SESSION',
    source: { id: debt.singleSession.id, accountId: debt.singleSession.reservation.memberId, rootSubscriptionId: null } };
  if (debt) return { debt, source: debt.conversion.source, origin: 'CONVERSION' };
  if (item && contractual(item)) return { debt: item, source: item.subscription, origin: 'RETROACTIVE' };
  throw new Error('REFUND_NOT_FOUND');
}

function receipt({ debt, origin }, entry) {
  const { id, amount, currency, occurredAt, recordedAt } = entry;
  return { id: debt.id, origin, status: 'SETTLED', settlementId: id, amount: amount.toFixed(2),
    currency, paidAt: occurredAt, recordedAt };
}

export function settleRefund(db, context, id, body, key) {
  if (!permits(context, ['MANAGER'])) throw new Error('ACCESS_DENIED');
  const op = parsePayment(body, key);
  const { operationKey, reason, evidence } = op;
  const operatorId = context.accountId;
  return db.$transaction(async tx => {
    const initial = await locate(tx, id);
    const { accountId, rootSubscriptionId } = initial.source;
    await lockReferences(tx, op);
    await lockMember(tx, accountId);
    await tx.$queryRaw`SELECT id FROM "Subscription" WHERE "accountId" = ${accountId}::uuid ORDER BY id FOR UPDATE`;
    if (initial.origin !== 'RETROACTIVE') {
      await tx.$queryRaw`SELECT id FROM "RefundObligation" WHERE id = ${id}::uuid FOR UPDATE`;
    } else {
      await tx.$queryRaw`SELECT id FROM "FinancialAdjustment" WHERE id = ${id}::uuid FOR UPDATE`;
    }
    await authorize(tx, context);
    const current = await locate(tx, id);
    const { debt, source, origin } = current;
    if (origin !== initial.origin || source.id !== initial.source.id || source.accountId !== accountId ||
        source.rootSubscriptionId !== rootSubscriptionId) throw new Error('AMBIGUOUS_REFUND');

    const operatorId_operationKey = { operatorId, operationKey };
    const previous = await tx.financialEntry.findUnique({ where: { operatorId_operationKey } });
    if (previous) {
      if (previous.id !== debt.settlementId || previous.kind !== 'REFUND' ||
          previous.evidence !== evidence || previous.reason !== reason ||
          previous.occurredAt.getTime() !== (op.occurredAt ?? previous.recordedAt).getTime()) {
        throw new Error('KEY_CONFLICT');
      }
      return receipt(current, previous);
    }
    if (debt.settlementId) throw new Error('REFUND_ALREADY_SETTLED');
    if (await tx.regularizationSettlement.count({ where: origin === 'RETROACTIVE' ? { adjustmentId: id } : { refundId: id } })) {
      throw new Error('USE_REGULARIZATION_SETTLEMENT');
    }
    await checkReferences(tx, op);
    if (await tx.subscriptionConversion.findUnique({ where: { operatorId_operationKey } }) ||
        await tx.financialAdjustment.findUnique({ where: { operatorId_operationKey } })) throw new Error('KEY_CONFLICT');

    if (origin === 'SINGLE_SESSION') {
      const recordedAt = new Date();
      const occurredAt = op.occurredAt ?? recordedAt;
      if (occurredAt < debt.confirmedAt || occurredAt > recordedAt) throw new Error('INVALID_REQUEST');
      const entry = await tx.financialEntry.create({ data: {
        operatorId, operationKey, singleSessionId: source.id, kind: 'REFUND',
        currency: debt.currency, amount: debt.amount, occurredAt, recordedAt, reason, evidence,
      } });
      await tx.refundObligation.update({ where: { id }, data: { settlementId: entry.id } });
      return receipt(current, entry);
    }
    if (!rootSubscriptionId) throw new Error('UNVERIFIED_FINANCIAL_BASIS');
    const recordedAt = new Date();
    const rows = await tx.subscription.findMany({ where: { accountId, rootSubscriptionId }, include: financialRelations });
    const verified = registerChain(rows, recordedAt).find(r => r.id === id && r.origin === origin);
    if (!verified?.status || verified.status === 'SETTLED' || verified.subscriptionId !== source.id) throw new Error('UNVERIFIED_FINANCIAL_BASIS');
    const occurredAt = op.occurredAt ?? recordedAt;
    if (occurredAt < (verified.confirmedAt ?? verified.approvedAt) || occurredAt > recordedAt) {
      throw new Error('INVALID_REQUEST');
    }
    const entry = await tx.financialEntry.create({ data: {
      operatorId, operationKey, subscriptionId: source.id, conversionId: verified.conversionId,
      kind: 'REFUND', currency: verified.currency, amount: verified.amount, occurredAt, recordedAt, reason, evidence,
    } });
    const model = origin === 'CONVERSION' ? tx.refundObligation : tx.financialAdjustment;
    const link = await model.updateMany({ where: { id, settlementId: null }, data: { settlementId: entry.id } });
    if (link.count !== 1) throw new Error('REFUND_ALREADY_SETTLED');
    return receipt(current, entry);
  }, { isolationLevel: 'ReadCommitted' });
}
