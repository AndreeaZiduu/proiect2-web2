import { randomBytes, scryptSync } from 'node:crypto';
import { expect, it } from 'vitest';
import { hashPassword, verifyPassword } from '../server/credentials.js';

it('uses the production scrypt profile for new hashes', async () => {
  const password = randomBytes(24).toString('hex');
  const stored = await hashPassword(password);
  const bytes = Buffer.from(stored.replace(/^scrypt-v2\$/, ''), 'hex');
  const expected = scryptSync(password, bytes.subarray(0, 16), 64, { N: 16384, r: 8, p: 5 });

  expect(stored).toMatch(/^scrypt-v2\$[a-f0-9]{160}$/);
  expect(bytes.subarray(16)).toEqual(expected);
  await expect(verifyPassword(password, stored)).resolves.toBe(true);
});

it('continues to verify existing hashes using their original profile', async () => {
  const password = randomBytes(24).toString('hex');
  const salt = randomBytes(16);
  const legacy = Buffer.concat([salt, scryptSync(password, salt, 64)]).toString('hex');

  await expect(verifyPassword(password, legacy)).resolves.toBe(true);
  await expect(verifyPassword('', legacy)).resolves.toBe(false);
});
