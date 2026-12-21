import { expect, it } from 'vitest';
import { selectEligibleSubscription, inWindow, refundable } from '../server/subscription-selection.js';

const pack = { id: 'b', serviceId: 'group', state: 'ACTIVE', planType: 'PACKAGE',
  effectiveExpiry: '2027-02-01', startDate: new Date('2027-01-01'), remaining: 1 };
const unlimited = { ...pack, id: 'u', planType: 'UNLIMITED', remaining: null };
const select = (rows, policy = 'PACKAGE_FIRST', choice) =>
  selectEligibleSubscription(rows, 'group', policy, choice);

it.each(['PACKAGE_FIRST', 'UNLIMITED_FIRST'])('supports automatic and manual %s', policy => {
  const rows = [pack, unlimited];
  expect(select(rows, policy).id).toBe(policy === 'PACKAGE_FIRST' ? 'b' : 'u');
  for (const row of rows) expect(select(rows, policy, row.id)).toEqual(row);
  expect(() => select(rows, policy, 'foreign')).toThrow('INELIGIBLE');
});

it.each([{ state: 'FROZEN' }, { state: 'NOT_STARTED' }, { state: 'EXPIRED' }, { remaining: 0 },
  { serviceId: 'individual' }, { planType: null }, { planType: 'OFF_PEAK' }])('excludes %j even if selected', change => {
  const invalid = { ...pack, ...change };
  expect(select([invalid, unlimited])).toEqual(unlimited);
  expect(() => select([invalid, unlimited], 'PACKAGE_FIRST', pack.id)).toThrow('INELIGIBLE');
  expect(() => select([invalid])).toThrow('INELIGIBLE');
});

it.each([pack, unlimited])('orders $planType by effective expiry, activation then ID', row => {
  const first = { ...row, id: 'z', effectiveExpiry: '2027-01-30' };
  const older = { ...row, id: 'y', startDate: new Date('2026-12-30') };
  const tie = { ...row, id: 'a' };
  expect(select([row, older, first, tie])).toEqual(first);
  expect(select([row, tie, older])).toEqual(older);
  expect(select([row, tie])).toEqual(tie);
});

it('requires a whole class inside a configured half-open interval', () => {
  const window = { start: 960, endExclusive: 1020 };
  expect(inWindow(960, 60, window)).toBe(true);
  for (const start of [959, 971, 1020, 1075]) expect(inWindow(start, 50, window)).toBe(false);
  expect(inWindow(960, 50)).toBe(false);
});

it.each([-1000, 0, 1000])('uses elapsed hours across DST at offset %i ms', offset => {
  const start = new Date('2027-03-28T12:00:00+03:00');
  const cancellation = new Date(Date.parse('2027-03-27T11:00:00+02:00') + offset);
  expect(refundable(start, cancellation)).toBe(offset <= 0);
});

it('filters by purchased Bucharest windows before automatic and manual selection', () => {
  const off = { ...pack, id: 'off', planType: 'OFF_PEAK', effectiveExpiry: '2027-01-31',
    durationMinutes: 50, offPeakWindows: [{ weekday: 1, startMinute: 600, endMinute: 660 }] };
  const pick = (time, policy = 'PACKAGE_FIRST', choice = null, row = off, duration = row.durationMinutes) =>
    selectEligibleSubscription([pack, unlimited, row], 'group', policy, choice, new Date(time), duration);
  const inside = '2027-01-04T08:10:00Z';
  expect(pick(inside)).toBe(off);
  expect(pick('2027-01-04T08:00:00Z', 'PACKAGE_FIRST', 'off', off, 60)).toBe(off);
  expect(pick('2027-01-04T08:00:00Z', 'PACKAGE_FIRST', null, off, 61)).toBe(pack);
  expect(() => pick('2027-01-04T08:00:00Z', 'PACKAGE_FIRST', 'off', off, 61)).toThrow('INELIGIBLE');
  expect(() => pick('2027-01-04T08:00:00Z', 'PACKAGE_FIRST', 'off', off, 0)).toThrow('INELIGIBLE');
  expect(pick(inside,'UNLIMITED_FIRST')).toBe(unlimited);
  expect(pick(inside,'UNLIMITED_FIRST','off')).toBe(off);
  expect(pick(inside,'PACKAGE_FIRST',null,{ ...off, effectiveExpiry:'2027-04-01' })).toBe(pack);
  for (const time of ['2027-01-04T08:10:01Z','2027-01-05T08:00:00Z','2027-01-04T07:59:59Z']) {
    expect(pick(time)).toBe(pack);
    expect(() => pick(time,'PACKAGE_FIRST','off')).toThrow('INELIGIBLE');
  }
  expect(pick(inside,'PACKAGE_FIRST',null,{ ...off, durationMinutes:null })).toBe(pack);
});

it('rejects corrupt window snapshots even for manual off-peak selection', () => {
  const row = { ...pack, planType: 'OFF_PEAK', durationMinutes: 50,
    offPeakWindows: [{ weekday: 1, startMinute: -1, endMinute: 1441 }] };
  expect(() => selectEligibleSubscription([row], 'group', 'PACKAGE_FIRST', row.id,
    new Date('2027-01-04T08:00:00Z'))).toThrow('INELIGIBLE');
});
