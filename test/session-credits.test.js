import { expect, it } from 'vitest';
import { balance } from '../server/session-credits.js';

const pack = { planType: 'PACKAGE', initialSessionLimit: 4, state: 'ACTIVE' };

it.each(['ACTIVE', 'FROZEN', 'NOT_STARTED', 'EXPIRED'])('separates remaining from available when %s', state => {
  expect(balance({ ...pack, state }, 2, 1)).toEqual({
    purchased: 4, debited: 2, refunded: 1, consumed: 1, remaining: 3, available: state === 'ACTIVE' ? 3 : 0,
  });
});

it('preserves unknown purchases and counts unlimited uses without inventing credits', () => {
  expect(balance({ planType: null, initialSessionLimit: null }, 0, 0)).toBeNull();
  expect(balance({ ...pack, planType: 'UNLIMITED', initialSessionLimit: null }, 3, 1))
    .toMatchObject({ remaining: null, available: null, consumed: 2 });
  expect(balance(pack, 4, 0).available).toBe(0);
  expect(() => balance(pack, 5, 0)).toThrow();
  expect(() => balance(pack, 0, 1)).toThrow();
});
