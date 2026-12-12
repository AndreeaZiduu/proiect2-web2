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
