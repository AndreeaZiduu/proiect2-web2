import { createHmac } from 'node:crypto';
import { lockOperator, permits } from './authorization.js';
import { financialRelations } from './collections.js';
import { reconstruct } from './contract-reconstruction.js';
import { checkRetroactiveFreeze, interval, iso, isUuid, requireMember } from './subscriptions.js';

const fields = ['action', 'subscriptionId', 'startDate', 'endExclusive', 'reason',
  'overrideMinimumDuration', 'overrideAnnualLimit'];

function parse(context, body) {
  if (!permits(context, ['MANAGER'])) throw new Error('ACCESS_DENIED');
  const { subscriptionId, startDate, endExclusive, reason, overrideMinimumDuration = false,
    overrideAnnualLimit = false } = body;
  if (!isUuid(subscriptionId) || Object.keys(body).some(k => !fields.includes(k)) ||
      typeof overrideAnnualLimit !== 'boolean' || typeof overrideMinimumDuration !== 'boolean') {
    throw new Error('INVALID_REQUEST');
  }
  interval(startDate, endExclusive);
  checkRetroactiveFreeze(context.activeRole, reason);
  return { subscriptionId: subscriptionId.toLowerCase(), startDate, endExclusive, reason: reason.trim(),
    overrideMinimumDuration, overrideAnnualLimit };
}

const incompatible = new Set(['INSUFFICIENT_HISTORY', 'UNVERIFIED_PRIOR_ADJUSTMENT', 'SUBSCRIPTION_FROZEN',
  'AMBIGUOUS_ACCESS', 'SUBSCRIPTION_EXPIRED', 'SUBSCRIPTION_NOT_STARTED', 'SUBSCRIPTION_EXHAUSTED',
  'INVALID_FREEZE_HISTORY', 'INVALID_ACTIVATION', 'INVALID_VALIDITY', 'INVALID_PRODUCT',
  'INVALID_REFERENCE_DAYS', 'INVALID_REMAINDER', 'INVALID_CONTRACT', 'INVALID_CONSUMPTION']);

export async function previewRetroactive(db, context, body, secret) {
  const request = parse(context, body);
  try {
    return await db.$transaction(async tx => {
      if (!await lockOperator(tx, context)) throw new Error('ACCESS_DENIED');
      const asOf = new Date();
      const selected = await tx.subscription.findUnique({ where: { id: request.subscriptionId },
        select: { accountId: true, rootSubscriptionId: true } });
      if (!selected) throw new Error('SUBSCRIPTION_NOT_FOUND');
      const { accountId, rootSubscriptionId } = selected;
      if (!rootSubscriptionId) throw new Error('INSUFFICIENT_HISTORY');
      await requireMember(tx, accountId);
      const rows = await tx.subscription.findMany({ where: { accountId, rootSubscriptionId }, orderBy: { id: 'asc' },
        include: { ...financialRelations, freezes: { orderBy: { id: 'asc' } },
          creditEntries: { orderBy: { id: 'asc' } } } });
      const others = await tx.subscriptionFreeze.findMany({ where: { processedAt: null, subscription: { accountId },
        subscriptionId: { notIn: rows.map(row => row.id) } }, select: { startDate: true, endExclusive: true } });
      const result = reconstruct(rows, others.map(f => ({ startDate: iso(f.startDate), endExclusive: iso(f.endExclusive) })),
        request, asOf);
      // Bind identities in addition to the projected amounts, without exposing audit data.
      const inputs = rows.map(row => ({
        id: row.id, planId: row.planId, activatedAt: row.activatedAt, serviceId: row.serviceId,
        freezes: row.freezes.map(f => [f.id, f.transferredToId, f.processedAt, f.cancellationReason]),
        uses: row.creditEntries.map(e => [e.id, e.kind, e.classStart, e.reversalOfId]),
        movements: row.financialEntries.map(e => [e.id, e.occurredAt]).sort(([a], [b]) => a.localeCompare(b)),
      }));
      const action = 'PREVIEW_RETROACTIVE';
      const previewVersion = createHmac('sha256', secret)
        .update(JSON.stringify({ action, request, inputs, result })).digest('base64url');
      return { status: 200, body: { action, eligible: true, rootSubscriptionId,
        subscriptionId: request.subscriptionId, ...result, previewVersion } };
    }, { isolationLevel: 'RepeatableRead' });
  } catch (error) {
    if (!incompatible.has(error.message)) throw error;
    return { status: 422, body: { eligible: false, code: error.message } };
  }
}
