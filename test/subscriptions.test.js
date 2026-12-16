import { expect, it } from 'vitest';
import { calculateOriginalExpiry, getSubscriptionState, studioDate } from '../server/subscriptions.js';
import { calculateEffectiveExpiry, checkRetroactiveFreeze, validateFreeze } from '../server/subscriptions.js';

// Synthetic policy. Dates are normalized boundaries, not raw form inputs.
const policy = { minDays: 2, maxDays: 10, periodStart: '2026-01-01', periodEndExclusive: '2027-01-01' };
const interval = (startDate, endExclusive) => ({ startDate, endExclusive });
const first = interval('2026-03-01', '2026-03-05');
const second = interval('2026-03-27', '2026-04-02');

it('preserves the original expiry without freezes', () => {
  expect(calculateEffectiveExpiry('2026-02-28', [])).toBe('2026-02-28');
});

it.each([
  ['2026-02-19', '2026-03-01'],
  ['2026-03-22', '2026-04-01'],
  ['2028-02-20', '2028-03-01'],
])('extends %s by ten calendar days', (expiry, expected) => {
  expect(calculateEffectiveExpiry(expiry, [interval('2026-01-02', '2026-01-12')])).toBe(expected);
});

it('counts two intervals across spring DST once on every recalculation', () => {
  const history = Object.freeze([first, second]);
  for (let i = 0; i < 2; i++) {
    expect(calculateEffectiveExpiry('2026-04-30', history)).toBe('2026-05-10');
  }
});

it('counts calendar days across autumn DST', () => {
  expect(calculateEffectiveExpiry('2026-11-30', [interval('2026-10-24', '2026-10-27')]))
    .toBe('2026-12-03');
});

it.each([
  ['2026-03-05', '2026-03-02', 'INVALID_INTERVAL'],
  ['2026-03-02', '2026-03-02', 'INVALID_INTERVAL'],
  ['2026-02-29', '2026-03-05', 'INVALID_DATE'],
  ['2026-03-03', '2026-03-08', 'OVERLAP'],
  ['2026-02-28', '2026-03-02', 'OVERLAP'],
  ['2026-03-02', '2026-03-04', 'OVERLAP'],
  ['2026-02-28', '2026-03-06', 'OVERLAP'],
  ['2026-03-01', '2026-03-05', 'OVERLAP'],
  ['2026-04-01', '2026-04-02', 'MIN_DAYS'],
  ['2026-04-01', '2026-04-08', 'MAX_DAYS'],
])('rejects %s to %s with %s', (start, end, error) => {
  expect(() => validateFreeze(interval(start, end), [first], policy)).toThrow(error);
});

it('rejects missing policy instead of supplying studio defaults', () => {
  expect(() => validateFreeze(first, [], {})).toThrow('INVALID_POLICY');
});

it('accepts the exact minimum and counts only the supplied period', () => {
  expect(validateFreeze(interval('2026-02-01', '2026-02-03'),
    [interval('2025-01-01', '2025-02-01')], policy)).toBe(2);
});

it('accepts the exact maximum including previous days', () => {
  expect(validateFreeze(second, [first], policy)).toBe(10);
});

it('applies the minimum once and counts only the days of the starting year', () => {
  expect(validateFreeze(interval('2026-12-30', '2027-01-02'), [first], policy)).toBe(6);
});

it('allocates historical days to the appropriate years', () => {
  expect(validateFreeze(first, [interval('2025-12-31', '2026-01-02')], policy)).toBe(5);
});

it.each([null, 'MEMBER', 'INSTRUCTOR', 'RECEPTIONIST'])('rejects retroactivity under %s', role => {
  expect(() => checkRetroactiveFreeze(role, 'test')).toThrow('MANAGER_REQUIRED');
});

it('requires a nonblank reason even for a manager', () => {
  expect(() => checkRetroactiveFreeze('MANAGER', '  ')).toThrow('REASON_REQUIRED');
});

it('accepts a manager and reason in the pure rule only', () => {
  expect(checkRetroactiveFreeze('MANAGER', 'test')).toBe(true);
});

it('rejects invalid limits instead of bypassing validation', () => {
  expect(() => validateFreeze(first, [], { ...policy, minDays: NaN })).toThrow('INVALID_POLICY');
});

it('does not count overlapping history twice', () => {
  expect(() => calculateEffectiveExpiry('2026-03-30', [first, first])).toThrow('OVERLAP');
});

it.each([
  ['2027-01-10', 1, 'MONTH', '2027-02-10'],
  ['2027-01-10', 6, 'WEEK', '2027-02-21'],
  ['2027-01-10', 2, 'MONTH', '2027-03-10'],
  ['2027-01-31', 1, 'MONTH', '2027-02-28'],
  ['2028-01-31', 1, 'MONTH', '2028-02-29'],
  ['2027-01-31', 2, 'MONTH', '2027-03-31'],
  ['2026-12-31', 1, 'DAY', '2027-01-01'],
  ['2026-12-31', 2, 'MONTH', '2027-02-28'],
])('expires %s + %i %s at the exclusive boundary', (start, value, unit, expected) => {
  expect(calculateOriginalExpiry(start, value, unit)).toBe(expected);
});

it.each([[null, null], [0, 'DAY'], [-1, 'WEEK'], [1.5, 'MONTH'], [1, 'YEAR'], [99999999, 'MONTH']])(
  'rejects invalid validity %s %s', (value, unit) => {
    expect(() => calculateOriginalExpiry('2027-01-01', value, unit)).toThrow('INVALID_VALIDITY');
  });

it('uses the Bucharest civil date in summer and winter', () => {
  expect(studioDate(new Date('2027-01-01T22:00:00Z'))).toBe('2027-01-02');
  expect(studioDate(new Date('2027-07-01T21:00:00Z'))).toBe('2027-07-02');
});

it.each([
  ['2027-01-09', 'NOT_STARTED'], ['2027-01-10', 'ACTIVE'], ['2027-01-20', 'FROZEN'],
  ['2027-01-22', 'ACTIVE'], ['2027-02-11', 'ACTIVE'], ['2027-02-12', 'EXPIRED'],
])('reports calendar state at %s', (date, expected) => {
  expect(getSubscriptionState({
    startDate: '2027-01-10', originalExpiryDate: '2027-02-10',
    freezes: [interval('2027-01-20', '2027-01-22')],
  }, date)).toBe(expected);
});

it('allocates a complete freeze across year boundaries without applying the minimum twice', async () => {
  const { annualUsage } = await import('../server/subscriptions.js');
  expect(annualUsage([interval('2027-12-30', '2028-01-03')], 30)).toEqual([
    { year: 2027, usedDays: 2, remainingDays: 28 }, { year: 2028, usedDays: 2, remainingDays: 28 },
  ]);
});

it('adds the interview example across plans, including coincident dates', async () => {
  const { annualUsage } = await import('../server/subscriptions.js');
  const week = interval('2028-02-25', '2028-03-03');
  expect(annualUsage([week, week, interval('2028-02-18', '2028-03-03')], 30))
    .toEqual([{ year: 2028, usedDays: 28, remainingDays: 2 }]);
});
