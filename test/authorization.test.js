import { expect, it } from 'vitest';
import { permits, canManageSubscriptions } from '../server/authorization.js';

it('requires both membership and an explicitly permitted active role', () => {
  const roles = ['MEMBER', 'INSTRUCTOR', 'RECEPTIONIST', 'MANAGER'];
  for (const activeRole of [...roles, null]) {
    for (const allowed of roles) {
      expect(permits({ roles, activeRole }, [allowed])).toBe(activeRole === allowed);
    }
  }
  expect(permits({ roles: [], activeRole: 'MANAGER' }, ['MANAGER'])).toBe(false);
});

it('requires a current active commercial grant', () => {
  const roles = ['MEMBER', 'INSTRUCTOR', 'RECEPTIONIST', 'MANAGER'];
  for (const activeRole of [...roles, null]) {
    expect(canManageSubscriptions({ roles, activeRole }))
      .toBe(['MANAGER', 'RECEPTIONIST'].includes(activeRole));
  }
  expect(canManageSubscriptions({ roles: [], activeRole: 'MANAGER' })).toBe(false);
});
