import { lockOperator, permits } from './authorization.js';
import { lockSchedule } from './schedule-lock.js';

const day = 86400000;
const fields = ['enabled', 'threshold', 'windowDays', 'restrictionDays'];

export async function advanceBookingBlocked(tx, memberId, now) {
  const { enabled, threshold, windowDays, restrictionDays } = await tx.noShowSettings.findUniqueOrThrow({ where: { id: 1 } });
  if (!enabled) return false;
  const activeSince = +now - restrictionDays * day;
  const earliest = new Date(Math.max(0, activeSince - windowDays * day));
  const absences = await tx.$queryRaw`
    SELECT c."endsAt" FROM "Reservation" r
    JOIN "ClassOccurrence" c ON c.id = r."occurrenceId"
    JOIN LATERAL (
      SELECT e.status FROM "AttendanceEvent" e WHERE e."reservationId" = r.id
      ORDER BY e.sequence DESC LIMIT 1
    ) latest ON latest.status = 'NO_SHOW'
    WHERE r."memberId" = ${memberId}::uuid AND r."cancelledAt" IS NULL AND c."cancelledAt" IS NULL
      AND c."endsAt" >= ${earliest} AND c."endsAt" <= ${now}
    ORDER BY c."endsAt", c.id
  `;
  // A qualifying absence starts or extends the restriction. Closing later or
  // retrying a request does not move the underlying class end.
  for (let i = threshold - 1; i < absences.length; i++) {
    const trigger = +absences[i].endsAt;
    if (trigger > activeSince && trigger - absences[i - threshold + 1].endsAt <= windowDays * day) {
      return true;
    }
  }
  return false;
}

export function noShowSettings(db, context, change, key) {
  if (!permits(context, ['MANAGER'])) throw new Error('ACCESS_DENIED');
  if (change !== null && (!change || Array.isArray(change) || Object.keys(change).length !== fields.length ||
      typeof change.enabled !== 'boolean' || fields.slice(1).some(name =>
        !Number.isInteger(change[name]) || change[name] < 1 || change[name] > 2147483647))) {
    throw new Error('INVALID_REQUEST');
  }
  return db.$transaction(async tx => {
    await lockSchedule(tx);
    if (!await lockOperator(tx, context)) throw new Error('ACCESS_DENIED');
    const where = { id: 1 };
    const select = { enabled: true, threshold: true, windowDays: true, restrictionDays: true };
    if (change === null) return tx.noShowSettings.findUniqueOrThrow({ where, select });
    const identity = { operatorId: context.accountId, operationKey: key };
    const previous = await tx.noShowPolicyChange.findUnique({ where: { operatorId_operationKey: identity } });
    if (previous) {
      if (fields.some(name => previous.policy[name] !== change[name])) throw new Error('KEY_CONFLICT');
      return previous.policy;
    }
    const policy = await tx.noShowSettings.update({ where, select, data: change });
    await tx.noShowPolicyChange.create({ data: { ...identity, policy } });
    return policy;
  }, { isolationLevel: 'ReadCommitted' });
}
