import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import pg from 'pg';
import { expect, it } from 'vitest';

it('upgrades the PR #28 schema without inventing attendance or modifying reservations and debits', async () => {
  const url = new URL(process.env.DATABASE_URL);
  if (url.pathname !== '/app_test') throw new Error('Tests require the dedicated app_test database');
  const db = new pg.Client({ connectionString: url.href });
  const schema = 'attendance_upgrade_' + randomUUID().replaceAll('-', '');
  await db.connect();
  try {
    await db.query(`CREATE SCHEMA "${schema}"`);
    await db.query(`SET search_path TO "${schema}"`);
    const migrations = readdirSync('prisma/migrations').filter(name => /^\d/.test(name)).sort();
    const boundary = migrations.indexOf('20261222020000_waitlist') + 1;
    expect(boundary).toBe(17);
    const apply = name => db.query(readFileSync('prisma/migrations/' + name + '/migration.sql', 'utf8'));
    for (const name of migrations.slice(0, boundary)) await apply(name);

    const [account, room, service, plan, subscription, occurrence, reservation, allocation, debit] =
      Array.from({ length: 9 }, () => randomUUID());
    await db.query('INSERT INTO "Account"(id,email,"passwordHash") VALUES ($1,$2,$3)',
      [account, account + '@example.test', 'disabled']);
    await db.query('INSERT INTO "Room"(id,name) VALUES ($1,$2)', [room, 'Sala de test']);
    await db.query(`INSERT INTO "Service" VALUES ($1,NULL,'Test','GROUP',50)`, [service]);
    await db.query(`INSERT INTO "SubscriptionPlan"(id,name,type,price)
      VALUES ($1,'Test','PACKAGE',123)`, [plan]);
    await db.query(`INSERT INTO "Subscription"(id,"accountId","planId","startDate","originalExpiryDate")
      VALUES ($1,$2,$3,'2027-01-01','2027-02-01')`, [subscription, account, plan]);
    await db.query(`INSERT INTO "ClassOccurrence"(id,"roomId","instructorId","serviceId","startsAt","endsAt",
      "durationMinutes",capacity) VALUES ($1,$2,$3,$4,'2027-01-08 12:00Z','2027-01-08 12:50Z',50,4)`,
    [occurrence, room, account, service]);
    await db.query(`INSERT INTO "Reservation"(id,"occurrenceId","memberId","createdById","operationKey","createdAt")
      VALUES ($1,$2,$3,$3,$4,'2027-01-07 12:00Z')`, [reservation, occurrence, account, randomUUID()]);
    await db.query(`INSERT INTO "SessionCreditEntry"(id,"reservationId","subscriptionId",kind,"serviceId",
      "classStart","createdById") VALUES ($1,$2,$3,'USE',$4,'2027-01-08 12:00Z',$5)`,
    [debit, allocation, subscription, service, account]);
    await db.query(`INSERT INTO "ReservationAllocation"(id,"reservationId","useId","startedAt")
      VALUES ($1,$2,$3,'2027-01-07 12:00Z')`, [allocation, reservation, debit]);

    const history = async () => (await db.query(`
      SELECT to_jsonb(r) AS reservation, to_jsonb(a) AS allocation, to_jsonb(u) AS debit
      FROM "Reservation" r JOIN "ReservationAllocation" a ON a."reservationId" = r.id
      JOIN "SessionCreditEntry" u ON u.id = a."useId"
    `)).rows;
    const before = await history();
    const attendanceBoundary = migrations.indexOf('20261224000000_attendance') + 1;
    for (const name of migrations.slice(boundary, attendanceBoundary)) await apply(name);
    expect(await history()).toEqual(before);
    expect((await db.query('SELECT * FROM "AttendanceEvent"')).rows).toEqual([]);
    expect((await db.query('SELECT * FROM "ClassAttendanceClosure"')).rows).toEqual([]);
    expect((await db.query('SELECT id,enabled,threshold,"windowDays","restrictionDays" FROM "NoShowSettings"')).rows).toEqual([
      { id: 1, enabled: true, threshold: 3, windowDays: 30, restrictionDays: 7 },
    ]);
  } finally {
    await db.query('ROLLBACK');
    await db.query(`DROP SCHEMA "${schema}" CASCADE`);
    await db.end();
  }
}, 30000);
