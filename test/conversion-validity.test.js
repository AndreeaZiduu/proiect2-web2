import { expect, it } from 'vitest';
import { conversionValidity } from '../server/conversion-validity.js';
import { priceConversion } from '../server/conversion-pricing.js';

const at = date => new Date(date + 'T09:00:00Z');
const freeze = (id, startDate, endExclusive) => ({ id, startDate, endExclusive });
const plan = (validityValue, validityUnit, planType = 'PACKAGE') =>
  ({ planType, validityValue, validityUnit, freezeEligible: true });
const monthly = plan(1, 'MONTH', 'UNLIMITED');
const weekPack = plan(7, 'WEEK');
const purchase = (startDate, originalExpiryDate, freezes = []) => ({
  id: 'a', rootSubscriptionId: 'a', planType: 'PACKAGE', startDate, originalExpiryDate, freezes,
});
const initial = purchase('2027-01-01', '2027-03-01');
const next = (id, result) => ({ id, ...result.target });
const convert = (source, target, instant, accessToday = []) =>
  conversionValidity(source, target, instant, accessToday);

it.each([
  ['2027-02-01', '2027-03-01', 28], ['2028-02-01', '2028-03-01', 29],
  ['2027-04-01', '2027-05-01', 30], ['2027-07-01', '2027-08-01', 31],
  ['2027-01-31', '2027-02-28', 28], ['2028-01-31', '2028-02-29', 29],
])('grants a full calendar month from %s', (date, expiry, days) => {
  const result = convert(purchase(date, '2029-01-01'), monthly, at(date));
  expect(result).toMatchObject({ resetApplied: true, effectiveExpiry: expiry,
    target: { startDate: date, originalExpiryDate: expiry, referenceDays: days, grantedActiveDays: days } });
});

it.each([
  ['2027-03-27', '2027-03-28T20:59:59Z', 1], ['2027-03-27', '2027-03-28T21:00:00Z', 2],
  ['2027-10-30', '2027-10-31T21:59:59Z', 1], ['2027-10-30', '2027-10-31T22:00:00Z', 2],
])('counts civil days across the Bucharest clock change at %s / %s', (start, instant, days) => {
  const source = { ...purchase(start, '2027-12-01'), planType: 'UNLIMITED' };
  expect(convert(source, weekPack, new Date(instant)).consumedActiveDays).toBe(days);
});

it('allows the last instant before exclusive expiry and rejects both outside boundaries', () => {
  expect(convert(initial, monthly, new Date('2027-02-28T21:59:59.999Z')).remainingActiveDays).toBe(1);
  expect(() => convert(initial, monthly, new Date('2027-02-28T22:00:00Z'))).toThrow('EXPIRED');
  expect(() => convert(initial, monthly, at('2026-12-31'))).toThrow('NOT_STARTED');
});

it('resets once across products and repeated same-day changes, independently for a new root', () => {
  const first = convert(initial, weekPack, at('2027-01-02'));
  expect(first.effectiveExpiry).toBe('2027-02-20');
  const second = convert(next('b', first), monthly, at('2027-01-02'));
  expect(second).toMatchObject({ resetApplied: false, effectiveExpiry: '2027-02-20',
    target: { rootSubscriptionId: 'a', grantedActiveDays: 49, referenceDays: 31 } });
  const third = convert(next('c', second), plan(2, 'MONTH'), at('2027-01-02'));
  expect(third).toMatchObject({ resetApplied: false, consumedActiveDays: 0, effectiveExpiry: '2027-02-20' });
  expect(convert({ ...initial, id: 'd', rootSubscriptionId: 'd' }, plan(2, 'MONTH'), at('2027-01-02'))
    .effectiveExpiry).toBe('2027-03-02');
});

it.each([[10, '2027-04-11', 10000n], [45, '2027-05-16', 45000n]])(
  'passes %i remaining days to the unchanged pricing engine', (days, expiry, value) => {
    const source = { ...purchase('2027-03-20', expiry), id: 'b' };
    const { target } = convert(source, monthly, at('2027-04-01'));
    expect(target.grantedActiveDays).toBe(days);
    const quote = priceConversion({ planType: 'PACKAGE', units: 8, referencePrice: 50000n,
      contractValue: { numerator: 50000n, denominator: 1n } }, 3,
    { ...target, units: target.grantedActiveDays, referencePrice: 30000n });
    expect(quote.target.contractValue).toEqual({ numerator: value, denominator: 1n });
  });

const pause = freeze('pause', '2027-04-05', '2027-04-15');
const april = { ...purchase('2027-04-01', '2027-05-01', [pause]), planType: 'UNLIMITED' };
it('rejects the entire active freeze and permits reactivation at local midnight', () => {
  for (const instant of ['2027-04-04T21:00:00Z', '2027-04-14T20:59:59Z']) {
    expect(() => convert(april, monthly, new Date(instant))).toThrow('FROZEN');
  }
  expect(convert(april, monthly, new Date('2027-04-14T21:00:00Z')))
    .toMatchObject({ consumedActiveDays: 4, remainingActiveDays: 26, effectiveExpiry: '2027-05-15' });
});

it.each([[true, 16000n, '2027-05-20'], [false, 7000n, '2027-05-11']])(
  'prices the 30-day oral example with reset available = %s', (first, amount, expiry) => {
    const thirty = plan(30, 'DAY', 'UNLIMITED');
    const prior = convert(purchase('2027-03-20', '2027-04-10'), thirty, at('2027-04-01'));
    const source = first ? april : { ...next('b', prior), freezes: [pause] };
    const result = convert(source, thirty, at('2027-04-20'));
    expect(result).toMatchObject({ consumedActiveDays: 9, remainingActiveDays: 21,
      sourceEffectiveExpiry: '2027-05-11', effectiveExpiry: expiry, resetApplied: first,
      target: { freezes: [], referenceDays: 30 } });
    const quote = priceConversion({ planType: 'UNLIMITED', units: result.consumedActiveDays + result.remainingActiveDays,
      referencePrice: 20000n, contractValue: { numerator: 20000n, denominator: 1n } },
    result.consumedActiveDays, { ...result.target, units: result.target.grantedActiveDays, referencePrice: 30000n });
    expect(quote).toMatchObject({ settlement: amount, unusedValue: { numerator: 14000n, denominator: 1n } });
  });

it('keeps already earned extensions once, excluding future freezes from the granted days', () => {
  const future = freeze('future', '2027-05-08', '2027-05-14');
  const source = { ...april, id: 'b', freezes: Object.freeze([future, pause]) };
  const result = convert(source, monthly, at('2027-04-20'));
  expect(result).toMatchObject({ sourceEffectiveExpiry: '2027-05-17', effectiveExpiry: '2027-05-17',
    target: { originalExpiryDate: '2027-05-11', freezes: [future], grantedActiveDays: 21 } });
  expect(convert(next('c', result), weekPack, at('2027-04-21')).effectiveExpiry).toBe('2027-05-17');
});

it('replays future freezes chronologically and never lets one justify its own start', () => {
  const a = freeze('a', '2027-04-29', '2027-05-03');
  const b = freeze('b', '2027-05-03', '2027-05-07');
  const c = freeze('c', '2027-05-09', '2027-05-13');
  const d = freeze('d', '2027-05-13', '2027-05-17');
  const source = purchase('2027-03-01', '2027-06-01', [d, c, b, a]);
  expect(convert(source, monthly, at('2027-04-01'))).toMatchObject({
    effectiveExpiry: '2027-05-09', target: { freezes: [a, b], grantedActiveDays: 30 },
    cancelledFreezes: [c, d], releasedDays: [{ year: 2027, days: 8 }],
  });
});

it('removes all cancelled extensions even on a later conversion and splits released days by year', () => {
  const f = freeze('f', '2027-12-29', '2028-01-04');
  const source = { ...purchase('2027-12-01', '2028-01-10', [f]), id: 'b' };
  expect(convert(source, { ...monthly, freezeEligible: false }, at('2027-12-10'))).toMatchObject({
    sourceEffectiveExpiry: '2028-01-16', effectiveExpiry: '2028-01-10', cancelledFreezes: [f],
    releasedDays: [{ year: 2027, days: 3 }, { year: 2028, days: 3 }],
  });
});

it('rechecks a stale future schedule and removes four of ten extension days', () => {
  const keep = freeze('keep', '2027-06-18', '2027-06-24');
  const cancel = freeze('cancel', '2027-06-26', '2027-06-30');
  const source = { ...purchase('2027-05-20', '2027-06-20', [cancel, keep]), id: 'b' };
  expect(convert(source, monthly, at('2027-06-01'))).toMatchObject({
    sourceEffectiveExpiry: '2027-06-30', effectiveExpiry: '2027-06-26', cancelledFreezes: [cancel],
    target: { freezes: [keep], grantedActiveDays: 19 }, releasedDays: [{ year: 2027, days: 4 }],
  });
});

it('counts verified access once for this grant, preserving the precise activation boundary', () => {
  const grant = convert(initial, monthly, at('2027-01-02'));
  const source = next('b', grant);
  const now = new Date('2027-01-02T14:00:00Z');
  expect(convert(source, weekPack, now, [at('2027-01-02'), now])).toMatchObject({
    consumedActiveDays: 1, remainingActiveDays: 30,
  });
  expect(() => convert(source, weekPack, new Date('2027-01-02T08:00:00Z'))).toThrow('NOT_STARTED');
  expect(() => convert(source, weekPack, now, [new Date('2027-01-02T08:59:59Z')])).toThrow('ACCESS');
  expect(() => convert(source, weekPack, now, [at('2027-01-03')])).toThrow('ACCESS');
  expect(() => conversionValidity(source, weekPack, now)).toThrow('ACCESS');
});

it('blocks exhausted Unlimited after access on the last day', () => {
  expect(() => convert(april, weekPack, at('2027-05-10'), [at('2027-05-10')])).toThrow('EXHAUSTED');
});

it('does not silently reset an unknown chain or accept overlapping freezes', () => {
  expect(() => convert({ ...initial, rootSubscriptionId: null }, monthly, at('2027-01-01'))).toThrow('CHAIN');
  expect(() => convert({ ...april, freezes: [pause, pause] }, monthly, at('2027-04-20'))).toThrow('OVERLAP');
});

it('rejects a historical pause predating the grant instead of manufacturing active days', () => {
  const prior = freeze('old', '2026-12-10', '2026-12-14');
  expect(() => convert({ ...initial, id: 'b', freezes: [prior] }, monthly, at('2027-01-20')))
    .toThrow('INVALID_FREEZE_HISTORY');
});

it('refuses reuse of a replaced root, including on the day of replacement', () => {
  expect(() => convert({ ...initial, replacedAt: at('2027-01-02') }, monthly, at('2027-01-02')))
    .toThrow('SUBSCRIPTION_REPLACED');
});

it('keeps the active-day count after a transferred interval finishes on a later grant', () => {
  const f = freeze('future', '2027-02-05', '2027-02-09');
  const first = convert({ ...initial, freezes: [f] }, monthly, at('2027-02-01'));
  expect(first.target.grantedActiveDays).toBe(28);
  const second = convert(next('b', first), weekPack, at('2027-02-09'));
  expect(second).toMatchObject({ resetApplied: false, consumedActiveDays: 4, remainingActiveDays: 24,
    effectiveExpiry: '2027-03-05', target: { originalExpiryDate: '2027-03-05', freezes: [] } });
});
