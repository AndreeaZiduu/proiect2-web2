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

const at = (row, time) => chainBasis(Array.isArray(row) ? row : [row], { asOf: new Date(time) });

function debt(date = approvedAt) {
  const row = purchase();
  const item = correct(row, 'a', 0, -100);
  item.snapshot.approval.approvedAt = date.toISOString();
  item.recordedAt = date;
  return row;
}

it('opens with zero movements before the verified purchase', () => {
  const row = debt();
  expect(at(row, '2026-12-01T09:59:59.999Z')).toMatchObject({
    totalCollected: '0.00', netCashFlow: '0.00', totalRefundObligations: '0.00', fullyPaid: false });
  expect(at(row, '2026-12-01T10:00:00Z').totalCollected).toBe('400.00');
});

it('excludes the obligation immediately before approval', () => {
  expect(at(debt(), +approvedAt - 1)).toMatchObject({ outstandingRefunds: '0.00', refundable: '400.00' });
});

it('recognizes the obligation at approval even with later recording', () => {
  const row = debt();
  row.adjustments[0].recordedAt = new Date('2027-01-03T10:00:00Z');
  expect(at(row, approvedAt)).toMatchObject({ outstandingRefunds: '100.00', refundable: '300.00' });
});

it('preserves debt just before a later settlement and validates the future link', () => {
  const row = debt();
  const payment = settle(row, row.adjustments[0]);
  expect(at(row, +payment.occurredAt - 1).outstandingRefunds).toBe('100.00');
  payment.amount = decimal(99);
  expect(at(row, approvedAt).refundable).toBeNull();
});

it('settles exactly at payment without a second contractual deduction', () => {
  const row = debt();
  const payment = settle(row, row.adjustments[0]);
  expect(at(row, payment.occurredAt)).toMatchObject({ paidRefundObligations: '100.00',
    outstandingRefunds: '0.00', netFinancialBalance: '300.00' });
});

it('records cash once in the economic period despite later audit', () => {
  const row = debt();
  const payment = settle(row, row.adjustments[0]);
  payment.recordedAt = new Date('2027-02-01T10:00:00Z');
  expect(at(row, approvedAt).totalRefunded).toBe('0.00');
  expect(at(row, payment.occurredAt).totalRefunded).toBe('100.00');
  expect(at(row, payment.recordedAt).totalRefunded).toBe('100.00');
});

it('starts overdue exactly at local midnight after day nine', () => {
  const row = debt();
  expect(at(row, '2026-12-19T21:59:59.999Z').overdueRefunds).toBe('0.00');
  expect(at(row, '2026-12-19T22:00:00Z').overdueRefunds).toBe('100.00');
});

it('preserves overdue history until a late payment', () => {
  const row = debt();
  const payment = settle(row, row.adjustments[0]);
  payment.occurredAt = new Date('2026-12-25T10:00:00Z');
  expect(at(row, +payment.occurredAt - 1).overdueRefunds).toBe('100.00');
  expect(at(row, payment.occurredAt).overdueRefunds).toBe('0.00');
});

it('counts only the overdue portion of two outstanding debts', () => {
  const row = debt();
  const next = correct(row, 'b', -100, -150);
  next.snapshot.approval.approvedAt = '2026-12-15T10:00:00Z';
  next.recordedAt = new Date(next.snapshot.approval.approvedAt);
  expect(at(row, '2026-12-20T10:00:00Z')).toMatchObject({ overdueRefunds: '100.00', outstandingRefunds: '150.00' });
});

it.each([
  ['spring', '2027-03-22T22:30:00Z', '2027-04-01T21:00:00Z'],
  ['autumn', '2027-10-25T21:30:00Z', '2027-11-04T22:00:00Z'],
])('uses Bucharest civil dates across %s DST transition', (_, approval, midnight) => {
  const row = debt(new Date(approval));
  expect(at(row, Date.parse(midnight) - 1).overdueRefunds).toBe('0.00');
  expect(at(row, midnight).overdueRefunds).toBe('100.00');
});

it('assigns a payment exactly at local New Year to January only', () => {
  const row = debt();
  const payment = settle(row, row.adjustments[0]);
  payment.occurredAt = new Date('2026-12-31T22:00:00Z');
  expect(at(row, +payment.occurredAt - 1).totalRefunded).toBe('0.00');
  expect(at(row, payment.occurredAt).totalRefunded).toBe('100.00');
});

it('increases eligible cash only at actual positive collection', () => {
  const row = purchase();
  const payment = settle(row, correct(row, 'a', 0, 50));
  expect(at(row, approvedAt).netFinancialBalance).toBe('400.00');
  expect(at(row, payment.occurredAt).netFinancialBalance).toBe('450.00');
});

it('splits incident movements across months without changing contractual funds', () => {
  const row = purchase();
  const payment = settle(row, report(row));
  payment.occurredAt = new Date('2027-01-04T10:00:00Z');
  expect(at(row, approvedAt)).toMatchObject({ netCashFlow: '450.00', refundable: '400.00' });
  expect(at(row, payment.occurredAt)).toMatchObject({ netCashFlow: '400.00', paidRefundObligations: '0.00' });
});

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

it('recognizes conversion at confirmation and pays only on the actual date', () => {
  const rows = conversion(purchase());
  const { confirmedAt, movement: payment } = rows[0].outgoing;
  expect(at(rows, +confirmedAt - 1)).toMatchObject({ subscriptionId: 'root', totalRefundObligations: '0.00' });
  expect(at(rows, confirmedAt)).toMatchObject({ subscriptionId: 'target', outstandingRefunds: '100.00' });
  expect(at(rows, '2026-12-15T10:00:00Z').overdueRefunds).toBe('100.00');
  expect(at(rows, payment.occurredAt)).toMatchObject({ outstandingRefunds: '0.00', totalRefunded: '100.00',
    netFinancialBalance: '300.00', overdueRefunds: '0.00' });
});

it('reconciles conversion and initial correction individually in one chain', () => {
  const rows = conversion(debt());
  expect(at(rows, '2026-12-16T10:00:00Z')).toMatchObject({ totalRefundObligations: '200.00',
    overdueRefunds: '100.00', outstandingRefunds: '200.00', netFinancialBalance: '200.00' });
  expect(at(rows, '2026-12-21T10:00:00Z')).toMatchObject({ totalRefunded: '100.00',
    outstandingRefunds: '100.00', overdueRefunds: '100.00', netFinancialBalance: '200.00' });
});
