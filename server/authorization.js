import { createHash } from 'node:crypto';
import { Role } from '@prisma/client';
import { hashPassword, needsUpgrade, verifyPassword } from './credentials.js';

export function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

export function permits({ roles, activeRole }, allowed) {
  return roles.includes(activeRole) && allowed.includes(activeRole);
}

export async function startSession(db, email, password, session) {
  const account = await db.account.findUnique({ where: { email } });
  const matches = await verifyPassword(password, account?.passwordHash);
  if (!matches || !account?.enabled || account.verificationRequired) return false;

  const replacement = needsUpgrade(account.passwordHash) ? await hashPassword(password) : null;
  return db.$transaction(async tx => {
    const [current] = await tx.$queryRaw`
      SELECT "passwordHash" FROM "Account"
      WHERE id = ${account.id}::uuid AND enabled AND NOT "verificationRequired" FOR UPDATE`;
    if (!current) return false;
    // Another login may have upgraded the hash while we were verifying it.
    if (current.passwordHash !== account.passwordHash) {
      if (!await verifyPassword(password, current.passwordHash)) return false;
    } else if (replacement) {
      await tx.account.update({ where: { id: account.id }, data: { passwordHash: replacement } });
    }
    const roles = await tx.$queryRaw`
      SELECT role FROM "AccountRole" WHERE "accountId" = ${account.id}::uuid FOR SHARE`;
    await tx.session.create({ data: {
      ...session, accountId: account.id, activeRole: roles.length === 1 ? roles[0].role : null,
    } });
    return true;
  });
}

// Read the shared session and its current grants in one PostgreSQL snapshot.
export async function sessionContext(db, token) {
  if (!/^[a-f0-9]{64}$/.test(token ?? '')) return null;
  const tokenHash = hashToken(token);
  const [row] = await db.$queryRaw`
    SELECT a.id AS "accountId", a.email, s."activeRole",
      ARRAY(SELECT r.role::text FROM "AccountRole" r
            WHERE r."accountId" = a.id ORDER BY r.role) AS roles
    FROM "Session" s JOIN "Account" a ON s."accountId" = a.id
    WHERE s."tokenHash" = ${tokenHash} AND s."expiresAt" > (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') AND a.enabled AND NOT a."verificationRequired"`;
  if (!row) return null;
  return {
    tokenHash, accountId: row.accountId, email: row.email, roles: row.roles,
    activeRole: permits(row, Object.values(Role)) ? row.activeRole : null,
  };
}

export async function selectRole(db, context, role) {
  if (typeof role !== 'string' || !Object.hasOwn(Role, role)) return 400;
  if (!context.roles.includes(role)) return 403;
  // Lock the grant before updating the session, in the same order as revocation.
  const changed = await db.$executeRaw`
    UPDATE "Session" s SET "activeRole" = ${role}::"Role"
    WHERE s."tokenHash" = ${context.tokenHash} AND s."expiresAt" > (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
      AND EXISTS (SELECT 1 FROM "AccountRole" r
                  WHERE r."accountId" = s."accountId" AND r.role = ${role}::"Role"
                  FOR SHARE)`;
  return changed ? 200 : 403;
}

export function canManageSubscriptions(context) {
  return permits(context, [Role.MANAGER, Role.RECEPTIONIST]);
}

// Lock the grants before the session, matching the revocation trigger.
export async function lockOperator(tx, { accountId, activeRole, tokenHash }) {
  const [grant] = await tx.$queryRaw`
    SELECT a.id FROM "Account" a JOIN "AccountRole" r ON r."accountId" = a.id
    WHERE a.id = ${accountId}::uuid AND a.enabled AND NOT a."verificationRequired" AND r.role = ${activeRole}::"Role"
    FOR SHARE OF a, r`;
  if (!grant) return false;
  const [session] = await tx.$queryRaw`
    SELECT 1 FROM "Session" WHERE "tokenHash" = ${tokenHash} AND "accountId" = ${accountId}::uuid
    AND "activeRole" = ${activeRole}::"Role" AND "expiresAt" > (clock_timestamp() AT TIME ZONE 'UTC')
    FOR SHARE`;
  return Boolean(session);
}
