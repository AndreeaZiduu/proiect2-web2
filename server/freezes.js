import { attendanceEvidence, scheduledUseStart } from './class-timing.js';
import { lockSchedule } from './schedule-lock.js';
import { createHmac } from 'node:crypto';
import { activeBookingsForGrant, applyBookingCancellations } from './reservations.js';
import { refundable } from './subscription-selection.js';
import { terminalGrant } from './contract-corrections.js';
import { verifiedReversal } from './session-credits.js';
import { lockOperator, permits } from './authorization.js';
import {
  annualUsage, calculateEffectiveExpiry, checkRetroactiveFreeze, freezePolicy, interval,
  iso, lockMember, requireMember, studioDate, validateFreeze,
} from './subscriptions.js';

function view(row, staff) {
  const startDate = iso(row.startDate);
  const endExclusive = iso(row.endExclusive);
  const { start, end } = interval(startDate, endExclusive);
  const { id, excessDays, overrideAnnualLimit, overrideMinimumDuration, reason, createdById, createdAt } = row;
  const audit = staff ? { overrideAnnualLimit, overrideMinimumDuration, reason, createdById, createdAt } : {};
  const disposition = row.processedAt ? { conversionId: row.conversionId, transferredToId: row.transferredToId,
    cancellationReason: row.cancellationReason } : {};
  return { id, startDate, endExclusive, days: end - start, excessDays, ...disposition, ...audit };
}

async function memberHistory(tx, accountId, subscriptionId, excludeOwn = false) {
  const rows = await tx.subscriptionFreeze.findMany({
    where: { processedAt: null, subscription: { accountId }, subscriptionId: excludeOwn ? { not: subscriptionId } : undefined },
    select: { subscriptionId: true, startDate: true, endExclusive: true },
  });
  const own = [], others = [];
  for (const row of rows) {
    const bucket = row.subscriptionId === subscriptionId ? own : others;
    bucket.push({ startDate: iso(row.startDate), endExclusive: iso(row.endExclusive) });
  }
  return { own, others };
}

export async function freezeHistory(db, context, accountId, subscriptionId, staff) {
  return db.$transaction(async tx => {
    if (!await lockOperator(tx, context)) throw new Error('ACCESS_DENIED');
    const sub = await tx.subscription.findFirst({
      where: { id: subscriptionId, accountId },
      select: { replacedAt: true, rootSubscriptionId: true, correctedGrants: terminalGrant, originalExpiryDate: true, freezeEligible: true, initialSessionLimit: true,
        freezes: { orderBy: { startDate: 'asc' } } },
    });
    if (!sub) throw new Error('SUBSCRIPTION_NOT_FOUND');
    const member = await tx.account.findFirst({
      where: { id: accountId, enabled: true, roles: { some: { role: 'MEMBER' } } }, select: { id: true },
    });
    if (!member) throw new Error('MEMBER_REQUIRED');
    const freezes = sub.freezes.map(row => view(row, staff));
    const active = freezes.filter((_, i) => !sub.freezes[i].processedAt);
    const { others } = await memberHistory(tx, accountId, subscriptionId, true);
    const head = sub.replacedAt && sub.rootSubscriptionId && !sub.correctedGrants.length
      ? await tx.contractCorrection.findFirst({ where: { rootSubscriptionId: sub.rootSubscriptionId, next: null },
        select: { adjustment: { select: { snapshot: true } } } }) : null;
    const past = head?.adjustment.snapshot.corrected.subscriptions.find(s => s.subscriptionId === subscriptionId);
    const originalExpiryDate = past?.originalExpiryDate ?? iso(sub.correctedGrants[0]?.baseExpiryDate ?? sub.originalExpiryDate);
    const asOf = studioDate(new Date());
    return { asOf, freezes, originalExpiryDate, freezeEligible: sub.initialSessionLimit === 1 ? false : sub.freezeEligible,
      effectiveExpiry: past?.effectiveExpiryDate ?? calculateEffectiveExpiry(originalExpiryDate, active),
      annualUsage: annualUsage([...active, ...others], freezePolicy.maxDays, Number(asOf.slice(0, 4))) };
  }, { isolationLevel: 'RepeatableRead' });
}

// D-032. Resolve ownership without reading usage, then lock key → member → subscription.
// The next READ COMMITTED statement sees the previous writer's committed history.
async function lockSubscription(tx, context, subscriptionId, id) {
  const target = await tx.subscription.findUnique({ where: { id: subscriptionId }, select: { accountId: true } });
  if (!target || (context.activeRole === 'MEMBER' && target.accountId !== context.accountId)) {
    throw new Error('SUBSCRIPTION_NOT_FOUND');
  }
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${id}::text, 0))`;
  await lockMember(tx, target.accountId);
  const [sub] = await tx.$queryRaw`
    SELECT "accountId", "replacedAt", "startDate", "originalExpiryDate", "freezeEligible", "initialSessionLimit"
    FROM "Subscription" WHERE id = ${subscriptionId}::uuid AND "accountId" = ${target.accountId}::uuid FOR UPDATE`;
  if (!sub) throw new Error('SUBSCRIPTION_NOT_FOUND');
  if (!await lockOperator(tx, context)) throw new Error('ACCESS_DENIED');
  await requireMember(tx, sub.accountId);
  const revision = await tx.contractCorrection.findFirst({ where: { subscriptionId, next: null } });
  if (revision) sub.originalExpiryDate = revision.baseExpiryDate;
  return sub;
}

export async function recordFreeze(db, context, candidate, policy = freezePolicy, today = () => studioDate(new Date()), options = {}) {
  const { id, subscriptionId, startDate, endExclusive, reason = null, overrideAnnualLimit = false, overrideMinimumDuration = false } = candidate;
  const limits = { ...policy };
  const { maxDays } = limits;
  const requested = { startDate, endExclusive };
  interval(startDate, endExclusive);
  if (!permits(context, ['MEMBER', 'RECEPTIONIST', 'MANAGER'])) throw new Error('ACCESS_DENIED');
  return db.$transaction(async tx => {
    const sub = await lockSubscription(tx, context, subscriptionId, id);
    await lockSchedule(tx);
    if (!await lockOperator(tx, context)) throw new Error('ACCESS_DENIED');
    const asOf = today();
    if (overrideAnnualLimit || overrideMinimumDuration) checkRetroactiveFreeze(context.activeRole, reason);
    if (!sub.freezeEligible || sub.initialSessionLimit === 1) throw new Error('INELIGIBLE');
    const existing = await tx.subscriptionFreeze.findUnique({ where: { id } });
    if (existing && (existing.createdById !== context.accountId || existing.subscriptionId !== subscriptionId ||
        iso(existing.startDate) !== startDate || iso(existing.endExclusive) !== endExclusive ||
        existing.reason !== reason || existing.overrideAnnualLimit !== overrideAnnualLimit ||
        existing.overrideMinimumDuration !== overrideMinimumDuration)) {
      throw new Error('KEY_CONFLICT');
    }
    if (!existing && sub.replacedAt) throw new Error('SUBSCRIPTION_REPLACED');
    const originalExpiryDate = iso(sub.originalExpiryDate);
    const { own, others } = await memberHistory(tx, sub.accountId, subscriptionId);
    // A retry after midnight is a read of the accepted operation, not a new backdate.
    const all = [...own, ...others];
    if (!existing) all.push(requested);
    const usage = annualUsage(all, maxDays, Number(asOf.slice(0, 4)));
    let row = existing;
    if (!row) {
      if (startDate < asOf) checkRetroactiveFreeze(context.activeRole, reason);
      const previous = calculateEffectiveExpiry(originalExpiryDate, own);
      if (startDate < iso(sub.startDate) || startDate >= previous) throw new Error('OUTSIDE_VALIDITY');
      validateFreeze(requested, own, limits, { overrideAnnualLimit, overrideMinimumDuration }, usage);
      const now = new Date();
      const bookings = await activeBookingsForGrant(tx, subscriptionId);
      const affected = bookings.filter(({ reservation, use, attendanceEvents }) => {
        const { startsAt } = reservation.occurrence;
        const day = studioDate(startsAt);
        if (!(startDate <= day && day < endExclusive)) return false;
        if (attendanceEvidence({ ...use, allocation: { attendanceEvents, reservation } }, now)?.accessedAt) {
          throw new Error('AMBIGUOUS_ACCESS');
        }
        return startsAt > now;
      }).map(({ id: allocationId, reservation, use }) => ({
        allocationId, reservationId: reservation.id, occurrenceId: reservation.occurrenceId,
        startsAt: reservation.occurrence.startsAt.toISOString(), useId: use.id,
        creditRestored: refundable(reservation.occurrence.startsAt, now),
      }));
      const effectiveExpiry = calculateEffectiveExpiry(originalExpiryDate, [...own, requested]);
      const facts = { subscriptionId, startDate, endExclusive, reason, overrideAnnualLimit, overrideMinimumDuration };
      const version = options.secret && createHmac('sha256', options.secret).update(JSON.stringify({
        facts, affected, originalExpiryDate, effectiveExpiry, usage, asOf,
      })).digest('base64url');
      if (startDate < asOf) {
        // The member and grant are locked. A net debit inside a backdated
        // freeze cannot be silently removed or assumed to be unused.
        const uses = await tx.sessionCreditEntry.findMany({
          where: { subscriptionId, kind: 'USE' }, include: { reversals: true, allocation: { include: { reservation: { include: { occurrence: true } } } } },
        });
        if (uses.some(e => {
          const day = studioDate(scheduledUseStart(e));
          return startDate <= day && day < endExclusive && !affected.some(item => item.useId === e.id) &&
            !verifiedReversal(e, e.reversals[0]);
        })) throw new Error('AMBIGUOUS_ACCESS');
      }
      if (options.preview) return { reservationsToCancel: affected, effectiveExpiry, previewVersion: version };
      if (options.previewVersion && options.previewVersion !== version) throw new Error('PREVIEW_STALE');
      if (affected.length && (!options.previewVersion || !options.acceptReservationCancellations)) {
        throw new Error('RESERVATION_CANCELLATION_CONSENT_REQUIRED');
      }
      // Attribute only the excess introduced by this operation in each affected year.
      const totals = new Map(usage.map(r => [r.year, r.usedDays]));
      const excessDays = annualUsage([requested], maxDays).reduce((total, { year, usedDays }) =>
        total + Math.min(usedDays, Math.max(0, totals.get(year) - maxDays)), 0);
      row = await tx.subscriptionFreeze.create({ data: {
        id, subscriptionId, startDate: new Date(startDate), endExclusive: new Date(endExclusive),
        createdById: context.accountId, reason, overrideAnnualLimit, overrideMinimumDuration, excessDays,
      } });
      await applyBookingCancellations(tx, context.accountId, affected, now, 'FREEZE');
      own.push(requested);
    }
    const freeze = view(row, context.activeRole !== 'MEMBER');
    return { freeze, originalExpiryDate, effectiveExpiry: calculateEffectiveExpiry(originalExpiryDate, own),
      annualUsage: usage, usedDays: usage.find(r => r.year === Number(startDate.slice(0, 4))).usedDays };
  }, { isolationLevel: 'ReadCommitted' });
}
