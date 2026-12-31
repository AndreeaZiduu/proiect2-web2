/* global document, window, getComputedStyle */
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { once } from 'node:events';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { createApp } from '../server/app.js';
import { hashPassword } from '../server/credentials.js';
import { addDays, localDate } from '../src/studio/http.js';
import { migrateTestDatabase } from '../test/migrate.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const origin = 'http://localhost:34144';
const schema = 'instructor_ui_' + randomUUID().replaceAll('-', '');
const connectionString = migrateTestDatabase(schema);
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString,
  options: '-c timezone=UTC -c search_path=' + schema }, { schema }) });
const password = randomBytes(24).toString('base64url');
const passwordHash = await hashPassword(password);
const now = Date.now();
const at = minutes => new Date(now + minutes * 60000);
const pictures = process.argv.includes('--screenshots');
let server, browser;

function makeAccount(role, label, otherRoles = []) {
  return db.account.create({ data: {
    email: label + '@example.test', passwordHash,
    roles: { create: [role, ...otherRoles].map(role => ({ role })) },
  } });
}

async function login(page, account, role, workspace) {
  await page.context().clearCookies();
  await page.goto(origin + '/login');
  await page.getByLabel('E-mail').fill(account.email);
  await page.locator('#password').fill(password);
  await page.getByRole('button', { name: 'Autentificare', exact: true }).click();
  await page.getByRole('heading', { name: /Alege rolul de acces/ }).or(page.locator('.account-menu summary')).waitFor();
  if (await page.getByRole('heading', { name: 'Alege rolul de acces' }).isVisible()) {
    await page.getByRole('button', { name: role, exact: true }).click();
  }
  await page.locator(workspace).waitFor();
}

function visualIdentity(page) {
  return page.evaluate(() => {
    const studio = document.querySelector('.editorial-studio');
    const header = studio.querySelector('.studio-header');
    const logo = header.querySelector('.brand-ama');
    const toggle = header.querySelector('.theme-toggle');
    const wall = getComputedStyle(studio, '::before');
    return [wall.position, wall.backgroundImage, getComputedStyle(header).backgroundColor,
      getComputedStyle(logo).fontFamily, getComputedStyle(logo).fontSize,
      getComputedStyle(toggle).borderRadius, toggle.querySelectorAll('svg').length];
  });
}

async function capture(page, view, theme, width, height) {
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth >
    document.documentElement.clientWidth), false);
  if (!pictures) return;
  await page.screenshot({ fullPage: width === 1440,
    path: `docs/design/screens/DS-p35-instructor.${view}.${theme}.${width}x${height}.png` });
}

try {
  const [teacher, otherTeacher, member, secondMember, manager, room, otherRoom] = await Promise.all([
    makeAccount('INSTRUCTOR', 'instructor', ['MEMBER']),
    makeAccount('INSTRUCTOR', 'other-instructor'),
    makeAccount('MEMBER', 'member'),
    makeAccount('MEMBER', 'second-member'),
    makeAccount('MANAGER', 'manager'),
    db.room.create({ data: { name: 'Sala Reformer' } }),
    db.room.create({ data: { name: 'Sală izolată' } }),
  ]);
  const [service, privateService] = await Promise.all([
    db.service.create({ data: { name: 'Reformer Pilates grup', type: 'GROUP', durationMinutes: 50 } }),
    db.service.create({ data: { name: 'Clasă alt instructor', type: 'INDIVIDUAL', durationMinutes: 50 } }),
  ]);
  await db.noShowSettings.update({ where: { id: 1 }, data: { attendanceStartsAt: at(-1500) } });
  const createClass = (offset, instructor, location, offering, cancelledAt) =>
    db.classOccurrence.create({ data: {
      serviceId: offering.id, instructorId: instructor.id, roomId: location.id, capacity: 4,
      durationMinutes: 50, startsAt: at(offset), endsAt: at(offset + 50), cancelledAt,
    } });
  const [ended, , , foreign] = await Promise.all([
    createClass(-80, teacher, room, service),
    createClass(-10, teacher, room, service),
    createClass(60, teacher, room, service, at(-5)),
    createClass(90, otherTeacher, otherRoom, privateService),
  ]);
  const reserve = account => db.reservation.create({ data: {
    occurrenceId: ended.id, memberId: account.id, createdById: account.id, operationKey: randomUUID(), createdAt: at(-120),
  } });
  const [present] = await Promise.all([reserve(member), reserve(secondMember)]);
  await db.attendanceEvent.create({ data: {
    reservationId: present.id, operatorId: manager.id, source: 'SCAN', status: 'PRESENT',
    operationKey: randomUUID(), recordedAt: at(-79),
  } });
  await db.instructorPayRate.create({ data: {
    instructorId: teacher.id, operatorId: manager.id, operationKey: randomUUID(),
    effectiveFrom: new Date(addDays(localDate(), -1)), recordedAt: at(-200), mode: 'PARTICIPANT',
    rate: '30.00', lateCancellationMinutes: 1440, lateCancellationCompensation: '20.00', demonstration: true,
  } });
  server = createApp({ db, origin, authSecret: randomBytes(32).toString('hex') }).listen(34144, '127.0.0.1');
  await once(server, 'listening');
  browser = await chromium.launch();
  if (pictures) mkdirSync('docs/design/screens', { recursive: true });

  for (const [width, height] of [[320, 720], [390, 844], [1440, 900]]) {
    for (const theme of ['light', 'dark']) {
      const context = await browser.newContext({ viewport: { width, height }, colorScheme: theme });
      const page = await context.newPage();
      const pageErrors = [];
      page.on('pageerror', error => pageErrors.push(error.message));
      await login(page, teacher, 'Instructor', '.instructor');
      const opened = page.getByRole('button', { name: /Terminată|Prezențe închise/ });
      await opened.click();
      await page.getByText('Prezent', { exact: true }).waitFor();
      assert.equal(await page.getByText('Clasă alt instructor').count(), 0);
      assert.equal(await page.getByText('Nume indisponibil', { exact: true }).count(), 2);
      assert.equal(await page.getByText(member.email, { exact: true }).count(), 0);
      assert.equal((await context.request.get(origin + '/api/classes/' + foreign.id + '/attendance')).status(), 403);
      await page.evaluate(() => window.scrollTo(0, 0));
      await capture(page, 'agenda', theme, width, height);
      await page.locator('#class-detail').evaluate(panel => panel.scrollIntoView({ block: 'start' }));
      await capture(page, 'detaliu', theme, width, height);

      if (width === 320 && theme === 'light') {
        await page.getByRole('button', { name: /În desfășurare/ }).click();
        assert.equal(await page.getByRole('button', { name: 'Închide prezențele' }).count(), 0);
        await page.getByRole('button', { name: /Anulată/ }).click();
        await page.getByText('Clasa a fost anulată.').waitFor();
        await opened.click();
        await page.getByRole('button', { name: 'Închide prezențele' }).click();
        const dialog = page.getByRole('dialog');
        await dialog.waitFor();
        await capture(page, 'confirmare', theme, width, height);
        await page.keyboard.press('Escape');
        await dialog.waitFor({ state: 'hidden' });
        await page.waitForFunction(() => document.activeElement?.textContent === 'Închide prezențele');
        await page.getByRole('button', { name: 'Închide prezențele' }).click();
        await page.getByRole('button', { name: 'Confirmă închiderea' }).click();
        await page.getByText('Neprezentat', { exact: true }).waitFor();
        assert.equal(await db.classAttendanceClosure.count({ where: { occurrenceId: ended.id } }), 1);

        await page.getByRole('button', { name: 'Săptămâna următoare' }).click();
        await page.getByText('Nu ai clase programate în această săptămână.').waitFor();
        await page.getByRole('button', { name: 'Astăzi' }).click();
        await opened.waitFor();
      }

      await page.getByRole('link', { name: 'Remunerație' }).click();
      await page.getByRole('heading', { name: 'Remunerația mea' }).waitFor();
      await page.locator('.instructor-total').getByText(/50,00/).waitFor();
      await page.getByText('Tarif demonstrativ').first().waitFor();
      assert.equal(await page.getByText('Tarif demonstrativ').count(), 2);
      await capture(page, 'raport', theme, width, height);
      await page.getByLabel('Luna raportului').fill('2040-04');
      await page.getByText('Nu există clase închise sau anulate în raportul acestei luni.').waitFor();

      if (width === 1440) {
        const instructorIdentity = await visualIdentity(page);
        for (const [account, role, selector] of [
          [member, 'Membru', '.editorial-studio'],
          [manager, 'Manager', '.manager-editorial'],
        ]) {
          await login(page, account, role, selector);
          assert.deepEqual(await visualIdentity(page), instructorIdentity, role + ' · elemente editoriale comune');
        }
      }
      assert.deepEqual(pageErrors, []);
      await context.close();
      console.log(`INSTRUCTOR ${width}x${height} ${theme} OK`);
    }
  }

  const context = await browser.newContext();
  const page = await context.newPage();
  await login(page, teacher, 'Instructor', '.instructor');
  await page.route('**/api/classes?*', route => route.fulfill({ status: 500, json: {} }));
  await page.getByRole('button', { name: 'Săptămâna anterioară' }).click();
  await page.getByText('Programul nu a putut fi încărcat.', { exact: true }).waitFor();
  await page.unroute('**/api/classes?*');
  await page.getByRole('button', { name: 'Încearcă din nou' }).click();
  await page.getByText('Nu ai clase programate în această săptămână.').waitFor();
  await page.getByRole('link', { name: 'Remunerație' }).click();
  await page.getByRole('heading', { name: 'Remunerația mea' }).waitFor();
  const reportRoute = '**/api/reports/instructor-pay?*';
  const baseLine = { occurrenceId: ended.id, startsAt: ended.startsAt, durationMinutes: 50,
    participants: 0, mode: 'PARTICIPANT', demonstration: false };
  let release;
  const delayed = new Promise(resolve => { release = resolve; });
  let oldResponse;
  await page.route(reportRoute, route => {
    const month = new URL(route.request().url()).searchParams.get('month');
    const instructors = [{ currency: 'RON', total: '0.00', classes: [{ ...baseLine, kind: 'HELD', amount: '0.00' }] }];
    if (month === '2040-01') {
      oldResponse = delayed.then(() => route.fulfill({ json: { instructors } }));
      return oldResponse.catch(() => {});
    }
    if (month === '2040-02') {
      instructors[0].total = null;
      instructors[0].classes = [
        { ...baseLine, kind: 'RATE_MISSING', amount: null },
        { ...baseLine, occurrenceId: foreign.id, kind: 'FULL_TIME', amount: null },
      ];
    }
    return route.fulfill({ json: { instructors } });
  });
  const monthInput = page.getByLabel('Luna raportului');
  await monthInput.fill('2040-01');
  await page.getByText('Se încarcă raportul…').waitFor();
  await monthInput.fill('2040-02');
  await page.getByText('Total indisponibil').waitFor();
  await page.getByText('Tarif indisponibil').waitFor();
  await page.getByText('Normă întreagă').waitFor();
  release();
  await oldResponse?.catch(() => {});
  assert.equal(await page.getByText('Total indisponibil').isVisible(), true);
  await monthInput.fill('2040-03');
  await page.locator('.instructor-total').getByText(/0,00/).waitFor();
  await page.unroute(reportRoute);
  await page.locator('.account-menu summary').click();
  await page.getByRole('button', { name: 'Schimbă rolul' }).click();
  await page.getByRole('button', { name: 'Membru', exact: true }).click();
  await page.getByRole('heading', { name: 'Un moment pentru tine.' }).waitFor();
  assert.equal(await page.locator('.instructor').count(), 0);
  assert.equal((await context.request.get(origin + '/api/reports/instructor-pay')).status(), 403);
  await context.close();
  console.log('INSTRUCTOR izolare, reîncercare și schimbare de rol OK');
} finally {
  await browser?.close();
  if (server) await new Promise(resolve => server.close(resolve));
  try {
    await db.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
  } finally {
    await db.$disconnect();
  }
}
