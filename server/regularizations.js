import { lockOperator, permits } from './authorization.js';
import { bani, chainBasis, checkReferences, financialRelations, lockReferences, money, settledBani } from './collections.js';
import { isUuid, lockMember } from './subscriptions.js';

async function locate(tx, id) {
  const debt = await tx.refundObligation.findUnique({ where: { id }, include: { regularizationSettlements: true,
    conversion: { include: { source: true } }, singleSession: { include: { reservation: true } } } });
  const adjustment = await tx.financialAdjustment.findUnique({ where: { id },
    include: { subscription: true, originalEntry: true, regularizationSettlements: true } });
  if (debt && adjustment) throw new Error('AMBIGUOUS_REFUND');
  if (debt) return { debt, kind: 'REFUND', refundId: id, recognizedAt: debt.confirmedAt,
    memberId: debt.conversion?.source.accountId ?? debt.singleSession?.reservation.memberId,
    rootId: debt.conversion?.source.rootSubscriptionId ?? null };
  const action = adjustment?.snapshot?.action;
  if (!['RETROACTIVE', 'REPORT'].includes(action) || !adjustment.amount.abs().gt(0)) throw new Error('NOT_FOUND');
  return { debt: adjustment, kind: adjustment.amount.gt(0) ? 'COLLECTION' : 'REFUND', adjustmentId: id,
    recognizedAt: action === 'REPORT' ? adjustment.recordedAt : new Date(adjustment.snapshot.approval?.approvedAt),
    memberId: adjustment.subscription.accountId, rootId: adjustment.subscription.rootSubscriptionId, incident: action === 'REPORT' };
}

function parse(id, body, key) {
  if (!isUuid(id) || !isUuid(key) || !body || Array.isArray(body) || typeof body !== 'object' ||
      Object.keys(body).some(name => !['amount', 'currency', 'reason', 'evidence', 'occurredAt'].includes(name)) ||
      typeof body.amount !== 'string' || !/^(0|[1-9]\d{0,14})\.\d{2}$/.test(body.amount) || body.amount === '0.00' ||
      typeof body.currency !== 'string' || !/^[A-Z]{3}$/.test(body.currency) ||
      ['reason', 'evidence'].some(field => body[field] !== undefined &&
        (typeof body[field] !== 'string' || !body[field].trim() || body[field].length > 500))) throw new Error('INVALID_REQUEST');
  const occurredAt = body.occurredAt === undefined ? null : new Date(body.occurredAt);
  if (occurredAt && (!Number.isFinite(+occurredAt) || occurredAt.toISOString() !== body.occurredAt ||
      !body.reason || !body.evidence)) throw new Error('INVALID_REQUEST');
  return { amount: body.amount, currency: body.currency, occurredAt, operationKey: key.toLowerCase(),
    evidence: body.evidence?.trim() ?? null, reason: body.reason?.trim() ?? null };
}

function view(payment) {
  return { id: payment.id, regularizationId: payment.refundId ?? payment.adjustmentId, amount: payment.amount.toFixed(2),
    kind: payment.kind, currency: payment.currency, remaining: payment.remaining.toFixed(2),
    occurredAt: payment.occurredAt, recordedAt: payment.recordedAt };
}

export function settleRegularization(db, context, id, body, key) {
  if (!permits(context, ['MANAGER'])) throw new Error('ACCESS_DENIED');
  const operation = parse(id, body, key);
  const operatorId = context.accountId;
  return db.$transaction(async tx => {
    const initial = await locate(tx, id);
    await lockReferences(tx, operation);
    await lockMember(tx, initial.memberId);
    if (!await lockOperator(tx, context)) throw new Error('ACCESS_DENIED');
    const target = await locate(tx, id);
    const { adjustmentId, refundId, debt, kind, recognizedAt, memberId, rootId } = target;
    const { amount, currency, occurredAt, operationKey, reason, evidence } = operation;
    const identity = { operatorId_operationKey: { operatorId, operationKey } };
    const previous = await tx.regularizationSettlement.findUnique({ where: identity });
    if (previous) {
      if ((previous.refundId ?? previous.adjustmentId) !== id || previous.amount.toFixed(2) !== amount ||
          previous.currency !== currency || previous.reason !== reason || previous.evidence !== evidence ||
          +previous.occurredAt !== +(occurredAt ?? previous.recordedAt)) throw new Error('KEY_CONFLICT');
      return view(previous);
    }
    await checkReferences(tx, operation);
    if (await tx.financialEntry.findUnique({ where: identity }) ||
        await tx.subscriptionConversion.findUnique({ where: identity }) ||
        await tx.financialAdjustment.findUnique({ where: identity })) throw new Error('KEY_CONFLICT');
    const recordedAt = new Date();
    const effective = occurredAt ?? recordedAt;
    if (initial.memberId !== memberId || currency !== debt.currency || !Number.isFinite(+recognizedAt) ||
        effective < recognizedAt || effective > recordedAt) throw new Error('INSUFFICIENT_BASIS');
    if (target.incident) {
      if (!debt.originalEntry || debt.originalEntry.kind !== 'COLLECTION' ||
          bani(debt.originalEntry.amount) !== bani(debt.amount.abs()) ||
          debt.originalEntry.currency !== currency) throw new Error('INSUFFICIENT_BASIS');
    } else if (rootId) {
      const rows = await tx.subscription.findMany({ where: { rootSubscriptionId: rootId, accountId: memberId },
        include: financialRelations });
      if (!rows.length || chainBasis(rows, { asOf: recordedAt }).refundable === null) {
        throw new Error('UNVERIFIED_FINANCIAL_BASIS');
      }
    } else if (!refundId) throw new Error('UNVERIFIED_FINANCIAL_BASIS');
    const remaining = bani(debt.amount.abs()) - settledBani(debt.regularizationSettlements);
    if (debt.settlementId || remaining <= 0n) throw new Error('REGULARIZATION_SETTLED');
    const requested = BigInt(amount.replace('.', ''));
    if (requested > remaining) throw new Error('INSUFFICIENT_BASIS');
    const entry = await tx.regularizationSettlement.create({ data: { refundId, adjustmentId,
      operatorId, operationKey, kind, amount, remaining: money(remaining - requested), currency,
      occurredAt: effective, recordedAt, reason, evidence } });
    return view(entry);
  }, { isolationLevel: 'ReadCommitted' });
}
