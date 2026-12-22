import { expect, it } from 'vitest';
import { scheduledUseStart } from '../server/class-timing.js';

it('keeps the original debit and resolves the schedule visible at a historical instant', () => {
  const initial = new Date('2030-05-22T09:00:00Z');
  const first = new Date('2030-05-23T09:00:00Z');
  const current = new Date('2030-05-24T11:00:00Z');
  const row = { classStart: initial, allocation: { reservation: { occurrence: {
    startsAt: current, revisions: [
      { recordedAt: new Date('2030-05-18T10:00:00Z'), before: { startsAt: first.toISOString() } },
      { recordedAt: new Date('2030-05-16T10:00:00Z'), before: { startsAt: initial.toISOString() } },
    ],
  } } } };
  expect(scheduledUseStart(row)).toEqual(current);
  expect(scheduledUseStart(row, new Date('2030-05-15T10:00:00Z'))).toEqual(initial);
  expect(scheduledUseStart(row, new Date('2030-05-17T10:00:00Z'))).toEqual(first);
  expect(scheduledUseStart(row, new Date('2030-05-19T10:00:00Z'))).toEqual(current);
  expect(() => scheduledUseStart(row, new Date('2030-05-18T10:00:00Z'))).toThrow('INSUFFICIENT_HISTORY');
  const reservation = row.allocation.reservation;
  reservation.cancelledAt = new Date('2030-05-20T10:00:00Z');
  reservation.cancelledClassStart = current;
  expect(scheduledUseStart(row, new Date('2030-05-17T00:00:00Z'))).toEqual(first);
  expect(scheduledUseStart(row, new Date('2030-05-21T00:00:00Z'))).toEqual(current);
  expect(scheduledUseStart({ classStart: initial })).toEqual(initial);
  expect(row.classStart).toEqual(initial);
});
