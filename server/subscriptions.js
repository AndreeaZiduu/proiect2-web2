import { randomUUID } from 'node:crypto';
import { canManageSubscriptions, lockOperator } from './authorization.js';
import { validWindows } from './subscription-selection.js';
import { lockSettings } from './consumption-settings.js';
// Inputs are already normalized civil dates (YYYY-MM-DD), never local timestamps.
// endExclusive is the first day outside a freeze. The studio uses civil days in Europe/Bucharest.
const dayMs = 86400000;

function day(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('INVALID_DATE');
  const date = new Date(value);
  if (!Number.isFinite(date.getTime()) || iso(date) !== value || value.startsWith('0000')) {
    throw new Error('INVALID_DATE');
  }
  return date.getTime() / dayMs;
}

export function iso(date) {
  return date.toISOString().slice(0, 10);
}

export function interval(startDate, endExclusive) {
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

// D-028. Server policy, independent of user input and commercial prices.
export const freezePolicy = Object.freeze({ minDays: 4, maxDays: 30 });

// Each subscription contributes its own days, even for coincident dates.
export function annualUsage(ranges, maxDays, currentYear) {
  const totals = new Map();
  if (currentYear) totals.set(currentYear, 0);
  for (const { startDate, endExclusive } of ranges) {
    const { start, end } = interval(startDate, endExclusive);
    let cursor = start;
    for (let year = Number(startDate.slice(0, 4)); cursor < end; year++) {
      const next = year === 9999 ? end : Math.min(end, day(String(year + 1).padStart(4, '0') + '-01-01'));
      totals.set(year, (totals.get(year) ?? 0) + next - cursor);
      cursor = next;
    }
  }
  return [...totals].sort(([a], [b]) => a - b).map(([year, usedDays]) =>
    ({ year, usedDays, remainingDays: Math.max(0, maxDays - usedDays) }));
}

export function validateFreeze(candidate, history, policy, { overrideAnnualLimit, overrideMinimumDuration } = {}, totals) {
  const { minDays, maxDays } = policy ?? {};
  if (!Number.isSafeInteger(minDays) || minDays < 1 || !Number.isSafeInteger(maxDays) || maxDays < 1) {
    throw new Error('INVALID_POLICY');
  }
  const { start, end } = interval(candidate.startDate, candidate.endExclusive);
  if (!overrideMinimumDuration && end - start < minDays) throw new Error('MIN_DAYS');
  checkedIntervals([...history, candidate]);
  const affected = annualUsage([candidate], maxDays);
  totals ??= annualUsage([...history, candidate], maxDays);
  const used = new Map(totals.map(row => [row.year, row.usedDays]));
  if (!overrideAnnualLimit && affected.some(({ year }) => used.get(year) > maxDays)) throw new Error('MAX_DAYS');
  return used.get(affected[0].year);
}

export function checkRetroactiveFreeze(activeRole, reason) {
  if (activeRole !== 'MANAGER') throw new Error('MANAGER_REQUIRED');
  if (typeof reason !== 'string' || !reason.trim()) throw new Error('REASON_REQUIRED');
  return true;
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
export async function activateSubscription(db, accountId, planId, instant, id, context) {
  if (!isUuid(accountId)) throw new Error('MEMBER_REQUIRED');
  if (!isUuid(planId)) throw new Error('INVALID_PLAN_ID');
  const activate = tx => activateInTransaction(tx, accountId, planId, instant, id, context);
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

export async function lockMember(tx, accountId) {
  // A fixed snapshot taken before waiting could miss a committed debit.
  const [row] = await tx.$queryRaw`SELECT current_setting('transaction_isolation') AS level
    FROM pg_advisory_xact_lock(hashtextextended(${accountId.toLowerCase()}::text, 1))`;
  if (row.level !== 'read committed') throw new Error('READ_COMMITTED_REQUIRED');
}

// Call under the member lock so the purchases and their uses belong to one logical snapshot.
export async function portfolio(tx, accountId, date) {
  const rows = await listSubscriptions(tx, accountId, date);
  const totals = await tx.sessionCreditEntry.groupBy({
    by: ['subscriptionId', 'kind'], where: { subscriptionId: { in: rows.map(row => row.id) },
      OR: [{ allocation: null }, { allocation: { transferId: null } }] }, _count: true,
  });
  const counts = new Map(totals.map(row => [row.subscriptionId + row.kind, row._count]));
  return rows.map(row => {
    const used = (counts.get(row.id + 'USE') ?? 0) - (counts.get(row.id + 'REFUND') ?? 0);
    return { ...row, remaining: row.initialSessionLimit === null ? null : row.initialSessionLimit - used };
  });
}

async function activateInTransaction(tx, accountId, planId, instant, id, context) {
  if (context) await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${id}::text, 0))`;
  await lockMember(tx, accountId);
  const settings = await lockSettings(tx);
  // One statement keeps the commercial terms and service in the same PostgreSQL snapshot.
  const readPlan = () => tx.$queryRaw`
    SELECT p."freezeEligible", p.source, p.type, p.price, p.currency, p."sessionLimit", p."serviceId",
           p."validityUnit", p."validityValue", s.type AS "serviceType", s."durationMinutes",
           (SELECT json_agg(json_build_object('weekday', w.weekday, 'startMinute', w."startMinute",
               'endMinute', w."endMinute") ORDER BY w.weekday, w."startMinute", w."endMinute")
            FROM "OffPeakWindow" w WHERE w."planId" = p.id) AS windows
    FROM "SubscriptionPlan" p LEFT JOIN "Service" s ON s.id = p."serviceId"
    WHERE p.id = ${planId}::uuid`;
  let [plan] = await readPlan();
  if (plan?.type === 'OFF_PEAK') {
    // Wait for an off-peak update, then read the windows from a fresh statement.
    await tx.$queryRaw`SELECT id FROM "SubscriptionPlan" WHERE id = ${planId}::uuid FOR KEY SHARE`;
    [plan] = await readPlan();
  }
  if (context) {
    if (!canManageSubscriptions(context) || !await lockOperator(tx, context)) throw new Error('ACCESS_DENIED');
    const receipt = await tx.subscription.findUnique({ where: { id } });
    if (receipt) {
      if (receipt.accountId !== accountId || receipt.planId !== planId) throw new Error('KEY_CONFLICT');
      await requireMember(tx, accountId);
      return receipt;
    }
  }
  await requireMember(tx, accountId);
  const activatedAt = context ? new Date() : instant;
  const startDate = studioDate(activatedAt);
  if (!settings.simultaneous) {
    const current = (await portfolio(tx, accountId, startDate))
      .filter(row => ['ACTIVE', 'FROZEN'].includes(row.state));
    if (current.some(row => row.planType === 'UNLIMITED' || row.remaining > 0)) throw new Error('SIMULTANEOUS_DISABLED');
    if (current.some(row => !row.planType)) throw new Error('UNKNOWN_TERMS');
  }

  if (!plan) throw new Error('PLAN_NOT_FOUND');
  if (!canActivatePlan(plan)) throw new Error('INCOMPLETE_PLAN');
  const expiry = calculateOriginalExpiry(startDate, plan.validityValue, plan.validityUnit);
  const subscriptionId = id ?? randomUUID();
  const days = plan.type === 'UNLIMITED' ? day(expiry) - day(startDate) : null;
  // Express the exact decimal as a fraction of a ban, even for legacy tariff scales.
  const digits = Math.max(2, plan.price.decimalPlaces());
  return tx.subscription.create({ data: {
    id: subscriptionId, rootSubscriptionId: subscriptionId, activatedAt,
    validityUnit: plan.validityUnit, validityValue: plan.validityValue, planSource: plan.source,
    referencePrice: plan.price, contractNumerator: plan.price.toFixed(digits).replace('.', ''),
    contractDenominator: (10n ** BigInt(digits - 2)).toString(),
    grantedActiveDays: days, referenceDays: days,
    offPeakWindows: plan.type === 'OFF_PEAK' ? plan.windows : undefined,
    accountId, planId, startDate: new Date(startDate), originalExpiryDate: new Date(expiry),
    purchasePrice: plan.price, currency: plan.currency, initialSessionLimit: plan.sessionLimit,
    planType: plan.type, serviceId: plan.serviceId, serviceType: plan.serviceType,
    freezeEligible: plan.freezeEligible,
    durationMinutes: plan.durationMinutes,
  } });
}

// Never substitute current catalog values for unknown legacy purchase terms.
export async function listSubscriptions(db, accountId, date, subscriptionId = null) {
  if (!isUuid(accountId)) throw new Error('MEMBER_REQUIRED');
  return subscriptionRows(db, accountId, date, subscriptionId);
}

export async function effectiveSubscriptionExpiries(db, date, through, accountId = null) {
  const rows = await subscriptionRows(db, accountId, date, null);
  return rows.filter(row => !row.replacedAt && row.state !== 'NOT_STARTED' &&
    row.effectiveExpiry >= date && row.effectiveExpiry <= through)
    .map(row => ({ subscriptionId: row.id, memberId: row.accountId, planId: row.planId,
      effectiveExpiry: row.effectiveExpiry }));
}

async function subscriptionRows(db, accountId, date, subscriptionId) {
  day(date);
  // A concurrent purchase and freeze must appear together or neither should appear.
  const rows = await db.$queryRaw`
    SELECT s.*, coalesce(c."baseExpiryDate", (prior.data->>'originalExpiryDate')::date) AS "correctedBase",
      (prior.data->>'effectiveExpiryDate')::date AS "correctedExpiry", c."grantedActiveDays" AS "correctedDays",
      c."contractNumerator" AS "correctedNumerator", c."contractDenominator" AS "correctedDenominator", incoming."sourceId", outgoing."targetId", COALESCE((
      SELECT json_agg(json_build_object('startDate', f."startDate", 'endExclusive', f."endExclusive"))
      FROM "SubscriptionFreeze" f WHERE f."subscriptionId" = s.id AND f."processedAt" IS NULL
    ), '[]'::json) AS history
    FROM "Subscription" s
    LEFT JOIN "ContractCorrection" c ON c."subscriptionId" = s.id AND NOT EXISTS
      (SELECT FROM "ContractCorrection" n WHERE n."previousAdjustmentId" = c."adjustmentId")
    LEFT JOIN LATERAL (
      SELECT data FROM "ContractCorrection" head
      JOIN "FinancialAdjustment" a ON a.id=head."adjustmentId",
      jsonb_array_elements(a.snapshot #> '{corrected,subscriptions}') data
      WHERE s."replacedAt" IS NOT NULL AND head."rootSubscriptionId"=s."rootSubscriptionId"
        AND head."subscriptionId" <> s.id AND data->>'subscriptionId'=s.id::text
        AND NOT EXISTS (SELECT FROM "ContractCorrection" n WHERE n."previousAdjustmentId"=head."adjustmentId")
    ) prior ON true
    LEFT JOIN "SubscriptionConversion" incoming ON incoming."targetId" = s.id
    LEFT JOIN "SubscriptionConversion" outgoing ON outgoing."sourceId" = s.id
    WHERE (${accountId}::uuid = s."accountId" OR
      (${accountId}::uuid IS NULL AND s."replacedAt" IS NULL AND EXISTS (
        SELECT 1 FROM "Account" a JOIN "AccountRole" r ON r."accountId"=a.id
        WHERE a.id=s."accountId" AND a.enabled AND r.role='MEMBER'
      )))
      AND (${subscriptionId}::uuid IS NULL OR s.id = ${subscriptionId}::uuid)
    ORDER BY s."startDate" DESC, s.id ASC`;
  return rows.map(({ history, correctedBase, correctedExpiry, correctedDays, correctedNumerator, correctedDenominator, ...row }) => {
    if (correctedBase) row.originalExpiryDate = correctedBase;
    if (correctedNumerator) Object.assign(row, { grantedActiveDays: correctedDays,
      contractNumerator: correctedNumerator, contractDenominator: correctedDenominator });
    const effectiveExpiry = correctedExpiry ? iso(correctedExpiry) : calculateEffectiveExpiry(iso(row.originalExpiryDate), history);
    const state = row.replacedAt ? 'REPLACED' : calendarState(iso(row.startDate), effectiveExpiry, history, date);
    return { ...row, state, effectiveExpiry };
  });
}

export function canActivatePlan(plan) {
  if (!plan.source || !plan.serviceId || !plan.validityUnit || !plan.validityValue ||
      !/^[A-Z]{3}$/.test(plan.currency ?? '') || !plan.price.isFinite() || plan.price.isNegative()) return false;
  if (plan.type === 'UNLIMITED') return plan.sessionLimit === null;
  // Single sessions belong to a concrete booking, even if an old plan has a duration.
  if (!(plan.sessionLimit > 1)) return false;
  return plan.type === 'PACKAGE' || (plan.type === 'OFF_PEAK' && validWindows(plan.windows));
}

export function publicCatalog(db) {
  return listCatalog(db, false);
}

export function commercialCatalog(db) {
  return listCatalog(db, true);
}

async function listCatalog(db, commercial) {
  const rows = await db.$queryRaw`
    SELECT s.name AS "serviceName", s.type AS "serviceType", s."durationMinutes",
           p."serviceId", p.id, p.name, p.type, p.price, p.currency, p."sessionLimit",
           p."validityUnit", p."validityValue", p.source,
           (SELECT json_agg(json_build_object('weekday', w.weekday, 'startMinute', w."startMinute",
               'endMinute', w."endMinute"))
            FROM "OffPeakWindow" w WHERE w."planId" = p.id AND ${commercial}::boolean) AS windows
    FROM "Service" s JOIN "SubscriptionPlan" p ON p."serviceId" = s.id
    WHERE p.source = 'NOR' OR (${commercial}::boolean AND p.source = 'ACADEMIC') ORDER BY s.name, s.id, p.price, p.id`;
  const services = new Map();
  for (const row of rows) {
    const { serviceId, serviceName, serviceType, durationMinutes, id, name, type, price,
      currency, sessionLimit, validityUnit, validityValue } = row;
    if (!services.has(serviceId)) {
      services.set(serviceId, { id: serviceId, name: serviceName, type: serviceType, durationMinutes, plans: [] });
    }
    const canActivate = canActivatePlan(row);
    let unavailableReason = null;
    if (!canActivate) {
      if (sessionLimit === 1) unavailableReason = 'BOOKING_REQUIRED';
      else if (type === 'OFF_PEAK' && !validWindows(row.windows)) unavailableReason = 'OFF_PEAK_NOT_CONFIGURED';
      else unavailableReason = 'INCOMPLETE_PLAN';
    }
    services.get(serviceId).plans.push({ id, name, type, price: money(price), currency,
      sessionLimit, validityUnit, validityValue, canActivate, ...(commercial ? { source: row.source, unavailableReason } : {}) });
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
    ...(row.sourceId || row.targetId ? { rootSubscriptionId: row.rootSubscriptionId,
      sourceId: row.sourceId, targetId: row.targetId } : {}),
    purchasePrice: money(row.purchasePrice), startDate: iso(row.startDate), originalExpiryDate,
    effectiveExpiry: row.effectiveExpiry ?? originalExpiryDate, state: row.state ?? 'ACTIVE' };
}
