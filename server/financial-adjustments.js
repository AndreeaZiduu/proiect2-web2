import { attendanceEvidence, attendanceHistory, scheduledUseStart } from './class-timing.js';
import { lockSchedule } from './schedule-lock.js';
import { activeBookingsForGrant, applyBookingCancellations } from './reservations.js';
import { refundable } from './subscription-selection.js';
import { createHash, randomUUID, createHmac } from 'node:crypto';
import { lockOperator, permits } from './authorization.js';
import { versions } from './contract-corrections.js';
import { checkReferences, financialRelations, initialReceipts, lockReferences, refundDue } from './collections.js';
import { reconstruct } from './contract-reconstruction.js';
import { checkRetroactiveFreeze, freezePolicy, interval, iso, isUuid, lockMember, requireMember, studioDate } from './subscriptions.js';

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
      const { result, previewVersion } = await evaluate(tx, accountId, rootSubscriptionId, request, asOf, secret);
      const action = 'PREVIEW_RETROACTIVE';
      return { status: 200, body: { action, eligible: true, rootSubscriptionId,
        subscriptionId: request.subscriptionId, ...result, previewVersion } };
    }, { isolationLevel: 'RepeatableRead' });
  } catch (error) {
    if (!incompatible.has(error.message)) throw error;
    return { status: 422, body: { eligible: false, code: error.message } };
  }
}

async function evaluate(tx, accountId, rootSubscriptionId, request, asOf, secret) {
  const rows = await tx.subscription.findMany({ where: { accountId, rootSubscriptionId }, orderBy: { id: 'asc' },
    include: { ...financialRelations, freezes: { orderBy: { id: 'asc' } },
      creditEntries: { orderBy: { id: 'asc' },
        include: { allocation: { include: { attendanceEvents: attendanceHistory, reservation: { include: {
          occurrence: { include: { revisions: { select: { recordedAt: true, before: true } } } },
        } } } } } } } });
  const others = await tx.subscriptionFreeze.findMany({ where: { processedAt: null, subscription: { accountId },
    subscriptionId: { notIn: rows.map(row => row.id) } }, select: { startDate: true, endExclusive: true } });
  const result = reconstruct(rows, others.map(f => ({ startDate: iso(f.startDate), endExclusive: iso(f.endExclusive) })),
    request, asOf);
  const tip = result.corrected.subscriptions.at(-1);
  const bookings = await activeBookingsForGrant(tx, tip.subscriptionId);
  const affected = bookings.filter(({ reservation, use, attendanceEvents }) => {
    const { startsAt } = reservation.occurrence;
    const date = studioDate(startsAt);
    const incompatible = date < tip.startDate || date >= tip.effectiveExpiryDate ||
      tip.freezes.some(f => f.startDate <= date && date < f.endExclusive);
    if (incompatible && attendanceEvidence({ ...use, allocation: { attendanceEvents, reservation } }, asOf)?.accessedAt) {
      throw new Error('AMBIGUOUS_ACCESS');
    }
    return startsAt > asOf && incompatible;
  }).map(({ id: allocationId, reservation, use }) => ({
    allocationId, reservationId: reservation.id, occurrenceId: reservation.occurrenceId, useId: use.id,
    startsAt: reservation.occurrence.startsAt.toISOString(),
    creditRestored: refundable(reservation.occurrence.startsAt, asOf),
  }));
  if (affected.length) {
    result.effects.reservationsToCancel = affected;
    if (tip.planType !== 'UNLIMITED') {
      const refunded = affected.filter(item => item.creditRestored).length;
      tip.consumedUnits -= refunded;
      tip.remainingUnits += refunded;
    }
  }
  // Bind identities in addition to the projected amounts, without exposing audit data.
  const inputs = rows.map(row => ({
    id: row.id, planId: row.planId, activatedAt: row.activatedAt, serviceId: row.serviceId,
    freezes: row.freezes.map(f => [f.id, f.transferredToId, f.processedAt, f.cancellationReason]),
    uses: row.creditEntries.map(e => [e.id, e.kind, e.classStart, e.reversalOfId, e.cancelledAt, e.serviceId,
      ...(e.allocation?.reservation ? [scheduledUseStart(e, row.outgoing?.confirmedAt ?? asOf)] : []),
    ]),
    movements: row.financialEntries.map(e => [e.id, e.occurredAt, e.recordedAt]).sort(([a], [b]) => a.localeCompare(b)),
  }));
  if (result.effects.economicDifference.startsWith('-')) result.effects.dueDate = refundDue(asOf);
  const root = rows.find(row => row.id === rootSubscriptionId);
  const previous = versions(root).at(-1);
  const previousAdjustmentId = previous?.id ?? null;
  const action = 'PREVIEW_RETROACTIVE';
  const previewVersion = createHmac('sha256', secret)
    .update(JSON.stringify({ action, request, inputs, result, previousAdjustmentId })).digest('base64url');
  return { result, previewVersion, previousAdjustmentId, root, previous };
}

async function persistApproval(tx, evaluated, request, operatorId, operationKey, requestFingerprint, instant) {
  const { result: { before, corrected, effects }, root, previousAdjustmentId, previewVersion } = evaluated;
  const { currentSubscriptionId, rootSubscriptionId, currency } = corrected;
  const { subscriptionId, startDate, endExclusive, reason, overrideAnnualLimit, overrideMinimumDuration } = request;
  const adjustmentId = randomUUID(), freezeId = randomUUID();
  const amount = effects.economicDifference;
  const approvedAt = instant.toISOString();
  const dueDate = amount.startsWith('-') ? refundDue(instant) : null;
  const grant = corrected.subscriptions.at(-1);
  const remainder = corrected.conversions.at(-1)?.exactBani.remainder ?? { numerator: '0', denominator: '1' };
  const receipts = initialReceipts(root).sort((a, b) => a.occurredAt - b.occurredAt || a.id.localeCompare(b.id));
  const originalEntryId = receipts[0]?.id;
  if (!originalEntryId) throw new Error('INSUFFICIENT_HISTORY');
  const result = { adjustmentId, freezeId, subscriptionId, rootSubscriptionId, approvedAt, amount, currency,
    dueDate, financialPosition: corrected.financialPosition, contractualResult: {
      currentSubscriptionId, effectiveExpiryDate: grant.effectiveExpiryDate, remainingUnits: grant.remainingUnits } };
  const snapshot = { action: 'RETROACTIVE', kind: 'OMITTED_FREEZE', version: 1, originalEntryId,
    receiptIds: receipts.map(e => e.id), request: { ...request, rootSubscriptionId },
    identity: { adjustmentId, freezeId, previousAdjustmentId, currentSubscriptionId, currency },
    acceptance: { previewVersion, requestFingerprint }, before, corrected, calculation: effects,
    approval: { operatorId, role: 'MANAGER', approvedAt }, result };
  for (const sub of corrected.subscriptions) {
    for (const f of sub.freezes) if (f.id === 'omitted') f.id = freezeId;
  }
  const excessDays = corrected.annualFreezeUsage.reduce((sum, year) => {
    const old = before.annualFreezeUsage.find(y => y.year === year.year)?.usedDays ?? 0;
    return sum + Math.max(0, year.usedDays - Math.max(old, freezePolicy.maxDays));
  }, 0);
  await tx.subscriptionFreeze.create({ data: { id: freezeId, subscriptionId, reason, overrideAnnualLimit,
    overrideMinimumDuration, excessDays, startDate: new Date(startDate), endExclusive: new Date(endExclusive),
    createdAt: instant, createdById: operatorId } });
  await tx.financialAdjustment.create({ data: { id: adjustmentId, operationKey, operatorId, subscriptionId: root.id,
    originalEntryId, reason, currency, amount, snapshot, recordedAt: instant } });
  await tx.contractCorrection.create({ data: { adjustmentId, freezeId, previousAdjustmentId, rootSubscriptionId,
    subscriptionId: currentSubscriptionId, baseExpiryDate: new Date(grant.originalExpiryDate),
    grantedActiveDays: grant.planType === 'UNLIMITED' ? grant.grantedUnits : null,
    referenceDays: grant.referenceDays, contractNumerator: grant.contractValue.numerator,
    contractDenominator: grant.contractValue.denominator, remainderNumerator: remainder.numerator,
    remainderDenominator: remainder.denominator } });
  return result;
}

export async function approveRetroactive(db, context, body, key, secret) {
  const { previewVersion, acceptReservationCancellations, ...facts } = body;
  if (acceptReservationCancellations !== undefined && typeof acceptReservationCancellations !== 'boolean') {
    throw new Error('INVALID_REQUEST');
  }
  const request = parse(context, facts);
  if (!isUuid(key) || typeof previewVersion !== 'string' || !/^[\w-]{43}$/.test(previewVersion)) {
    throw new Error('INVALID_REQUEST');
  }
  const operationKey = key.toLowerCase(), operatorId = context.accountId;
  const fingerprint = createHash('sha256').update(JSON.stringify({ request, previewVersion, ...(acceptReservationCancellations !== undefined ? { acceptReservationCancellations } : {}) })).digest('hex');
  try {
    return await db.$transaction(async tx => {
      const owner = await tx.subscription.findUnique({ where: { id: request.subscriptionId },
        select: { accountId: true, rootSubscriptionId: true } });
      if (!owner) throw new Error('SUBSCRIPTION_NOT_FOUND');
      const { accountId, rootSubscriptionId } = owner;
      await lockReferences(tx, { operationKey });
      await lockMember(tx, accountId);
      await tx.$queryRaw`SELECT id FROM "Subscription" WHERE "accountId" = ${accountId}::uuid ORDER BY id FOR UPDATE`;
      await lockSchedule(tx);
      if (!await lockOperator(tx, context)) throw new Error('ACCESS_DENIED');
      const where = { operatorId_operationKey: { operatorId, operationKey } };
      const previous = await tx.financialAdjustment.findUnique({ where, include: { contractCorrection: true } });
      if (previous) {
        if (!previous.contractCorrection || previous.snapshot.acceptance.requestFingerprint !== fingerprint) {
          throw new Error('KEY_CONFLICT');
        }
        return { status: 201, body: previous.snapshot.result };
      }
      await requireMember(tx, accountId);
      await checkReferences(tx, { operationKey });
      if (await tx.financialEntry.findUnique({ where }) || await tx.subscriptionConversion.findUnique({ where })) {
        throw new Error('KEY_CONFLICT');
      }
      if (!rootSubscriptionId) throw new Error('INSUFFICIENT_HISTORY');
      const instant = new Date();
      const evaluated = await evaluate(tx, accountId, rootSubscriptionId, request, instant, secret);
      if (evaluated.previewVersion !== previewVersion) return { status: 409, body: { code: 'PREVIEW_STALE' } };
      if (evaluated.previous?.recordedAt > instant ||
          evaluated.result.before.conversions.at(-1)?.confirmedAt >= instant) throw new Error('INSUFFICIENT_HISTORY');
      const affected = evaluated.result.effects.reservationsToCancel ?? [];
      if (affected.length && !acceptReservationCancellations) {
        return { status: 422, body: { code: 'RESERVATION_CANCELLATION_CONSENT_REQUIRED' } };
      }
      const result = await persistApproval(tx, evaluated, request, operatorId, operationKey, fingerprint, instant);
      await applyBookingCancellations(tx, operatorId, affected, instant, 'FREEZE');
      return { status: 201, body: result };
    }, { isolationLevel: 'ReadCommitted' });
  } catch (error) {
    if (!incompatible.has(error.message)) throw error;
    return { status: 422, body: { eligible: false, code: error.message } };
  }
}
