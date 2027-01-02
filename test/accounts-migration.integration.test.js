import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import pg from 'pg';
import { expect, it } from 'vitest';

it('keeps existing users, role grants and sessions eligible without inventing verification', async () => {
  const url = new URL(process.env.DATABASE_URL);
  if (url.pathname !== '/app_test') throw new Error('Tests require the dedicated app_test database');
  const db = new pg.Client({ connectionString: url.href });
  const schema = 'p35_staff_upgrade_' + randomUUID().replaceAll('-', '');
  await db.connect();
  try {
    await db.query(`CREATE SCHEMA "${schema}"`);
    await db.query(`SET search_path TO "${schema}"`);
    const migrations = readdirSync('prisma/migrations').filter(name => /^\d/.test(name)).sort();
    const boundary = migrations.indexOf('20270101000000_accounts_and_staff');
    expect(boundary).toBe(21);
    const apply = name => db.query(readFileSync('prisma/migrations/' + name + '/migration.sql', 'utf8'));
    for (const name of migrations.slice(0, boundary)) await apply(name);

    const account = randomUUID();
    await db.query('INSERT INTO "Account"(id,email,"passwordHash") VALUES ($1,$2,$3)',
      [account, 'historical@example.test', 'legacy-fixture']);
    await db.query(`INSERT INTO "AccountRole" ("accountId",role) VALUES ($1,'MEMBER'),($1,'MANAGER')`, [account]);
    await db.query(`INSERT INTO "Session" ("tokenHash","accountId","expiresAt","activeRole")
      VALUES ($1,$2,'2031-01-01','MANAGER')`, [randomBytes(32).toString('hex'), account]);
    const roles = async () => (await db.query('SELECT * FROM "AccountRole" ORDER BY role')).rows;
    const sessions = async () => (await db.query('SELECT * FROM "Session"')).rows;
    const oldRoles = await roles(), oldSessions = await sessions();

    await apply(migrations[boundary]);
    expect(await roles()).toEqual(oldRoles);
    expect(await sessions()).toEqual(oldSessions);
    expect((await db.query(`SELECT "passwordHash","verificationRequired","emailVerifiedAt","firstName","lastName"
      FROM "Account" WHERE id = $1`, [account])).rows).toEqual([{
      passwordHash: 'legacy-fixture', verificationRequired: false, emailVerifiedAt: null, firstName: null, lastName: null,
    }]);
  } finally {
    await db.query('ROLLBACK');
    await db.query(`DROP SCHEMA "${schema}" CASCADE`);
    await db.end();
  }
}, 30000);
