import { instant } from './schedule.js';
import { calculateOriginalExpiry, effectiveSubscriptionExpiries, iso, studioDate } from './subscriptions.js';

const eligibleMember = { enabled: true, verificationRequired: false, roles: { some: { role: 'MEMBER' } } };
const timeLabel = new Intl.DateTimeFormat('ro-RO', {
  timeZone: 'Europe/Bucharest', dateStyle: 'medium', timeStyle: 'short',
});
const batch = 25;

async function claimOffer(db, id, now) {
  return db.$transaction(async tx => {
    const changed = await tx.waitlistNotice.updateMany({
      where: { id, emailPending: true }, data: { emailPending: false },
    });
    if (!changed.count) return null;
    const notice = await tx.waitlistNotice.findFirst({
      where: { id, kind: 'OFFERED', entry: {
        status: 'OFFERED', expiresAt: { gt: now }, member: eligibleMember,
        occurrence: { startsAt: { gt: now }, cancelledAt: null },
      } },
      select: { createdAt: true, entry: { select: {
        offeredAt: true, expiresAt: true, member: { select: { email: true } },
      } } },
    });
    return notice && notice.entry.offeredAt?.getTime() === notice.createdAt.getTime() ? notice.entry : null;
  });
}

async function claimReminder(db, key, today) {
  return db.$transaction(async tx => {
    const changed = await tx.expiryReminder.updateMany({ where: { ...key, emailPending: true }, data: { emailPending: false } });
    if (!changed.count) return null;
    const subscription = await tx.subscription.findFirst({
      where: { id: key.subscriptionId, account: eligibleMember },
      select: { accountId: true, account: { select: { email: true } } },
    });
    if (!subscription) return null;
    const expiry = iso(key.effectiveExpiry);
    if (calculateOriginalExpiry(today, key.leadDays, 'DAY') !== expiry) return null;
    const current = await effectiveSubscriptionExpiries(tx, today, expiry, subscription.accountId);
    return current.some(row => row.subscriptionId === key.subscriptionId && row.effectiveExpiry === expiry)
      ? subscription.account.email : null;
  });
}

export async function runAccountNotificationJob(db, { origin, mail }, clock = () => new Date()) {
  if (!mail.available) return;
  const now = clock();
  const start = instant(studioDate(now), '00:00');
  await db.waitlistNotice.updateMany({
    where: { emailPending: true, expiresAt: { lte: now } }, data: { emailPending: false },
  });
  await db.expiryReminder.updateMany({
    where: { emailPending: true, generatedAt: { lt: start } }, data: { emailPending: false },
  });

  // Commit the claim before using the external transport. An uncertain delivery
  // is never resent automatically, including after a process restart.
  const offers = await db.waitlistNotice.findMany({
    where: { emailPending: true }, select: { id: true }, take: batch, orderBy: { expiresAt: 'asc' },
  });
  for (const { id } of offers) {
    const offer = await claimOffer(db, id, clock());
    if (offer && offer.expiresAt > clock() && mail.allows(offer.member.email)) await mail.send({
      to: offer.member.email, subject: 'Loc disponibil · AMA Pilates',
      text: 'Ai un loc disponibil pe lista de așteptare. Confirmă în aplicație până la ' + timeLabel.format(offer.expiresAt) + '.',
      link: new URL('/login', origin).href,
    });
  }

  const reminders = await db.expiryReminder.findMany({
    where: { emailPending: true, generatedAt: { gte: start, lte: now } }, take: batch, orderBy: { generatedAt: 'asc' },
    select: { subscriptionId: true, effectiveExpiry: true, leadDays: true },
  });
  for (const key of reminders) {
    const to = await claimReminder(db, key, studioDate(clock()));
    if (to && mail.allows(to)) await mail.send({
      to, subject: 'Abonamentul expiră · AMA Pilates',
      text: 'Expirarea înregistrată pentru abonament este ' + iso(key.effectiveExpiry) + '. Consultă detaliile în aplicație.',
      link: new URL('/login', origin).href,
    });
  }
}
