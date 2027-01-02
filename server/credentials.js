import argon2 from 'argon2';
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(scrypt);
const profile = { N: 16384, r: 8, p: 5 };
const prefix = 'scrypt-v2$';
const dummyHash = await hashPassword(randomBytes(32));

export function validEmail(email) {
  return typeof email === 'string' && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function validCredentials(email, password) {
  return validEmail(email) && typeof password === 'string' && password.length > 0
    && Buffer.byteLength(password) <= 1024;
}

export async function hashPassword(password) {
  return argon2.hash(password, {
    type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1,
  });
}

export function needsUpgrade(storedHash) {
  return !storedHash.startsWith('$argon2id$');
}

export async function verifyPassword(password, storedHash = dummyHash) {
  if (!needsUpgrade(storedHash)) return argon2.verify(storedHash, password);
  const currentProfile = storedHash.startsWith(prefix);
  const encoded = currentProfile ? storedHash.slice(prefix.length) : storedHash;
  if (!/^[a-f0-9]{160}$/.test(encoded)) return false;
  const stored = Buffer.from(encoded, 'hex');
  const calculated = await derive(password, stored.subarray(0, 16), 64, currentProfile ? profile : {});
  return timingSafeEqual(calculated, stored.subarray(16));
}

let activeCredentialWork = 0;

export async function withCredentialSlot(work) {
  if (activeCredentialWork >= 4) throw new Error('CREDENTIALS_BUSY');
  activeCredentialWork++;
  try {
    return await work();
  } finally {
    activeCredentialWork--;
  }
}
