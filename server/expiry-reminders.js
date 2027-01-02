import { instant } from './schedule.js';
import { calculateOriginalExpiry, effectiveSubscriptionExpiries, iso, studioDate } from './subscriptions.js';

const offsets = [7, 3, 1];

export async function runExpiryReminderJob(db, now = new Date(), { queueEmail = false } = {}) {
  const today = studioDate(now);
  if (now < instant(today, '09:00')) return 0;
  const dates = new Map(offsets.map(days => [calculateOriginalExpiry(today, days, 'DAY'), days]));
  return db.$transaction(async tx => {
    const candidates = await effectiveSubscriptionExpiries(tx, today, dates.keys().next().value);
    const data = candidates.filter(row => dates.has(row.effectiveExpiry)).map(row => ({
      subscriptionId: row.subscriptionId, effectiveExpiry: new Date(row.effectiveExpiry),
      leadDays: dates.get(row.effectiveExpiry), generatedAt: now, emailPending: queueEmail,
    }));
    if (!data.length) return 0;
    return (await tx.expiryReminder.createMany({ data, skipDuplicates: true })).count;
  }, { isolationLevel: 'ReadCommitted' });
}

export async function expiryReminders(tx, memberId, now) {
  const today = studioDate(now);
  const current = new Map((await effectiveSubscriptionExpiries(tx, today,
    calculateOriginalExpiry(today, 7, 'DAY'), memberId)).map(row => [row.subscriptionId, row.effectiveExpiry]));
  const rows = await tx.expiryReminder.findMany({
    where: { subscriptionId: { in: [...current.keys()] } },
    select: { subscriptionId: true, effectiveExpiry: true, leadDays: true, generatedAt: true },
    orderBy: [{ generatedAt: 'desc' }, { subscriptionId: 'asc' }, { leadDays: 'asc' }],
  });
  return { reminders: rows.filter(row => iso(row.effectiveExpiry) === current.get(row.subscriptionId))
    .map(row => ({ ...row, effectiveExpiry: iso(row.effectiveExpiry) })) };
}

export async function expiringSubscriptions(tx, days, now) {
  const from = studioDate(now);
  const through = calculateOriginalExpiry(from, days, 'DAY');
  const subscriptions = await effectiveSubscriptionExpiries(tx, from, through);
  subscriptions.sort((a, b) => a.effectiveExpiry.localeCompare(b.effectiveExpiry) || a.subscriptionId.localeCompare(b.subscriptionId));
  return { from, through, days, subscriptions };
}
