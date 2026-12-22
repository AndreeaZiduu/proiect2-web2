import { lockSettings } from './consumption-settings.js';
import { refundable, selectEligibleSubscription } from './subscription-selection.js';
import { lockOperator, permits } from './authorization.js';
import { isUuid, listSubscriptions, lockMember, portfolio, requireMember, studioDate } from './subscriptions.js';

// A verified cancellation reverses a ledger debit. It does not record attendance.
export function verifiedReversal(use, refund) {
  if (!refund) return false;
  const booking = use.allocation?.reservation;
  const studioCancellation = booking?.cancellationOrigin === 'STUDIO' &&
    +booking.cancelledAt === +refund.cancelledAt &&
    +booking.occurrence?.cancelledAt === +refund.cancelledAt;
  const scheduledStart = booking?.cancelledClassStart && +booking.cancelledAt === +refund.cancelledAt
    ? booking.cancelledClassStart : use.classStart;
  const valid = refund.kind === 'REFUND' && refund.reversalOfId === use.id &&
    refund.reservationId === use.reservationId && refund.subscriptionId === use.subscriptionId &&
    refund.serviceId === use.serviceId && +refund.classStart === +use.classStart &&
    refund.cancelledAt instanceof Date && Number.isFinite(+refund.cancelledAt) &&
    (refundable(scheduledStart, refund.cancelledAt) || studioCancellation);
  if (!valid) throw new Error('AMBIGUOUS_ACCESS');
  return true;
}

export function balance({ planType, initialSessionLimit: purchased, state }, debited, refunded) {
  if (!planType) return null;
  const consumed = debited - refunded;
  const remaining = purchased === null ? null : purchased - consumed;
  if (consumed < 0 || remaining < 0) throw new Error('INVALID_BALANCE');
  return { purchased, debited, refunded, consumed, remaining, available: state === 'ACTIVE' ? remaining : 0 };
}

export function creditHistory(db, context, accountId, subscriptionId, staff) {
  return db.$transaction(async tx => {
    if (!await lockOperator(tx, context)) throw new Error('ACCESS_DENIED');
    const asOf = studioDate(new Date());
    const [sub] = await listSubscriptions(tx, accountId, asOf, subscriptionId);
    if (!sub) throw new Error('SUBSCRIPTION_NOT_FOUND');
    await requireMember(tx, accountId);
    const history = await tx.sessionCreditEntry.findMany({
      where: { subscriptionId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { kind: true, reservationId: true, classStart: true, createdAt: true, createdById: staff,
        allocation: { select: { reservationId: true, transferId: true } } },
    });
    const uses = history.filter(entry => entry.kind === 'USE' && !entry.allocation?.transferId).length;
    const refunds = history.filter(entry => entry.kind === 'REFUND').length;
    const { planType, state, effectiveExpiry } = sub;
    return { asOf, planType, state, effectiveExpiry, ...balance(sub, uses, refunds),
      history: history.map(({ allocation, ...entry }) => allocation ? { ...entry,
        reservationId: allocation.reservationId, ...(allocation.transferId ? { transferred: true } : {}) } : entry) };
  }, { isolationLevel: 'RepeatableRead' });
}

// C-011. The caller supplies the member and operation IDs from trusted booking data.
export async function lockCreditPortfolio(tx, context, memberId, id) {
  if (tx.$connect) throw new Error('TRANSACTION_REQUIRED');
  const self = permits(context, ['MEMBER']) && memberId === context.accountId;
  if (!self && !permits(context, ['RECEPTIONIST', 'MANAGER'])) throw new Error('ACCESS_DENIED');
  if (!isUuid(id) || !isUuid(memberId)) throw new Error('INVALID_REQUEST');
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${id}::text, 0))`;
  await lockMember(tx, memberId);
  const { policy } = await lockSettings(tx);
  await tx.$queryRaw`SELECT id FROM "Subscription" WHERE "accountId" = ${memberId}::uuid ORDER BY id FOR UPDATE`;
  if (!await lockOperator(tx, context)) throw new Error('ACCESS_DENIED');
  await requireMember(tx, memberId);
  return policy;
}

async function prepare(tx, context, input) {
  if (!isUuid(input.id) || !isUuid(input.reservationId)) throw new Error('INVALID_REQUEST');
  const id = input.id.toLowerCase();
  const reservationId = input.reservationId.toLowerCase();
  const memberId = input.memberId ?? context.accountId;
  const policy = await lockCreditPortfolio(tx, context, memberId, id);
  const entries = await tx.sessionCreditEntry.findMany({
    where: { OR: [{ id }, { reservationId }] },
    include: { subscription: { select: { accountId: true } } },
  });
  if (entries.some(row => row.subscription.accountId !== memberId || row.reservationId !== reservationId)) {
    throw new Error('KEY_CONFLICT');
  }
  for (const row of entries) delete row.subscription;
  return { id, reservationId, memberId, policy, use: entries.find(row => row.kind === 'USE'),
    refund: entries.find(row => row.kind === 'REFUND') };
}

export async function consumeSession(tx, context, input) {
  const { classStart, durationMinutes } = input;
  if (!isUuid(input.serviceId) || (input.selectedId != null && !isUuid(input.selectedId)) ||
      !(classStart instanceof Date) || !Number.isFinite(+classStart) ||
      !Number.isInteger(durationMinutes) || durationMinutes <= 0 || durationMinutes > 1500) throw new Error('INVALID_REQUEST');
  const serviceId = input.serviceId.toLowerCase();
  const selectedId = input.selectedId?.toLowerCase() ?? null;
  const { id, reservationId, memberId, policy, use, refund } = await prepare(tx, context, input);
  if (refund?.id === id || (use && (use.serviceId !== serviceId || use.selectedId !== selectedId ||
      +use.classStart !== +classStart))) throw new Error('KEY_CONFLICT');
  if (use) return use;
  const rows = await portfolio(tx, memberId, studioDate(classStart));
  const sub = selectEligibleSubscription(rows, serviceId, policy, selectedId, classStart, durationMinutes);
  return tx.sessionCreditEntry.create({ data: {
    id, reservationId, kind: 'USE', serviceId, selectedId, classStart,
    subscriptionId: sub.id, createdById: context.accountId,
  } });
}

export async function refundSession(tx, context, input) {
  const { cancelledAt } = input;
  if (!(cancelledAt instanceof Date) || !Number.isFinite(+cancelledAt)) throw new Error('INVALID_REQUEST');
  const { id, reservationId, use, refund } = await prepare(tx, context, input);
  if (!use) throw new Error('USE_NOT_FOUND');
  if (use.id === id || (refund && +refund.cancelledAt !== +cancelledAt)) throw new Error('KEY_CONFLICT');
  if (refund) return refund;
  if (!refundable(input.scheduledStart ?? use.classStart, cancelledAt)) return null;
  const source = await tx.subscription.findUniqueOrThrow({ where: { id: use.subscriptionId }, select: { replacedAt: true } });
  if (source.replacedAt) throw new Error('SUBSCRIPTION_REPLACED');
  return tx.sessionCreditEntry.create({ data: {
    id, reservationId, cancelledAt, kind: 'REFUND', originalKind: 'USE', reversalOfId: use.id,
    subscriptionId: use.subscriptionId, serviceId: use.serviceId, classStart: use.classStart,
    createdById: context.accountId,
  } });
}
