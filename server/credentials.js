import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(scrypt);
const dummyHash = randomBytes(80).toString('hex');

export function validCredentials(email, password) {
  return typeof email === 'string' && email.length <= 254
    && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    && typeof password === 'string' && password.length > 0
    && Buffer.byteLength(password) <= 1024;
}

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await derive(password, salt, 64);
  return Buffer.concat([salt, hash]).toString('hex');
}

export async function verifyPassword(password, storedHash = dummyHash) {
  const stored = Buffer.from(storedHash, 'hex');
  if (stored.length !== 80) return false;
  const calculated = await derive(password, stored.subarray(0, 16), 64);
  return timingSafeEqual(calculated, stored.subarray(16));
}
