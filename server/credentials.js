import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(scrypt);
const profile = { N: 16384, r: 8, p: 5 };
const prefix = 'scrypt-v2$';
const dummyHash = prefix + randomBytes(80).toString('hex');

export function validCredentials(email, password) {
  return typeof email === 'string' && email.length <= 254
    && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    && typeof password === 'string' && password.length > 0
    && Buffer.byteLength(password) <= 1024;
}

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await derive(password, salt, 64, profile);
  return prefix + Buffer.concat([salt, hash]).toString('hex');
}

export async function verifyPassword(password, storedHash = dummyHash) {
  const currentProfile = storedHash.startsWith(prefix);
  const encoded = currentProfile ? storedHash.slice(prefix.length) : storedHash;
  if (!/^[a-f0-9]{160}$/.test(encoded)) return false;
  const stored = Buffer.from(encoded, 'hex');
  const calculated = await derive(password, stored.subarray(0, 16), 64, currentProfile ? profile : {});
  return timingSafeEqual(calculated, stored.subarray(16));
}
