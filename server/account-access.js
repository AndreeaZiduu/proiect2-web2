import { randomBytes } from 'node:crypto';
import { hashToken } from './authorization.js';
import { validCredentials } from './credentials.js';

export const professionalRoles = ['INSTRUCTOR', 'RECEPTIONIST', 'MANAGER'];
export const linkLifetimes = { VERIFY_EMAIL: 60, RESET_PASSWORD: 30, INVITE: 48 * 60 };

export function invalid(message = 'INVALID_ACCOUNT_REQUEST') {
  throw new Error(message);
}

export function exact(body, keys) {
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).some(key => !keys.includes(key))) invalid();
  return body;
}

export function names(body) {
  const result = {};
  for (const key of ['firstName', 'lastName']) {
    const value = typeof body[key] === 'string' ? body[key].trim() : '';
    if (!value || value.length > 100 || /\p{Cc}/u.test(value)) invalid();
    result[key] = value;
  }
  return result;
}

export function checkedPassword({ password, confirmation }) {
  if (!validCredentials('account@example.test', password) || password.length < 12 ||
      password !== confirmation) invalid('INVALID_PASSWORD');
  return password;
}

export function tokenDigest(value) {
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value)) invalid('LINK_UNAVAILABLE');
  return hashToken(value);
}

export function issueSecret(purpose) {
  const token = randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + linkLifetimes[purpose] * 60_000);
  return { token, tokenHash: hashToken(token), expiresAt };
}

export async function lockAccount(tx, id) {
  const [account] = await tx.$queryRaw`
    SELECT id, email, "passwordHash", enabled, "verificationRequired"
    FROM "Account" WHERE id = ${id}::uuid FOR UPDATE`;
  return account;
}

export async function hasOwnSession(tx, context) {
  if (!context) return false;
  const [session] = await tx.$queryRaw`
    SELECT 1 FROM "Session" WHERE "tokenHash" = ${context.tokenHash}
    AND "accountId" = ${context.accountId}::uuid
    AND "expiresAt" > (clock_timestamp() AT TIME ZONE 'UTC') FOR SHARE`;
  return Boolean(session);
}

// All production operations that can change the set of active managers take this lock first.
export async function lockStaffChanges(tx) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(353509)`;
}
