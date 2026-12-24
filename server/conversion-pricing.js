// D-042. Monetary amounts are in bani. Keep fractions reduced across conversions.
function fraction(numerator, denominator = 1n) {
  if (typeof numerator !== 'bigint' || typeof denominator !== 'bigint' || denominator <= 0n) {
    throw new Error('INVALID_FRACTION');
  }
  let a = numerator < 0n ? -numerator : numerator;
  let b = denominator;
  while (b) [a, b] = [b, a % b];
  return { numerator: numerator / a, denominator: denominator / a };
}

function subtract(a, b) {
  return fraction(a.numerator * b.denominator - b.numerator * a.denominator,
    a.denominator * b.denominator);
}

// Division truncates toward zero. Round the magnitude, then restore the sign.
export function roundBani(numerator, denominator) {
  const magnitude = numerator < 0n ? -numerator : numerator;
  const rounded = (2n * magnitude + denominator) / (2n * denominator);
  return numerator < 0n ? -rounded : rounded;
}

function settle(difference, previousRemainder) {
  const { numerator: n, denominator: d } = previousRemainder;
  if (2n * n < -d || 2n * n > d) throw new Error('INVALID_REMAINDER');
  const adjusted = subtract(difference, fraction(-n, d));
  const { numerator, denominator } = adjusted;
  const settlement = roundBani(numerator, denominator);
  return {
    previousRemainder, settlement, remainder: subtract(adjusted, fraction(settlement)),
    financialAction: settlement > 0n ? 'COLLECT' : settlement < 0n ? 'REFUND' : 'NONE',
  };
}

function validateProduct(product) {
  const { planType, referencePrice, units } = product ?? {};
  if (!['PACKAGE', 'OFF_PEAK', 'UNLIMITED'].includes(planType) ||
      typeof referencePrice !== 'bigint' || referencePrice < 0n ||
      !Number.isSafeInteger(units) || units < (planType === 'UNLIMITED' ? 1 : 2)) {
    throw new Error('INVALID_PRODUCT');
  }
}

// D-044. The caller supplies granted active days and the reference month's length.
// A full grant uses equal counts. A package always receives its full session limit.
function targetValue({ planType, referencePrice, units, referenceDays }) {
  if (planType !== 'UNLIMITED') return fraction(referencePrice);
  if (!Number.isSafeInteger(referenceDays) || referenceDays <= 0) throw new Error('INVALID_REFERENCE_DAYS');
  return fraction(referencePrice * BigInt(units), BigInt(referenceDays));
}

// The source carries its exact historical contractValue, including any adapted grant.
// Pass the returned target and remainder only to the next conversion in this chain.
export function priceConversion(source, consumedUnits, destination, carry = fraction(0n)) {
  validateProduct(source);
  validateProduct(destination);
  if (!Number.isSafeInteger(consumedUnits) || consumedUnits < 0 || consumedUnits > source.units) {
    throw new Error('INVALID_CONSUMPTION');
  }
  if (consumedUnits === source.units) throw new Error('SUBSCRIPTION_EXHAUSTED');
  const value = source.contractValue;
  if (!value || value.denominator === undefined || value.numerator < 0n) throw new Error('INVALID_CONTRACT');
  const contract = fraction(value.numerator, value.denominator);
  if (!carry || carry.denominator === undefined) throw new Error('INVALID_REMAINDER');
  const previousRemainder = fraction(carry.numerator, carry.denominator);
  const target = { ...destination, contractValue: targetValue(destination) };

  const unitValue = fraction(contract.numerator, contract.denominator * BigInt(source.units));
  const consumedValue = fraction(unitValue.numerator * BigInt(consumedUnits), unitValue.denominator);
  const unusedValue = subtract(contract, consumedValue);
  const difference = subtract(target.contractValue, unusedValue);

  // D-045. Commercial direction depends only on the two reference snapshots.
  const change = target.referencePrice - source.referencePrice;
  const direction = change > 0n ? 'UPGRADE' : change < 0n ? 'DOWNGRADE' : 'EQUIVALENT';
  return { direction, target, unitValue, consumedValue, unusedValue, difference,
    ...settle(difference, previousRemainder) };
}
