import { randomBytes, scryptSync } from 'node:crypto';
import { expect, it } from 'vitest';
import { hashPassword, verifyPassword } from '../server/credentials.js';

it('uses Argon2id for new hashes', async () => {
  const password = randomBytes(24).toString('hex');
  const stored = await hashPassword(password);
  expect(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/.test(stored)).toBe(true);
  await expect(verifyPassword(password, stored)).resolves.toBe(true);
  await expect(verifyPassword(password + 'x', stored)).resolves.toBe(false);
});

it('continues to verify existing hashes using their original profile', async () => {
  const password = randomBytes(24).toString('hex');
  const salt = randomBytes(16);
  const legacy = Buffer.concat([salt, scryptSync(password, salt, 64)]).toString('hex');

  await expect(verifyPassword(password, legacy)).resolves.toBe(true);
  await expect(verifyPassword('', legacy)).resolves.toBe(false);
});
