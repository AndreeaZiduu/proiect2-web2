import { Prisma } from '@prisma/client';
import { expect, it } from 'vitest';
import { chainBasis } from '../server/collections.js';

const decimal = value => new Prisma.Decimal(value);
const approvedAt = new Date('2026-12-02T10:00:00Z');

function movement(id, kind, amount, occurredAt) {
  return { id, kind, amount: decimal(amount), occurredAt, currency: 'RON', subscriptionId: 'root', adjustments: [] };
}

function purchase() {
  return { id: 'root', rootSubscriptionId: 'root', currency: 'RON', planType: 'PACKAGE',
    initialSessionLimit: 8, referencePrice: decimal(400), purchasePrice: decimal(400),
    contractNumerator: decimal(40000), contractDenominator: decimal(1), adjustments: [],
    financialEntries: [movement('initial', 'COLLECTION', 400, new Date('2026-12-01T10:00:00Z'))] };
}

const occurredAt = new Date('2026-12-03T10:00:00Z');
const recordedAt = new Date('2026-12-04T10:00:00Z');

function corrected(occurred = occurredAt, recorded = recordedAt) {
  const root = purchase();
  const state = settlement => ({ settlement, units: 8, referencePrice: '400.00' });
  const item = { id: 'a', subscriptionId: root.id, currency: 'RON', originalEntryId: 'initial',
    amount: decimal(50), operatorId: 'manager', reason: 'Documented correction', recordedAt: approvedAt,
    settlementId: 'receipt', snapshot: { action: 'RETROACTIVE', originalEntryId: 'initial',
      before: state('0.00'), corrected: state('50.00'), calculation: { difference: '50.00' },
      approval: { role: 'MANAGER', operatorId: 'manager', approvedAt: approvedAt.toISOString() } } };
  root.adjustments.push(item);
  root.financialEntries[0].adjustments.push(item);
  root.financialEntries.push({ ...movement('receipt', 'COLLECTION', 50, occurred), recordedAt: recorded,
    resolvedAdjustment: item });
  return root;
}

function conversion(root) {
  const confirmedAt = new Date('2026-12-05T10:00:00Z');
  const target = { ...purchase(), id: 'target', referencePrice: decimal(300),
    contractNumerator: decimal(30000), financialEntries: [] };
  const refund = { id: 'debt', conversionId: 'change', amount: decimal(100), currency: 'RON',
    confirmedAt, dueDate: new Date('2026-12-14'), settlementId: 'return' };
  const entry = { ...movement('return', 'REFUND', 100, new Date('2026-12-20T10:00:00Z')),
    subscriptionId: target.id, conversionId: 'change' };
  target.financialEntries.push(entry);
  root.outgoing = { id: 'change', sourceId: root.id, targetId: target.id, confirmedAt, currency: 'RON',
    grantedUnits: 8, consumedUnits: 0, sourceReferencePrice: decimal(400), targetReferencePrice: decimal(300),
    differenceNumerator: decimal(-10000), differenceDenominator: decimal(1), settlement: decimal(-100),
    remainderNumerator: decimal(0), remainderDenominator: decimal(1), refund, movement: { ...entry } };
  return [root, target];
}

it('D-056 counts economic cash at occurrence while D-057 waits for registration', () => {
  const rows = [corrected()];
  const at = time => chainBasis(rows, { asOf: new Date(time) });
  expect(at(+occurredAt - 1)).toMatchObject({ netCashFlow: '400.00', unpaidPositiveAdjustment: true });
  for (const time of [occurredAt, +recordedAt - 1]) {
    expect(at(time)).toMatchObject({ netCashFlow: '450.00', netFinancialBalance: '450.00',
      unpaidPositiveAdjustment: true });
  }
  expect(at(recordedAt)).toMatchObject({ netCashFlow: '450.00', unpaidPositiveAdjustment: false });
});

it('C-014 requires valid receipt timestamps when reconstructing a past confirmation', () => {
  const asOf = new Date('2026-12-05T10:00:00Z');
  const before = new Date(+asOf - 1);
  const check = root => chainBasis(conversion(root), { asOf }).refundable;
  expect(check(corrected(before, asOf))).toBe('350.00');
  expect(check(corrected(before, new Date(+asOf + 1)))).toBeNull();
  expect(check(corrected(new Date(NaN), before))).toBeNull();
  for (const invalid of [null, new Date(NaN)]) {
    const root = corrected(before, invalid);
    expect(chainBasis([root], { asOf }).unpaidPositiveAdjustment).toBe(true);
    expect.soft(check(root)).toBeNull();
  }
});
