import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { it, expect } from 'vitest';
import pg from 'pg';

// Replay the released SQL through stage 3 before inserting legacy rows. All
// operations use a private schema, even when app_test already contains data.
it('upgrades the stage 3 schema without guessing purchase terms, roots or cash receipts', async () => {
  const url = new URL(process.env.DATABASE_URL);
  if (url.pathname !== '/app_test') throw new Error('Tests require the dedicated app_test database');
  const schema = 'upgrade_' + randomUUID().replaceAll('-', '');
  const db = new pg.Client({ connectionString: url.href });
  await db.connect();
  try {
    await db.query(`CREATE SCHEMA "${schema}"`);
    await db.query(`SET search_path TO "${schema}"`);
    const migrations = readdirSync('prisma/migrations').filter(name => /^\d/.test(name)).sort();
    const boundary = migrations.indexOf('20261217020000_consumption_settings') + 1;
    expect(boundary).toBe(8);
    const apply = name => db.query(readFileSync('prisma/migrations/' + name + '/migration.sql', 'utf8'));
    for (const name of migrations.slice(0, boundary)) await apply(name);
    const [account, plan, sub, freeze, service] = Array.from({ length: 5 }, () => randomUUID());
    await db.query('INSERT INTO "Account"(id,email,"passwordHash") VALUES ($1,$2,$3)',
      [account, account + '@example.test', 'disabled']);
    await db.query(`INSERT INTO "Service" VALUES ($1,NULL,'Test','GROUP',50)`, [service]);
    await db.query(`INSERT INTO "SubscriptionPlan"(id,name,type,price,source)
      VALUES ($1,'Incomplete','OFF_PEAK',123,'ACADEMIC')`, [plan]);
    await db.query(`INSERT INTO "Subscription"(id,"accountId","planId","startDate","originalExpiryDate")
      VALUES ($1,$2,$3,'2027-01-01','2027-02-01')`, [sub, account, plan]);
    await db.query(`INSERT INTO "SubscriptionFreeze"(id,"subscriptionId","createdById","startDate","endExclusive")
      VALUES ($1,$2,$3,'2027-01-03','2027-01-07')`, [freeze, sub, account]);
    await db.query(`INSERT INTO "SessionCreditEntry"(id,"reservationId","subscriptionId",kind,"serviceId","classStart","createdById")
      VALUES ($1,$2,$3,'USE',$4,'2027-01-08',$5)`, [randomUUID(), randomUUID(), sub, service, account]);
    const history = async () => (await db.query(`SELECT s.id,s."purchasePrice",s."originalExpiryDate",p.price,
      p."sessionLimit",f.id AS freeze,e.id AS credit FROM "Subscription" s
      JOIN "SubscriptionPlan" p ON p.id=s."planId" JOIN "SubscriptionFreeze" f ON f."subscriptionId"=s.id
      JOIN "SessionCreditEntry" e ON e."subscriptionId"=s.id`)).rows;
    const before = await history();
    for (const name of migrations.slice(boundary)) await apply(name);
    expect(await history()).toEqual(before);
    expect((await db.query('SELECT "rootSubscriptionId","contractNumerator","activatedAt" FROM "Subscription"')).rows)
      .toEqual([{ rootSubscriptionId: null, contractNumerator: null, activatedAt: null }]);
    expect((await db.query('SELECT * FROM "FinancialEntry"')).rows).toHaveLength(0);
    expect((await db.query('SELECT * FROM "SubscriptionConversion"')).rows).toHaveLength(0);
  } finally {
    await db.query('ROLLBACK');
    await db.query(`DROP SCHEMA "${schema}" CASCADE`);
    await db.end();
  }
}, 30000);
