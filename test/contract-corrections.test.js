import { it, expect } from 'vitest';
import { aggregateSettlements } from '../server/contract-reconstruction.js';
import { versions } from '../server/contract-corrections.js';

it.each([
  [['30.00', '20.00'], '50.00', false],
  [['-30.00', '-20.00'], '-50.00', false],
  [['120.00', '-120.00'], '0.00', true],
  [['-120.00', '80.00'], '-40.00', true],
  [['120.00', '0.00', '-80.00'], '40.00', true],
  [['0.00', '0.00'], '0.00', false],
  [['9007199254740993.00', '-9007199254740992.99'], '0.01', true],
])('recognizes the individual settlements %j only once', (amounts, economicDifference, mixedSigns) => {
  const rows = amounts.map((difference, i) => ({ conversionId: String(i), difference }));
  expect(aggregateSettlements(rows)).toEqual({ economicDifference, mixedSigns, economicDecisionRequired: false });
  expect(() => aggregateSettlements([...rows, rows[0]])).toThrow('INSUFFICIENT_HISTORY');
});

it('orders correction links independently of ids and rejects forks, cycles and missing versions', () => {
  const version = (id, previousAdjustmentId) => ({ id, snapshot: { version: 1, kind: 'OMITTED_FREEZE' },
    contractCorrection: { rootSubscriptionId: 'root', adjustmentId: id, previousAdjustmentId } });
  const a = version('z', null), b = version('a', 'z');
  const read = adjustments => versions({ id: 'root', adjustments });
  expect(read([b, a])).toEqual([a, b]);
  for (const list of [[b], [a, b, version('b', 'z')], [version('a', 'b'), version('b', 'a')]]) {
    expect(() => read(list)).toThrow('INSUFFICIENT_BASIS');
  }
});
