import { describe, expect, it } from 'vitest';
import { offerDeadline } from '../server/waitlist.js';

const policy = { longAboveMinutes: 120, mediumFromMinutes: 30, shortFromMinutes: 10,
  offerMinutes: [30, 15, 5, 2] };
const minute = 60000;
const now = new Date('2031-02-01T10:00:00Z');

describe('adaptive offer deadlines', () => {
  it.each([
    [120 * minute + 1, 30 * minute],
    [120 * minute, 15 * minute],
    [30 * minute, 15 * minute],
    [30 * minute - 1, 5 * minute],
    [10 * minute, 5 * minute],
    [10 * minute - 1, 2 * minute],
    [minute, minute],
    [1, 1],
  ])('persists the deadline for %s milliseconds before class', (lead, duration) => {
    expect(offerDeadline(policy, now, new Date(+now + lead))).toEqual(new Date(+now + duration));
  });

  it('stops only at class start', () => {
    expect(offerDeadline(policy, now, now)).toBeNull();
    expect(offerDeadline(policy, now, new Date(+now - 1))).toBeNull();
  });
});
