import { Prisma } from '@prisma/client';
import { expect, it } from 'vitest';
import { chainBasis } from '../server/collections.js';

const decimal = value => new Prisma.Decimal(value);
const approvedAt = new Date('2026-12-10T10:00:00Z');

function movement(id, kind, amount, occurredAt) {
  return { id, kind, amount: decimal(amount), occurredAt, currency: 'RON', subscriptionId: 'root', adjustments: [] };
}

function purchase() {
  return { id: 'root', rootSubscriptionId: 'root', currency: 'RON', planType: 'PACKAGE',
    initialSessionLimit: 8, referencePrice: decimal(400), purchasePrice: decimal(400),
    contractNumerator: decimal(40000), contractDenominator: decimal(1), adjustments: [],
    financialEntries: [movement('initial', 'COLLECTION', 400, new Date('2026-12-01T10:00:00Z'))] };
}

function adjustment(row, id, original, amount, snapshot) {
  const item = { id, originalEntryId: original.id, subscriptionId: row.id, currency: row.currency,
    amount: decimal(amount), operatorId: 'manager', reason: 'Documented adjustment', recordedAt: approvedAt,
    snapshot, settlementId: null };
  original.adjustments.push(item);
  row.adjustments.push(item);
  return item;
}

function report(row, id = 'incident') {
  const receipt = movement(id, 'COLLECTION', 50, approvedAt);
  row.financialEntries.push(receipt);
  return adjustment(row, 'report-' + id, receipt, -50, { action: 'REPORT', originalOperationKey: 'key-' + id });
}

function correct(row, id, from, to) {
  const original = row.financialEntries[0];
  const state = value => ({ units: 8, referencePrice: '400.00', settlement: decimal(value).toFixed(2) });
  const amount = decimal(to).minus(from);
  return adjustment(row, id, original, amount, { action: 'RETROACTIVE', originalEntryId: original.id,
    before: state(from), corrected: state(to), calculation: { difference: amount.toFixed(2) },
    approval: { role: 'MANAGER', operatorId: 'manager', approvedAt: approvedAt.toISOString() } });
}

function settle(row, item) {
  const entry = movement('payment-' + item.id, item.amount.isNegative() ? 'REFUND' : 'COLLECTION',
    item.amount.abs(), new Date('2026-12-12T10:00:00Z'));
  item.settlementId = entry.id;
  entry.resolvedAdjustment = { ...item };
  row.financialEntries.push(entry);
  return entry;
}

it('D-046 a report does not increase a pending contractual obligation', () => {
  const row = purchase();
  report(row);
  correct(row, 'a', 0, -300);
  expect(chainBasis([row])).toMatchObject({ totalRefundObligations: '300.00', outstandingRefunds: '300.00',
    netFinancialBalance: '100.00', refundable: '100.00' });
});

it('D-056 cash refunds include the incident but obligation payments exclude it', () => {
  const row = purchase();
  settle(row, report(row));
  settle(row, correct(row, 'a', 0, -300));
  expect(chainBasis([row])).toMatchObject({ totalRefunded: '350.00', paidRefundObligations: '300.00',
    totalRefundObligations: '300.00', outstandingRefunds: '0.00', netCashFlow: '100.00' });
});

it('D-046 two incidents of equal value at the same instant are distinct', () => {
  const row = purchase();
  report(row, 'x');
  report(row, 'y');
  expect(chainBasis([row])).toMatchObject({ totalCollected: '500.00', netCashFlow: '500.00',
    totalRefundObligations: '0.00', refundable: '400.00' });
});

it('D-056 counts an incident receipt loaded through two relations once', () => {
  const row = purchase();
  const item = report(row);
  item.originalEntry = { ...row.financialEntries[1], adjustments: [] };
  expect(chainBasis([row])).toMatchObject({ totalCollected: '450.00', netCashFlow: '450.00' });
});

it('D-056 counts an incident return loaded through two relations once', () => {
  const row = purchase();
  const item = report(row);
  item.settlement = { ...settle(row, item) };
  expect(chainBasis([row])).toMatchObject({ totalRefunded: '50.00', paidRefundObligations: '0.00',
    netCashFlow: '400.00' });
});

it.each([['amount', decimal('49.99')], ['currency', 'EUR']])(
  'D-046 rejects an incident return with inconsistent %s', (field, value) => {
    const row = purchase();
    settle(row, report(row))[field] = value;
    expect(chainBasis([row]).refundable).toBeNull();
  });

it('D-057 rejects a collection linked to another positive adjustment', () => {
  const row = purchase();
  const first = correct(row, 'a', 0, 50);
  const second = correct(row, 'b', 50, 100);
  settle(row, first).resolvedAdjustment = second;
  expect(chainBasis([row]).refundable).toBeNull();
});

it('D-057 rejects a settled positive correction with no movement', () => {
  const row = purchase();
  correct(row, 'a', 0, 50).settlementId = 'missing';
  expect(chainBasis([row]).refundable).toBeNull();
});

it('D-057 only the collected positive adjustment increases the balance', () => {
  const row = purchase();
  correct(row, 'a', 0, 50);
  settle(row, correct(row, 'b', 50, 80));
  expect(chainBasis([row])).toMatchObject({ collected: '400.00', totalCollected: '430.00',
    netFinancialBalance: '430.00', refundable: '430.00' });
});

it('D-055 reconstructs mixed corrections without offsetting either obligation', () => {
  const row = purchase();
  correct(row, 'c', -550, -700);
  correct(row, 'a', 0, -600);
  settle(row, correct(row, 'b', -600, -550));
  expect(chainBasis([row])).toMatchObject({ totalRefundObligations: '750.00', outstandingRefunds: '750.00',
    netFinancialBalance: '-300.00', financialDeficit: '300.00' });
});

it('D-056 reconciles an incident, a contractual refund and a positive collection', () => {
  const row = purchase();
  settle(row, report(row));
  settle(row, correct(row, 'a', 0, -600));
  settle(row, correct(row, 'b', -600, -300));
  expect(chainBasis([row])).toMatchObject({ totalCollected: '750.00', totalRefunded: '650.00',
    netCashFlow: '100.00', totalRefundObligations: '600.00', paidRefundObligations: '600.00',
    outstandingRefunds: '0.00', netFinancialBalance: '100.00', refundable: '100.00' });
});
