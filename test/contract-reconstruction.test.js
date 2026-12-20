import { Prisma } from '@prisma/client';
import { expect, it } from 'vitest';
import { reconstruct } from '../server/contract-reconstruction.js';

const decimal = n => new Prisma.Decimal(n);
const day = d => new Date(d + 'T09:00:00Z');
const asOf = day('2027-04-25');
const omitted = { subscriptionId: 'root', startDate: '2027-04-05', endExclusive: '2027-04-15' };

function grant(id, start, end, price, units, unlimited = false) {
  return { id, rootSubscriptionId: 'root', accountId: 'member', serviceId: 'group', planId: id,
    planType: unlimited ? 'UNLIMITED' : 'PACKAGE', currency: 'RON', freezeEligible: true,
    initialSessionLimit: unlimited ? null : units, grantedActiveDays: unlimited ? units : null,
    referenceDays: unlimited ? units : null, planSource: 'ACADEMIC', validityUnit: 'MONTH', validityValue: 1,
    activatedAt: day(start), startDate: new Date(start), originalExpiryDate: new Date(end),
    referencePrice: decimal(price), purchasePrice: decimal(price), contractNumerator: decimal(price * 100),
    contractDenominator: decimal(1), adjustments: [], creditEntries: [], financialEntries: [], freezes: [] };
}

function academic() {
  const root = grant('root', '2027-04-01', '2027-05-01', 200, 30, true);
  const target = grant('next', '2027-04-20', '2027-05-20', 300, 8);
  const entry = (sub, amount, occurredAt) => ({ id: sub.id + '-payment', kind: 'COLLECTION',
    currency: 'RON', amount: decimal(amount), subscriptionId: sub.id, occurredAt, adjustments: [] });
  root.financialEntries.push(entry(root, 200, root.activatedAt));
  const movement = { ...entry(target, '226.67', target.activatedAt), conversionId: 'change' };
  target.financialEntries.push(movement);
  root.replacedAt = target.activatedAt;
  root.outgoing = { id: 'change', sourceId: root.id, targetId: target.id, confirmedAt: target.activatedAt,
    effectiveDate: target.startDate, resetApplied: true, sourceExpiry: root.originalExpiryDate,
    targetExpiry: target.originalExpiryDate, grantedUnits: 30, consumedUnits: 19, currency: 'RON',
    sourceReferencePrice: decimal(200), targetReferencePrice: decimal(300), settlement: decimal('226.67'),
    differenceNumerator: decimal(68000), differenceDenominator: decimal(3), previousNumerator: decimal(0),
    previousDenominator: decimal(1), remainderNumerator: decimal(-1), remainderDenominator: decimal(3),
    movement, snapshot: { quote: { targetOriginalExpiry: '2027-05-20', targetExpiry: '2027-05-20',
      sourceExpiry: '2027-05-01', targetFreezeEligible: true,
      freezesToKeep: [], freezesToCancel: [], consumedActiveDays: 19, remainingActiveDays: 11,
      difference: '226.67', subscriptionId: 'root', targetPlanId: 'next', sourcePlanId: 'root' } } };
  return [root, target];
}

it('reconstructs the academic case without mutating the source or resetting twice', () => {
  const rows = academic();
  const old = JSON.stringify(rows);
  const result = reconstruct([...rows].reverse(), [], omitted, asOf);
  expect(result.effects.settlementChanges[0]).toMatchObject({ before: '226.67', corrected: '160.00', difference: '-66.67' });
  expect(result.before.conversions[0].exactBani.remainder).toEqual({ numerator: '-1', denominator: '3' });
  expect(result.corrected.conversions[0].exactBani.remainder).toEqual({ numerator: '0', denominator: '1' });
  expect(result.corrected.subscriptions[1].effectiveExpiryDate).toBe('2027-05-20');
  expect(JSON.stringify(rows)).toBe(old);
});

it.each([
  ['missing predecessor', rows => rows.shift()],
  ['inconsistent expiry', ([r]) => { r.outgoing.targetExpiry = new Date('2027-05-21'); }],
  ['missing historical terms', ([, t]) => { t.validityUnit = null; }],
  ['changed usage', ([r]) => { r.outgoing.consumedUnits--; }],
  ['altered carry', ([r]) => { r.outgoing.previousNumerator = decimal(1); }],
  ['lost snapshot', ([r]) => { r.outgoing.snapshot = {}; }],
  ['invalid grant duration', ([r]) => { r.grantedActiveDays = 29; }],
  ['inconsistent recorded quote', ([r]) => { r.outgoing.snapshot.quote.targetExpiry = '2027-05-21'; }],
  ['cycle', ([r]) => { r.outgoing.targetId = r.id; }],
])('refuses %s instead of guessing the original grant', (_, breakHistory) => {
  const rows = academic();
  breakHistory(rows);
  expect(() => reconstruct(rows, [], omitted, asOf)).toThrow('INSUFFICIENT_HISTORY');
});

it('does not infer prior corrected rights from a settlement-only snapshot', () => {
  const rows = academic();
  rows[0].adjustments.push({ snapshot: { action: 'RETROACTIVE' } });
  expect(() => reconstruct(rows, [], omitted, asOf)).toThrow('UNVERIFIED_PRIOR_ADJUSTMENT');
});

it('rejects a conversion inside the omitted freeze but accepts an exclusive end at conversion', () => {
  const run = endExclusive => reconstruct(academic(), [], { ...omitted, endExclusive }, asOf);
  expect(() => run('2027-04-21')).toThrow('SUBSCRIPTION_FROZEN');
  expect(run('2027-04-20').corrected.conversions[0].consumedUnits).toBe(4);
});

it('protects exercised access and ambiguous usage on the conversion date', () => {
  for (const date of ['2027-04-06', '2027-04-20']) {
    const rows = academic();
    rows[0].creditEntries.push({ id: 'use', kind: 'USE', classStart: day(date) });
    expect(() => reconstruct(rows, [], omitted, asOf)).toThrow('AMBIGUOUS_ACCESS');
  }
});

it('requires separate overrides and counts coincident days on other subscriptions', () => {
  const input = { ...omitted, endExclusive: '2027-04-07' };
  const other = [{ startDate: '2027-04-01', endExclusive: '2027-05-01' }];
  const run = flags => reconstruct(academic(), other, { ...input, ...flags }, asOf);
  expect(() => run({ overrideAnnualLimit: true })).toThrow('MIN_DAYS');
  expect(() => run({ overrideMinimumDuration: true })).toThrow('MAX_DAYS');
  expect(run({ overrideMinimumDuration: true, overrideAnnualLimit: true }).corrected.annualFreezeUsage)
    .toContainEqual({ year: 2027, usedDays: 32, remainingDays: 0 });
});

it.each([['2027-02-01', '2027-03-01', 28], ['2028-02-01', '2028-03-01', 29],
  ['2027-04-01', '2027-05-01', 30], ['2027-03-01', '2027-04-01', 31]])(
  'uses contractual calendar days from %s including leap and DST months', (start, end, days) => {
    const row = grant('root', start, end, 900, days, true);
    row.financialEntries = [{ id: 'p', subscriptionId: row.id, kind: 'COLLECTION', currency: 'RON',
      amount: decimal(900), occurredAt: row.activatedAt, adjustments: [] }];
    const result = reconstruct([row], [], { subscriptionId: row.id, startDate: start,
      endExclusive: start.slice(0, 8) + '05' }, day(end));
    expect(result.corrected.subscriptions[0]).toMatchObject({ effectiveExpiryDate: end.slice(0, 8) + '05',
      grantedUnits: days, remainingUnits: 4 });
  });
