import { expect, it } from 'vitest';
import { priceConversion } from '../server/conversion-pricing.js';

// All monetary fixtures are in bani, including fractions of a ban.
const exact = (numerator, denominator = 1n) => ({ numerator, denominator });
const pack = (referencePrice, units) => ({ planType: 'PACKAGE', referencePrice, units });
const unlimited = (referencePrice, units, referenceDays) =>
  ({ planType: 'UNLIMITED', referencePrice, units, referenceDays });
const purchased = product => ({ ...product, contractValue: exact(product.referencePrice) });
const eight = purchased(pack(50000n, 8));
const twelve = purchased(pack(74000n, 12));
const four = pack(27000n, 4);

it('values only net sessions and grants the entire new package at full price', () => {
  expect(priceConversion(eight, 3, twelve)).toMatchObject({
    unitValue: exact(6250n), consumedValue: exact(18750n), unusedValue: exact(31250n),
    target: { units: 12, contractValue: exact(74000n) },
    difference: exact(42750n), settlement: 42750n, direction: 'UPGRADE', financialAction: 'COLLECT',
  });
});

it('keeps a repeating unit price exact until settlement', () => {
  expect(priceConversion(twelve, 3, four)).toMatchObject({
    unitValue: exact(18500n, 3n), consumedValue: exact(18500n), unusedValue: exact(55500n),
    difference: exact(-28500n), settlement: -28500n, direction: 'DOWNGRADE', financialAction: 'REFUND',
  });
});

it('collects a positive difference for a downgrade after six uses', () => {
  expect(priceConversion(eight, 6, four)).toMatchObject({ direction: 'DOWNGRADE', settlement: 14500n });
});

it('uses the entire unspent value and treats off-peak as a limited package', () => {
  const offPeak = { ...pack(40000n, 8), planType: 'OFF_PEAK' };
  const first = priceConversion(eight, 0, offPeak);
  expect(first).toMatchObject({ settlement: -10000n, target: { units: 8, contractValue: exact(40000n) } });
  expect(priceConversion(first.target, 2, four).unusedValue).toEqual(exact(30000n));
});

it('does not request money for an exact zero, even on a downgrade', () => {
  expect(priceConversion(eight, 4, pack(25000n, 4))).toMatchObject({
    direction: 'DOWNGRADE', financialAction: 'NONE', settlement: 0n,
  });
});

it('classifies by standard reference prices independently of the adjusted value and settlement', () => {
  const quote = priceConversion(eight, 2, unlimited(90000n, 10, 30));
  expect(quote).toMatchObject({
    target: { referencePrice: 90000n, contractValue: exact(30000n) },
    direction: 'UPGRADE', settlement: -7500n, financialAction: 'REFUND',
  });
  expect(priceConversion(quote.target, 5, eight)).toMatchObject({
    direction: 'DOWNGRADE', unusedValue: exact(15000n), settlement: 35000n,
  });
});

it.each([[10, 10000n], [30, 30000n], [45, 45000n]])('prices %i active days against 30', (days, expected) => {
  expect(priceConversion(eight, 0, unlimited(30000n, days, 30)).target.contractValue).toEqual(exact(expected));
});

it('reconverts using the adjusted contract and granted days', () => {
  const { target } = priceConversion(eight, 0, unlimited(30000n, 10, 30));
  expect(priceConversion(target, 5, four).unusedValue).toEqual(exact(5000n));
});

it.each([[28, 32143n], [29, 31034n], [30, 30000n], [31, 29032n]])(
  'uses the supplied %i-day reference without rounding the contract', (days, rounded) => {
    const quote = priceConversion(eight, 0, unlimited(90000n, 10, days));
    const { numerator, denominator } = quote.target.contractValue;
    expect(numerator * BigInt(days)).toBe(900000n * denominator);
    expect(quote.settlement).toBe(rounded - 50000n);
    const reverse = priceConversion(quote.target, 0, eight, quote.remainder);
    expect(reverse.settlement + quote.settlement).toBe(0n);
    expect(reverse.remainder).toEqual(exact(0n));
  });

it.each([[30, 16000n], [21, 7000n]])('prices the same nine days consumed with %i new days', (days, amount) => {
  expect(priceConversion(purchased(unlimited(20000n, 30, 30)), 9, unlimited(30000n, days, 30)))
    .toMatchObject({ unusedValue: exact(14000n), settlement: amount });
});

it.each([[4, 0n], [5, 1n], [6, 1n], [-4, 0n], [-5, -1n], [-6, -1n], [105, 11n], [-105, -11n]])(
  'rounds %i tenths of a ban symmetrically at settlement', (tenths, amount) => {
    const source = purchased(pack(100n, 10));
    const quote = priceConversion(source, 0, unlimited(1000n + BigInt(tenths), 1, 10));
    expect(quote.settlement).toBe(amount);
    expect(quote.financialAction).toBe(amount === 0n ? 'NONE' : amount > 0n ? 'COLLECT' : 'REFUND');
  });

it('bounds cumulative error across repeated conversions and isolates independent chains', () => {
  let source = purchased(pack(2n, 5));
  let remainder = exact(0n);
  let paid = 0n;
  for (let i = 1n; i <= 100n; i++) {
    // Alternate distinct offers at the same reference price. Each consumes 2/5 ban.
    const target = { ...pack(2n, 5), planType: i % 2n ? 'OFF_PEAK' : 'PACKAGE' };
    const quote = priceConversion(source, 1, target, remainder);
    expect(quote).toMatchObject({ direction: 'EQUIVALENT', previousRemainder: remainder, difference: exact(2n, 5n) });
    paid += quote.settlement;
    remainder = quote.remainder;
    source = quote.target;
    expect(5n * remainder.numerator).toBe((2n * i - 5n * paid) * remainder.denominator);
    expect(2n * (remainder.numerator < 0n ? -remainder.numerator : remainder.numerator))
      .toBeLessThanOrEqual(remainder.denominator);
    if (i === 3n) expect(paid).toBe(1n);
  }
  expect(paid).toBe(40n);
  expect(priceConversion(source, 1, { ...source, planType: 'OFF_PEAK' }).settlement).toBe(0n);
});

it('does not lose precision beyond safe integer money', () => {
  expect(priceConversion(eight, 0, pack(9007199254740993n, 12)).settlement).toBe(9007199254690993n);
});

it.each([
  [{ ...eight, contractValue: null }, 0, four], [{ ...eight, referencePrice: null }, 0, four],
  [{ ...eight, contractValue: exact(1n, 0n) }, 0, four], [eight, 8, four], [eight, -1, four],
  [eight, 9, four], [eight, 1.5, four], [eight, 1, pack(-1n, 4)], [eight, 1, pack(270.5, 4)],
  [eight, 1, unlimited(90000n, 0, 30)], [eight, 1, unlimited(90000n, 10, 0)],
  [eight, 1, pack(7500n, 1)], [eight, 1, { ...four, planType: 'UNKNOWN' }],
  [eight, 1, four, exact(2n, 3n)],
])('rejects invalid pricing terms %#', (source, used, target, carry) => {
  expect(() => priceConversion(source, used, target, carry)).toThrow(/INVALID|EXHAUSTED/);
});
