import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import pg from 'pg';
import { expect, it } from 'vitest';

it('upgrades the stage 1 financial schema without rewriting booked access or existing receipts', async () => {
  const url = new URL(process.env.DATABASE_URL);
  if (url.pathname !== '/app_test') throw new Error('Tests require the dedicated app_test database');
  const db = new pg.Client({ connectionString: url.href });
  const schema = 'p35_finance_upgrade_' + randomUUID().replaceAll('-', '');
  await db.connect();
  try {
    await db.query(`CREATE SCHEMA "${schema}"`);
    await db.query(`SET search_path TO "${schema}"`);
    const migrations = readdirSync('prisma/migrations').filter(name => /^\d/.test(name)).sort();
    const boundary = migrations.indexOf('20261224000000_attendance') + 1;
    const apply = name => db.query(readFileSync('prisma/migrations/' + name + '/migration.sql', 'utf8'));
    for (const name of migrations.slice(0, boundary)) await apply(name);
    const [account, room, service, plan, occurrence, reservation, purchase, payment] =
      Array.from({ length: 8 }, () => randomUUID());
    await db.query('INSERT INTO "Account"(id,email,"passwordHash") VALUES ($1,$2,$3)',
      [account, account + '@example.test', 'disabled']);
    await db.query('INSERT INTO "Room"(id,name) VALUES ($1,$2)', [room, 'Sala de test']);
    await db.query(`INSERT INTO "Service" VALUES ($1,NULL,'Test','GROUP',50)`, [service]);
    await db.query(`INSERT INTO "SubscriptionPlan"(id,name,type,price) VALUES ($1,'Test','PACKAGE',75)`, [plan]);
    await db.query(`INSERT INTO "ClassOccurrence"(id,"roomId","instructorId","serviceId","startsAt","endsAt",
      "durationMinutes",capacity) VALUES ($1,$2,$3,$4,'2027-01-08 12:00Z','2027-01-08 12:50Z',50,4)`,
    [occurrence, room, account, service]);
    await db.query(`INSERT INTO "Reservation"(id,"occurrenceId","memberId","createdById","operationKey","createdAt")
      VALUES ($1,$2,$3,$3,$4,'2027-01-07 12:00Z')`, [reservation, occurrence, account, randomUUID()]);
    await db.query(`INSERT INTO "SingleSessionPurchase"(id,"reservationId","planId",price,currency)
      VALUES ($1,$2,$3,75,'RON')`, [purchase, reservation, plan]);
    await db.query(`INSERT INTO "FinancialEntry"(id,"operationKey","operatorId","singleSessionId",kind,amount,currency,"occurredAt")
      VALUES ($1,$2,$3,$4,'COLLECTION',75,'RON','2027-01-07 12:30Z')`, [payment, randomUUID(), account, purchase]);
    const history = async () => (await db.query('SELECT * FROM "FinancialEntry"')).rows;
    const before = await history();
    expect(before).toHaveLength(1);
    for (const name of migrations.slice(boundary)) await apply(name);
    expect(await history()).toEqual(before.map(entry => ({ ...entry, paymentRequestVersion: null })));
    expect((await db.query('SELECT id,"paymentPending","pendingOfferId" FROM "Reservation"')).rows)
      .toEqual([{ id: reservation, paymentPending: false, pendingOfferId: null }]);
    expect((await db.query('SELECT * FROM "RegularizationSettlement"')).rows).toEqual([]);
  } finally {
    await db.query('ROLLBACK');
    await db.query(`DROP SCHEMA "${schema}" CASCADE`);
    await db.end();
  }
}, 30000);
