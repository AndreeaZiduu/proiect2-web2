import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import pg from 'pg';
import { expect, it } from 'vitest';

it('upgrades the stage 1 schema with empty reports and preserves the attendance rollout', async () => {
  const url = new URL(process.env.DATABASE_URL);
  if (url.pathname !== '/app_test') throw new Error('Tests require the dedicated app_test database');
  const db = new pg.Client({ connectionString: url.href });
  const schema = 'p35_reports_upgrade_' + randomUUID().replaceAll('-', '');
  await db.connect();
  try {
    await db.query(`CREATE SCHEMA "${schema}"`);
    await db.query(`SET search_path TO "${schema}"`);
    const migrations = readdirSync('prisma/migrations').filter(name => /^\d/.test(name)).sort();
    const boundary = migrations.indexOf('20261224000000_attendance') + 1;
    expect(boundary).toBe(18);
    const apply = name => db.query(readFileSync('prisma/migrations/' + name + '/migration.sql', 'utf8'));
    for (const name of migrations.slice(0, boundary)) await apply(name);
    await db.query('UPDATE "NoShowSettings" SET threshold = 5');
    const before = (await db.query('SELECT * FROM "NoShowSettings"')).rows;
    for (const name of migrations.slice(boundary)) await apply(name);
    expect((await db.query('SELECT * FROM "NoShowSettings"')).rows).toEqual(before);
    expect((await db.query('SELECT * FROM "InstructorPayRate"')).rows).toEqual([]);
    expect((await db.query('SELECT * FROM "ExpiryReminder"')).rows).toEqual([]);
  } finally {
    await db.query('ROLLBACK');
    await db.query(`DROP SCHEMA "${schema}" CASCADE`);
    await db.end();
  }
}, 30000);
