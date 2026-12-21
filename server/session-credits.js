import { lockSettings } from './consumption-settings.js';
import { refundable, selectEligibleSubscription } from './subscription-selection.js';
import { lockOperator, permits } from './authorization.js';
import { isUuid, listSubscriptions, lockMember, portfolio, requireMember, studioDate } from './subscriptions.js';

// A verified cancellation reverses a ledger debit. It does not record attendance.
export function verifiedReversal(use, refund) {
  if (!refund) return false;
  const valid = refund.kind === 'REFUND' && refund.reversalOfId === use.id &&
    refund.reservationId === use.reservationId && refund.subscriptionId === use.subscriptionId &&
    refund.serviceId === use.serviceId && +refund.classStart === +use.classStart &&
    refund.cancelledAt instanceof Date && Number.isFinite(+refund.cancelledAt) &&
    refundable(use.classStart, refund.cancelledAt);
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
      select: { kind: true, reservationId: true, classStart: true, createdAt: true, createdById: staff },
    });
    const uses = history.filter(entry => entry.kind === 'USE').length;
    const { planType, state, effectiveExpiry } = sub;
    return { asOf, planType, state, effectiveExpiry, ...balance(sub, uses, history.length - uses), history };
  }, { isolationLevel: 'RepeatableRead' });
}

// C-011. The caller owns the transaction and supplies trusted booking data and operation IDs.
async function prepare(tx, context, input) {
  if (tx.$connect) throw new Error('TRANSACTION_REQUIRED');
  if (!permits(context, ['MEMBER'])) throw new Error('ACCESS_DENIED');
  if (!isUuid(input.id) || !isUuid(input.reservationId)) throw new Error('INVALID_REQUEST');
  const id = input.id.toLowerCase();
  const reservationId = input.reservationId.toLowerCase();
  const { accountId } = context;
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${id}::text, 0))`;
  await lockMember(tx, accountId);
  const { policy } = await lockSettings(tx);
  await tx.$queryRaw`SELECT id FROM "Subscription" WHERE "accountId" = ${accountId}::uuid ORDER BY id FOR UPDATE`;
  if (!await lockOperator(tx, context)) throw new Error('ACCESS_DENIED');
  await requireMember(tx, accountId);
  const entries = await tx.sessionCreditEntry.findMany({
    where: { OR: [{ id }, { reservationId }] },
  });
  if (entries.some(row => row.createdById !== accountId || row.reservationId !== reservationId)) {
    throw new Error('KEY_CONFLICT');
  }
  return { id, reservationId, policy, use: entries.find(row => row.kind === 'USE'),
    refund: entries.find(row => row.kind === 'REFUND') };
}

export async function consumeSession(tx, context, input) {
  const { classStart, durationMinutes } = input;
  if (!isUuid(input.serviceId) || (input.selectedId != null && !isUuid(input.selectedId)) ||
      !(classStart instanceof Date) || !Number.isFinite(+classStart) ||
      !Number.isInteger(durationMinutes) || durationMinutes <= 0 || durationMinutes > 1500) throw new Error('INVALID_REQUEST');
  const serviceId = input.serviceId.toLowerCase();
  const selectedId = input.selectedId?.toLowerCase() ?? null;
  const { id, reservationId, policy, use, refund } = await prepare(tx, context, input);
  if (refund?.id === id || (use && (use.serviceId !== serviceId || use.selectedId !== selectedId ||
      +use.classStart !== +classStart))) throw new Error('KEY_CONFLICT');
  if (use) return use;
  const rows = await portfolio(tx, context.accountId, studioDate(classStart));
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
  if (!refundable(use.classStart, cancelledAt)) return null;
  const source = await tx.subscription.findUniqueOrThrow({ where: { id: use.subscriptionId }, select: { replacedAt: true } });
  if (source.replacedAt) throw new Error('SUBSCRIPTION_REPLACED');
  return tx.sessionCreditEntry.create({ data: {
    id, reservationId, cancelledAt, kind: 'REFUND', originalKind: 'USE', reversalOfId: use.id,
    subscriptionId: use.subscriptionId, serviceId: use.serviceId, classStart: use.classStart,
    createdById: context.accountId,
  } });
}
