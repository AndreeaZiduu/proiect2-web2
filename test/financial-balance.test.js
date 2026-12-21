import { Prisma } from '@prisma/client';
import { expect, it, vi } from 'vitest';
import { chainBasis } from '../server/collections.js';

const decimal = value => new Prisma.Decimal(value);
const approvedAt = new Date('2026-12-28T10:00:00Z');
const paidAt = new Date('2027-01-03T22:30:00Z'); // 4 January in Bucharest
const recordedAt = new Date('2027-02-02T09:00:00Z');

// Input to the ledger calculation after approval. No approval or pricing logic here.
function purchase(price = 400) {
  const receipt = { id: 'initial', kind: 'COLLECTION', currency: 'RON', amount: decimal(price),
    occurredAt: new Date('2026-12-01T10:00:00Z'), adjustments: [] };
  return { id: 'root', rootSubscriptionId: 'root', currency: 'RON', planType: 'PACKAGE',
    initialSessionLimit: 8, referencePrice: decimal(price), purchasePrice: decimal(price),
    contractNumerator: decimal(price).times(100), contractDenominator: decimal(1),
    adjustments: [], financialEntries: [receipt] };
}

function adjustment(row, settlement, payment) {
  const id = 'adjustment-' + row.adjustments.length;
  const before = row.adjustments.at(-1)?.snapshot.corrected ??
    { settlement: '0.00', units: row.initialSessionLimit, referencePrice: row.referencePrice.toFixed(2) };
  const corrected = { ...before, settlement: decimal(settlement).toFixed(2) };
  const amount = decimal(corrected.settlement).minus(before.settlement);
  const snapshot = { action: 'RETROACTIVE', originalEntryId: 'initial', before, corrected,
    calculation: { difference: amount.toFixed(2) },
    approval: { role: 'MANAGER', operatorId: 'manager', approvedAt: approvedAt.toISOString() } };
  const item = { id, originalEntryId: 'initial', subscriptionId: row.id, currency: 'RON',
    amount: decimal(amount), reason: 'Verified correction', approvedAt, recordedAt: approvedAt,
    dueDate: amount < 0 ? new Date('2027-01-06') : null, snapshot,
    settlementId: payment ? 'payment-' + id : null };
  row.adjustments.push(item);
  row.financialEntries[0].adjustments.push(item);
  if (payment) row.financialEntries.push({ id: item.settlementId, resolvedAdjustment: item,
    kind: payment.kind, amount: decimal(payment.amount), currency: 'RON', occurredAt: paidAt,
    recordedAt, adjustments: [] });
}

const refund = amount => ({ kind: 'REFUND', amount });
const collection = amount => ({ kind: 'COLLECTION', amount });

it.each([
  ['no correction', null, '400.00', '400.00', '0.00'],
  ['zero correction', '0', '400.00', '400.00', '0.00'],
  ['one ban left', '-399.99', '0.01', '0.01', '0.00'],
  ['exact limit', '-400', '0.00', '0.00', '0.00'],
  ['one ban deficit', '-400.01', '-0.01', '0.00', '0.01'],
  ['approved deficit', '-600', '-200.00', '0.00', '200.00'],
])('D-055 %s distinguishes a verified balance from unavailable data', (_, amount, net, available, deficit) => {
  const row = purchase();
  if (amount !== null) adjustment(row, amount);
  expect(chainBasis([row])).toMatchObject({ netFinancialBalance: net, refundable: available,
    financialDeficit: deficit, totalCollected: '400.00', netCashFlow: '400.00', totalRefunded: '0.00' });
});

it.each([
  ['pending', null, '0.00', '600.00', '400.00'],
  ['settled', refund(600), '600.00', '0.00', '-200.00'],
])('D-055 %s keeps the full 600 obligation and deducts it only once', (_, payment, paid, due, cash) => {
  const row = purchase();
  adjustment(row, '-600', payment);
  expect(chainBasis([row])).toMatchObject({ totalRefundObligations: '600.00', totalRefunded: paid, paidRefundObligations: paid,
    outstandingRefunds: due, netCashFlow: cash, netFinancialBalance: '-200.00',
    refundable: '0.00', financialDeficit: '200.00' });
});

it.each([
  [false, false, '0.00', '500.00', '400.00'],
  [true, false, '300.00', '200.00', '100.00'],
  [true, true, '500.00', '0.00', '-100.00'],
])('D-056 multiple obligations, first paid %s, second paid %s', (first, second, paid, due, cash) => {
  const row = purchase();
  adjustment(row, '-300', first && refund(300));
  adjustment(row, '-500', second && refund(200));
  expect(chainBasis([row])).toMatchObject({ totalRefundObligations: '500.00', totalRefunded: paid, paidRefundObligations: paid,
    outstandingRefunds: due, netCashFlow: cash, netFinancialBalance: '-100.00', financialDeficit: '100.00' });
});

it.each([
  [null, '400.00', '-200.00', '200.00', '0.00'],
  [50, '450.00', '-150.00', '150.00', '0.00'],
  [200, '600.00', '0.00', '0.00', '0.00'],
  [300, '700.00', '100.00', '0.00', '100.00'],
])('D-057 positive adjustment, actual collection %s never offsets the obligation', (paid, cash, net, deficit, available) => {
  const row = purchase();
  adjustment(row, '-600');
  adjustment(row, decimal(-600).plus(paid ?? 50), paid && collection(paid));
  expect(chainBasis([row])).toMatchObject({ collected: '400.00', totalCollected: cash,
    totalRefundObligations: '600.00', outstandingRefunds: '600.00', totalRefunded: '0.00',
    netFinancialBalance: net, netCashFlow: cash, financialDeficit: deficit, refundable: available });
});

// Opening and closing instants are local midnight, with an exclusive upper bound.
// Period movements differ from cumulative balances at closing.
it.each([
  ['December', '2026-12-01', '2027-01-01', '400.00', '600.00', '0.00', '600.00'],
  ['January', '2027-01-01', '2027-02-01', '-600.00', '0.00', '600.00', '0.00'],
  ['February', '2027-02-01', '2027-03-01', '0.00', '0.00', '0.00', '0.00'],
])('D-056 %s assigns approval, payment and recording to distinct periods', (_, start, end, cash, newDebt, paid, due) => {
  const row = purchase();
  adjustment(row, '-600', refund(600));
  const midnight = date => new Date(date + 'T00:00:00+02:00');
  // Compare cumulative positions immediately before the two local midnights.
  const at = cutoff => {
    vi.setSystemTime(new Date(+midnight(cutoff) - 1));
    return chainBasis([row], { asOf: new Date() });
  };
  vi.useFakeTimers({ toFake: ['Date'] });
  try {
    const opening = at(start), closing = at(end);
    expect(closing).toMatchObject({ totalRefundObligations: '600.00',
      outstandingRefunds: due, netFinancialBalance: '-200.00' });
    const movement = field => decimal(closing[field]).minus(opening[field]).toFixed(2);
    expect(movement('netCashFlow')).toBe(cash);
    expect(movement('totalRefundObligations')).toBe(newDebt);
    expect(movement('totalRefunded')).toBe(paid);
    expect(movement('paidRefundObligations')).toBe(paid);
  } finally {
    vi.useRealTimers();
  }
});

it.each([
  ['2027-01-06T21:59:59Z', '0.00'],
  ['2027-01-06T22:00:01Z', '600.00'],
])('D-056 overdue at cutoff %s changes only the overdue portion', (until, overdueRefunds) => {
  const row = purchase();
  adjustment(row, '-600');
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(until) });
  try {
    expect(chainBasis([row], { asOf: new Date() })).toMatchObject({ overdueRefunds,
      outstandingRefunds: '600.00', netCashFlow: '400.00', netFinancialBalance: '-200.00' });
  } finally {
    vi.useRealTimers();
  }
});

it('D-055 an unexplained refund still makes the basis unverifiable', () => {
  const row = purchase();
  row.financialEntries.push({ ...refund(600), amount: decimal(600), currency: 'RON', adjustments: [] });
  expect(chainBasis([row]).refundable).toBeNull();
});

it.each([
  [false, false, '0.00', '500.00', '1000.00'],
  [true, false, '300.00', '200.00', '700.00'],
  [true, true, '500.00', '0.00', '500.00'],
])('D-056 funded chain, payments A=%s B=%s retain a 500 balance', (first, second, paid, due, cash) => {
  const row = purchase(1000);
  adjustment(row, '-300', first && refund(300));
  adjustment(row, '-500', second && refund(200));
  expect(chainBasis([row])).toMatchObject({ totalCollected: '1000.00', totalRefundObligations: '500.00',
    totalRefunded: paid, paidRefundObligations: paid, outstandingRefunds: due, netCashFlow: cash, netFinancialBalance: '500.00',
    refundable: '500.00', financialDeficit: '0.00' });
});

it.each([false, true])('D-046 separates an incident from contractual obligations, returned=%s', returned => {
  const row = purchase();
  const report = { id: 'report', subscriptionId: row.id, originalEntryId: 'incident',
    currency: 'RON', amount: decimal(-50), snapshot: { action: 'REPORT' },
    recordedAt: approvedAt, settlementId: returned ? 'return' : null };
  row.adjustments.push(report);
  row.financialEntries.push({ id: 'incident', kind: 'COLLECTION', currency: 'RON',
    amount: decimal(50), occurredAt: approvedAt, adjustments: [report] });
  if (returned) row.financialEntries.push({ id: 'return', resolvedAdjustment: report, kind: 'REFUND',
    currency: 'RON', amount: decimal(50), occurredAt: paidAt, adjustments: [] });
  const summary = chainBasis([row]);
  expect(summary).toMatchObject({ collected: '400.00', refundable: '400.00',
    netFinancialBalance: '400.00', netCashFlow: returned ? '400.00' : '450.00',
    totalCollected: '450.00', totalRefunded: returned ? '50.00' : '0.00',
    totalRefundObligations: '0.00', paidRefundObligations: '0.00', outstandingRefunds: '0.00' });
  expect(decimal(summary.totalCollected).minus(summary.totalRefunded).toFixed(2)).toBe(summary.netCashFlow);
});
