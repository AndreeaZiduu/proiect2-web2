// Inputs are already normalized civil dates (YYYY-MM-DD), never local timestamps.
// endExclusive is the first day outside a freeze. Studio input conventions are pending.
const dayMs = 86400000;

function day(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('INVALID_DATE');
  const date = new Date(value);
  if (!Number.isFinite(date.getTime()) || iso(date) !== value || value.startsWith('0000')) {
    throw new Error('INVALID_DATE');
  }
  return date.getTime() / dayMs;
}

function iso(date) {
  return date.toISOString().slice(0, 10);
}

function interval(startDate, endExclusive) {
  const start = day(startDate);
  const end = day(endExclusive);
  if (end <= start) throw new Error('INVALID_INTERVAL');
  return { start, end };
}

function checkedIntervals(freezes) {
  const ranges = freezes.map(f => interval(f.startDate, f.endExclusive)).sort((a, b) => a.start - b.start);
  for (let i = 1; i < ranges.length; i++) {
    if (ranges[i].start < ranges[i - 1].end) throw new Error('OVERLAP');
  }
  return ranges;
}

export function calculateEffectiveExpiry(originalExpiryDate, freezes) {
  const expiry = checkedIntervals(freezes)
    .reduce((date, range) => date + (range.end - range.start), day(originalExpiryDate));
  if (expiry > day('9999-12-31')) throw new Error('INVALID_DATE');
  return iso(new Date(expiry * dayMs));
}

export function validateFreeze(candidate, history, policy) {
  const { minDays, maxDays, periodStart, periodEndExclusive } = policy ?? {};
  if (!Number.isSafeInteger(minDays) || minDays < 0 || !Number.isSafeInteger(maxDays) || maxDays < 0) {
    throw new Error('INVALID_POLICY');
  }
  const period = interval(periodStart, periodEndExclusive);
  const current = interval(candidate.startDate, candidate.endExclusive);
  if (current.start < period.start || current.end > period.end) throw new Error('UNRESOLVED_PERIOD');
  if (current.end - current.start < minDays) throw new Error('MIN_DAYS');

  let usedDays = 0;
  for (const range of checkedIntervals([...history, candidate])) {
    if (range.end <= period.start || range.start >= period.end) continue;
    // Splitting a freeze across policy periods needs the studio's rule.
    if (range.start < period.start || range.end > period.end) throw new Error('UNRESOLVED_PERIOD');
    usedDays += range.end - range.start;
  }
  if (usedDays > maxDays) throw new Error('MAX_DAYS');
  return usedDays;
}

// Pure domain condition only. This cannot authenticate an actor or grant a write.
export function checkRetroactiveFreeze(activeRole, reason) {
  if (activeRole !== 'MANAGER') throw new Error('MANAGER_REQUIRED');
  if (typeof reason !== 'string' || !reason.trim()) throw new Error('REASON_REQUIRED');
  return true;
}

// Internal only. Policy and business date must come from the server at integration.
export async function recordFreeze(db, candidate, policy, today) {
  const { subscriptionId, startDate, endExclusive, createdById, reason } = candidate;
  // Snapshot the primitive inputs before waiting for the subscription lock.
  const requested = { startDate, endExclusive };
  const limits = { ...policy };
  if (day(startDate) < day(today)) throw new Error('RETROACTIVE_DISABLED');

  return db.$transaction(async tx => {
    // All writers must lock this parent first. The next READ COMMITTED statement
    // sees the history committed by the previous holder, including the first freeze.
    const [subscription] = await tx.$queryRaw`
      SELECT "startDate", "originalExpiryDate" FROM "Subscription"
      WHERE id = ${subscriptionId}::uuid FOR UPDATE`;
    if (!subscription) throw new Error('SUBSCRIPTION_NOT_FOUND');
    const rows = await tx.subscriptionFreeze.findMany({
      where: { subscriptionId }, select: { startDate: true, endExclusive: true },
    });
    const history = rows.map(row => ({ startDate: iso(row.startDate), endExclusive: iso(row.endExclusive) }));
    const usedDays = validateFreeze(requested, history, limits);
    const original = iso(subscription.originalExpiryDate);
    const previous = calculateEffectiveExpiry(original, history);
    // Defer boundary cases that need the expiry-day convention.
    if (startDate < iso(subscription.startDate) || endExclusive > previous) {
      throw new Error('UNRESOLVED_COVERAGE');
    }
    const effectiveExpiry = calculateEffectiveExpiry(original, [...history, requested]);
    await tx.subscriptionFreeze.create({ data: {
      subscriptionId, createdById, reason, startDate: new Date(startDate), endExclusive: new Date(endExclusive),
    } });
    return { effectiveExpiry, usedDays };
  }, { isolationLevel: 'ReadCommitted' });
}

const bucharest = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit',
});

export function studioDate(instant) {
  if (!(instant instanceof Date) || !Number.isFinite(instant.getTime())) throw new Error('INVALID_DATE');
  return bucharest.format(instant);
}

// Date-only arithmetic uses UTC as a calendar, independently of the server timezone.
export function calculateOriginalExpiry(startDate, value, unit) {
  const start = day(startDate);
  if (!Number.isSafeInteger(value) || value <= 0) throw new Error('INVALID_VALIDITY');
  const end = new Date(start * dayMs);
  if (unit === 'MONTH') {
    // Clamp once in the target month, so 31 Jan + 2 months remains 31 Mar.
    const last = new Date(end);
    last.setUTCMonth(last.getUTCMonth() + value + 1, 0);
    end.setUTCMonth(end.getUTCMonth() + value, Math.min(end.getUTCDate(), last.getUTCDate()));
  } else if (unit === 'DAY' || unit === 'WEEK') {
    end.setUTCDate(end.getUTCDate() + value * (unit === 'WEEK' ? 7 : 1));
  } else {
    throw new Error('INVALID_VALIDITY');
  }
  if (!Number.isFinite(end.getTime()) || end.getUTCFullYear() > 9999) throw new Error('INVALID_VALIDITY');
  return iso(end);
}

function calendarState(startDate, effectiveExpiry, freezes, date) {
  const current = day(date);
  if (current < day(startDate)) return 'NOT_STARTED';
  if (current >= day(effectiveExpiry)) return 'EXPIRED';
  return freezes.some(f => f.startDate <= date && date < f.endExclusive) ? 'FROZEN' : 'ACTIVE';
}

export function getSubscriptionState({ startDate, originalExpiryDate, freezes }, date) {
  return calendarState(startDate, calculateEffectiveExpiry(originalExpiryDate, freezes), freezes, date);
}

export function isUuid(value) {
  return typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
}

// Accept a Prisma client or a caller-owned transaction. Never release the locks before the insert.
export async function activateSubscription(db, accountId, planId, instant, id) {
  if (!isUuid(accountId)) throw new Error('MEMBER_REQUIRED');
  if (!isUuid(planId)) throw new Error('INVALID_PLAN_ID');
  const startDate = studioDate(instant);
  const activate = tx => activateInTransaction(tx, accountId, planId, startDate, id);
  return db.$transaction ? db.$transaction(activate) : activate(db);
}

export async function requireMember(tx, accountId) {
  const [member] = await tx.$queryRaw`
    SELECT a.id FROM "Account" a
    JOIN "AccountRole" r ON r."accountId" = a.id
    WHERE a.id = ${accountId}::uuid AND a.enabled AND r.role = 'MEMBER'
    FOR SHARE OF a, r`;
  if (!member) throw new Error('MEMBER_REQUIRED');
}

async function activateInTransaction(tx, accountId, planId, startDate, id) {
  await requireMember(tx, accountId);

  // One statement keeps the commercial terms and service in the same PostgreSQL snapshot.
  const [plan] = await tx.$queryRaw`
    SELECT p.source, p.type, p.price, p.currency, p."sessionLimit", p."serviceId",
           p."validityUnit", p."validityValue", s.type AS "serviceType", s."durationMinutes"
    FROM "SubscriptionPlan" p LEFT JOIN "Service" s ON s.id = p."serviceId"
    WHERE p.id = ${planId}::uuid`;
  if (!plan) throw new Error('PLAN_NOT_FOUND');
  if (!canActivatePlan(plan)) throw new Error('INCOMPLETE_PLAN');
  const expiry = calculateOriginalExpiry(startDate, plan.validityValue, plan.validityUnit);
  return tx.subscription.create({ data: {
    id, accountId, planId, startDate: new Date(startDate), originalExpiryDate: new Date(expiry),
    purchasePrice: plan.price, currency: plan.currency, initialSessionLimit: plan.sessionLimit,
    planType: plan.type, serviceId: plan.serviceId, serviceType: plan.serviceType,
    durationMinutes: plan.durationMinutes,
  } });
}

// Never substitute current catalog values for unknown legacy purchase terms.
export async function listSubscriptions(db, accountId, date) {
  if (!isUuid(accountId)) throw new Error('MEMBER_REQUIRED');
  day(date);
  // A concurrent purchase and freeze must appear together or neither should appear.
  const rows = await db.$queryRaw`
    SELECT s.*, COALESCE((
      SELECT json_agg(json_build_object('startDate', f."startDate", 'endExclusive', f."endExclusive"))
      FROM "SubscriptionFreeze" f WHERE f."subscriptionId" = s.id
    ), '[]'::json) AS history
    FROM "Subscription" s
    WHERE s."accountId" = ${accountId}::uuid
    ORDER BY s."startDate" DESC, s.id ASC`;
  return rows.map(({ history, ...row }) => {
    const effectiveExpiry = calculateEffectiveExpiry(iso(row.originalExpiryDate), history);
    const state = calendarState(iso(row.startDate), effectiveExpiry, history, date);
    return { ...row, state, effectiveExpiry };
  });
}

function canActivatePlan(plan) {
  // Off-peak windows and single-session validity are still open in Q-013.
  return !(!plan.source || !plan.serviceId || !plan.validityUnit || !plan.validityValue ||
      !/^[A-Z]{3}$/.test(plan.currency ?? '') || !plan.price.isFinite() || plan.price.isNegative() ||
      plan.type === 'OFF_PEAK' || (plan.type === 'PACKAGE') !== (plan.sessionLimit !== null));
}

export async function publicCatalog(db) {
  const rows = await db.$queryRaw`
    SELECT s.name AS "serviceName", s.type AS "serviceType", s."durationMinutes",
           p."serviceId", p.id, p.name, p.type, p.price, p.currency, p."sessionLimit",
           p."validityUnit", p."validityValue", p.source
    FROM "Service" s JOIN "SubscriptionPlan" p ON p."serviceId" = s.id
    WHERE p.source = 'NOR' ORDER BY s.name, s.id, p.price, p.id`;
  const services = new Map();
  for (const row of rows) {
    const { serviceId, serviceName, serviceType, durationMinutes, id, name, type, price,
      currency, sessionLimit, validityUnit, validityValue } = row;
    if (!services.has(serviceId)) {
      services.set(serviceId, { id: serviceId, name: serviceName, type: serviceType, durationMinutes, plans: [] });
    }
    services.get(serviceId).plans.push({ id, name, type, price: money(price), currency,
      sessionLimit, validityUnit, validityValue, canActivate: canActivatePlan(row) });
  }
  return [...services.values()];
}

function money(value) {
  return value == null ? null : value.toFixed(Math.max(2, value.decimalPlaces()));
}

// A new purchase (including a replay of its receipt) has no freezes at issue time.
export function subscriptionView(row) {
  const { id, planId, serviceId, planType, serviceType, durationMinutes, currency, initialSessionLimit } = row;
  const originalExpiryDate = iso(row.originalExpiryDate);
  return { id, planId, serviceId, planType, serviceType, durationMinutes, currency, initialSessionLimit,
    purchasePrice: money(row.purchasePrice), startDate: iso(row.startDate), originalExpiryDate,
    effectiveExpiry: row.effectiveExpiry ?? originalExpiryDate, state: row.state ?? 'ACTIVE' };
}
