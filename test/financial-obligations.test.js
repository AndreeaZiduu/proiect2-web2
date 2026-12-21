import { Prisma } from '@prisma/client';
import { expect, it } from 'vitest';
import { chainBasis } from '../server/collections.js';

const decimal = value => new Prisma.Decimal(value);
const approvedAt = new Date('2026-12-10T10:00:00Z');

function purchase() {
  const receipt = { id: 'initial', subscriptionId: 'root', kind: 'COLLECTION', currency: 'RON',
    amount: decimal(400), occurredAt: new Date('2026-12-01T10:00:00Z'), adjustments: [] };
  return { id: 'root', rootSubscriptionId: 'root', currency: 'RON', planType: 'PACKAGE',
    initialSessionLimit: 8, referencePrice: decimal(400), purchasePrice: decimal(400),
    contractNumerator: decimal(40000), contractDenominator: decimal(1),
    adjustments: [], financialEntries: [receipt] };
}

function addCorrection(row, id, from, to) {
  const receipt = row.financialEntries[0];
  const state = settlement => ({ units: 8, referencePrice: '400.00', settlement: decimal(settlement).toFixed(2) });
  const amount = decimal(to).minus(from);
  const item = { id, subscriptionId: row.id, operatorId: 'manager', originalEntryId: receipt.id,
    amount, currency: 'RON', reason: 'Historical correction', recordedAt: approvedAt, settlementId: null,
    snapshot: { action: 'RETROACTIVE', originalEntryId: receipt.id, before: state(from), corrected: state(to),
      calculation: { difference: amount.toFixed(2) },
      approval: { role: 'MANAGER', operatorId: 'manager', approvedAt: approvedAt.toISOString() } } };
  row.adjustments.push(item);
  receipt.adjustments.push({ ...item });
  return item;
}

function pay(row, item) {
  const entry = { id: 'payment-' + item.id, subscriptionId: row.id, currency: 'RON', kind: 'REFUND',
    amount: item.amount.abs(), occurredAt: new Date('2026-12-12T10:00:00Z'), adjustments: [] };
  item.settlementId = entry.id;
  row.financialEntries[0].adjustments.find(a => a.id === item.id).settlementId = entry.id;
  const payment = { ...entry, resolvedAdjustment: { ...item } };
  row.financialEntries.push(payment);
  return payment;
}

it('D-055 reconstructs the signed changes independently of query order', () => {
  const row = purchase();
  addCorrection(row, 'b', -300, -500);
  addCorrection(row, 'a', 0, -300);
  expect(chainBasis([row])).toMatchObject({ totalRefundObligations: '500.00',
    netFinancialBalance: '-100.00', refundable: '0.00', financialDeficit: '100.00' });
});

it('D-051 rejects a gap between successive contractual states', () => {
  const row = purchase();
  addCorrection(row, 'a', 0, -300);
  addCorrection(row, 'b', -250, -500);
  expect(chainBasis([row]).refundable).toBeNull();
});

it('D-051 rejects an amount inconsistent with the reconstructed difference', () => {
  const row = purchase();
  const item = addCorrection(row, 'a', 0, -300);
  item.snapshot.corrected.settlement = '-301.00';
  expect(chainBasis([row]).refundable).toBeNull();
});

it.each([
  ['missing payment', row => row.financialEntries.pop()],
  ['underpayment', (_, entry) => { entry.amount = decimal('299.99'); }],
  ['overpayment', (_, entry) => { entry.amount = decimal('300.01'); }],
  ['wrong currency', (_, entry) => { entry.currency = 'EUR'; }],
  ['collection instead of refund', (_, entry) => { entry.kind = 'COLLECTION'; }],
  ['payment from another subscription', (_, entry) => { entry.subscriptionId = 'independent'; }],
])('D-055 leaves the balance unverified for %s', (_, invalidate) => {
  const row = purchase();
  const entry = pay(row, addCorrection(row, 'a', 0, -300));
  invalidate(row, entry);
  expect(chainBasis([row]).refundable).toBeNull();
});

it('D-056 counts a payment loaded through both Prisma relations once', () => {
  const row = purchase();
  const item = addCorrection(row, 'a', 0, -300);
  const entry = pay(row, item);
  item.settlement = { ...entry };
  expect(chainBasis([row])).toMatchObject({ totalRefunded: '300.00', paidRefundObligations: '300.00',
    netCashFlow: '100.00', netFinancialBalance: '100.00', outstandingRefunds: '0.00' });
});

it('D-055 keeps equal obligations distinct even at the same approval instant', () => {
  const row = purchase();
  addCorrection(row, 'a', 0, -150);
  addCorrection(row, 'b', -150, -300);
  expect(chainBasis([row])).toMatchObject({ totalRefundObligations: '300.00',
    netFinancialBalance: '100.00', refundable: '100.00' });
});

it('D-056 paying only the second obligation preserves the contractual balance', () => {
  const row = purchase();
  addCorrection(row, 'a', 0, -300);
  pay(row, addCorrection(row, 'b', -300, -500));
  expect(chainBasis([row])).toMatchObject({ totalRefundObligations: '500.00', paidRefundObligations: '200.00',
    outstandingRefunds: '300.00', netCashFlow: '200.00', netFinancialBalance: '-100.00' });
});
