/* global document, window, StorageEvent */
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import express from 'express';
import { once } from 'node:events';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { createApp } from '../server/app.js';
import { hashPassword } from '../server/credentials.js';
import { activateSubscription, studioDate } from '../server/subscriptions.js';
import { addDays } from '../src/studio/http.js';
import { runWaitlistJob } from '../server/waitlist.js';
import { seedAcademicCatalog } from './seed-academic-catalog.js';
import { seedCatalog } from './seed-catalog.js';
import { migrateTestDatabase } from '../test/migrate.js';

const npmBin = process.env.PATH.split(':').find(path => path.includes('/_npx/') && path.endsWith('/node_modules/.bin'));
const requireLocal = createRequire(import.meta.url);
const { chromium } = (() => {
  try { return requireLocal('playwright'); }
  catch (error) {
    if (!npmBin || error.code !== 'MODULE_NOT_FOUND') throw error;
    return createRequire(npmBin + '/_studio-check.cjs')('playwright');
  }
})();
const port = 34136;
const origin = `http://localhost:${port}`;
const schema = 'studio_ui_' + randomUUID().replaceAll('-', '');
const connectionString = migrateTestDatabase(schema);
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString,
  options: `-c timezone=UTC -c search_path=${schema}` }, { schema }) });
const password = randomBytes(24).toString('base64url');
const suffix = randomUUID();
const users = {
  manager: { email: 'manager@example.test', password },
  member: { email: 'member@example.test', password },
  second: { email: 'second-member@example.test', password },
  instructor: { email: 'instructor@example.test', password },
  instructor2: { email: 'instructor2@example.test', password },
};
let server, browser, mockServer;

try {
  await db.$transaction(seedCatalog);
  await db.$transaction(seedAcademicCatalog);
  const service = await db.service.findFirstOrThrow({ where: { type: 'GROUP' } });
  const plan = await db.subscriptionPlan.findFirstOrThrow({ where: {
    type: 'PACKAGE', sessionLimit: 4, service: { type: 'GROUP' },
  } });
  for (const [label, role] of [['manager', 'MANAGER'], ['member', 'MEMBER'], ['second', 'MEMBER'],
    ['instructor', 'INSTRUCTOR'], ['instructor2', 'INSTRUCTOR']]) {
    await db.account.create({ data: { email: users[label].email, passwordHash: await hashPassword(password),
      roles: { create: [{ role }] } } });
  }
  const member = await db.account.findUniqueOrThrow({ where: { email: users.member.email } });
  const second = await db.account.findUniqueOrThrow({ where: { email: users.second.email } });
  const instructor = await db.account.findUniqueOrThrow({ where: { email: users.instructor.email } });
  const instructor2 = await db.account.findUniqueOrThrow({ where: { email: users.instructor2.email } });
  const room = await db.room.create({ data: { name: `Studio ${suffix.slice(0, 6)}` } });
  await activateSubscription(db, member.id, plan.id, new Date());
  const secondGrant = await activateSubscription(db, second.id, plan.id, new Date());

  server = createApp({ db, origin, authSecret: randomBytes(32).toString('hex') }).listen(port, '127.0.0.1');
  await once(server, 'listening');
  browser = await chromium.launch();
  const context = await browser.newContext({ colorScheme: 'light', viewport: { width: 1440, height: 900 } });
  context.setDefaultTimeout(10000);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('requestfailed', request => {
    if (request.failure()?.errorText !== 'net::ERR_ABORTED') {
      errors.push(`${request.url()}: ${request.failure()?.errorText}`);
    }
  });
  const heading = name => page.getByRole('heading', { name, exact: true }).waitFor();
  const click = name => page.getByRole('button', { name, exact: true }).click();
  const login = async user => {
    await page.goto(origin + '/login');
    await page.locator('#email').fill(user.email);
    await page.locator('#password').fill(user.password);
    const responsePromise = page.waitForResponse(response => response.url().endsWith('/api/login'));
    await click('Autentificare');
    const response = await responsePromise;
    if (!response.ok()) throw new Error(`Login API ${response.status()}: ${await response.text()}`);
    const expected = user === users.manager ? 'Manager' : 'Membru';
    try {
      await page.waitForFunction(role => [role, 'Un moment pentru tine.', 'Orarul studioului', 'Alege rolul de acces']
        .includes(document.querySelector('#title')?.textContent), expected, { timeout: 4000 });
    } catch {
      const text = await page.locator('body').innerText();
      const cookies = await context.cookies(origin);
      throw new Error(`Expected ${expected}; URL ${page.url()}; page: ${text}; cookies: ${cookies.map(cookie => cookie.name).join(', ')}; errors: ${errors.join(' | ')}`);
    }
    const chooser = page.getByRole('heading', { name: 'Alege rolul de acces', exact: true });
    if (await chooser.isVisible().catch(() => false)) await click(expected);
    const title = await page.locator('.account-menu summary').innerText();
    if (title.replace(/\s*⌄$/, '') !== expected) {
      const cookies = await context.cookies(origin);
      throw new Error(`Expected ${expected}, found ${title}; cookies: ${cookies.map(cookie => cookie.name).join(', ')}`);
    }
    await heading(expected === 'Membru' ? 'Un moment pentru tine.' : 'Orarul studioului');
    if (user === users.member) {
      await page.locator('.member-class-card').first().waitFor();
      await heading('Abonamentele mele');
    }
  };
  const logout = async () => {
    if (await page.getByRole('dialog').isVisible()) await page.keyboard.press('Escape');
    const account = page.locator('.account-menu summary');
    if (await account.isVisible()) await account.click();
    await click('Deconectare');
    await heading('Bine ai revenit!');
  };

  const date = studioDate(new Date(Date.now() + 86400000));
  if (!process.env.P35_MEMBER_ONLY) {
    await login(users.manager);
    await heading('Orarul studioului');
    await heading('Calendarul claselor');
    await click('Adaugă clasă');
    await page.getByLabel('Sală').selectOption(room.id);
    await page.getByLabel('Instructor').selectOption(instructor.id);
    await page.getByLabel('Serviciu').selectOption(service.id);
    await page.locator('input[type="date"]').fill(date);
    await page.locator('input[type="time"]').fill('18:00');
    await page.locator('input[type="number"]').nth(0).fill('50');
    await page.locator('input[type="number"]').nth(1).fill('1');
    await click('Creează clasa');
    const classCard = page.getByRole('button', { name: new RegExp(service.name) }).filter({ visible: true });
    await classCard.waitFor();
    await classCard.click();
    await page.getByRole('dialog').getByText('0/1 rezervări confirmate', { exact: true }).waitFor();
    await click('Editează clasa');
    await page.getByLabel('Instructor').selectOption(instructor2.id);
    await page.getByLabel('Ora de început').fill('18:15');
    await click('Salvează modificările');
    await page.getByText('Clasa a fost actualizată.').waitFor();

    await click('Adaugă clasă');
    await page.getByLabel('Sală').selectOption(room.id);
    await page.getByLabel('Instructor').selectOption(instructor.id);
    await page.getByLabel('Serviciu').selectOption(service.id);
    await page.locator('input[type="date"]').fill(date);
    await page.getByLabel('Ora de început').fill('19:15');
    await page.getByLabel('Durata în minute').fill('50');
    await page.getByLabel('Capacitate').fill('2');
    await page.getByLabel('Repetă săptămânal').check();
    await page.getByLabel('Repetă până la').fill(addDays(date, 7));
    await click('Creează seria');
    await page.getByText('Seria săptămânală a fost creată.').waitFor();
    await page.getByRole('button', { name: new RegExp(`${service.name}, 19:15`) }).first().click();
    await click('Editează seria');
    await page.getByLabel('Capacitate').fill('3');
    await click('Salvează modificările');
    await page.getByText(/Seria a fost actualizată/).waitFor();

    await click('Blochează interval');
    await page.getByLabel('Resursă').selectOption(`instructor:${instructor.id}`);
    await page.getByLabel('Data').fill(date);
    await page.getByLabel('Ora de început').fill('20:30');
    await page.getByLabel('Durata în minute').fill('60');
    await click('Blochează intervalul');
    await page.getByText('Intervalul indisponibil a fost înregistrat.').waitFor();
    await page.reload();
    await page.locator('.weekly .schedule-event.blocked').getByText('Interval blocat').waitFor();
    await page.getByRole('button', { name: new RegExp(`${service.name}, 19:15`) }).first().click();
    await click('Anulează clasa');
    await page.getByRole('dialog').waitFor();
    await page.getByText(/restituie creditele active indiferent de prag/).waitFor();
    await click('Confirmă anularea');
    await page.getByText('Serverul a confirmat anularea clasei.').waitFor();

    const created = await db.classOccurrence.findFirstOrThrow({ where: { roomId: room.id }, orderBy: { startsAt: 'desc' } });
    await logout();
    await login(users.member);
    await heading('Un moment pentru tine.');
    await heading('Programul claselor');
    await page.getByRole('button', { name: new RegExp(service.name) }).first().click();
    await click('Rezervă clasa');
    try {
      await page.getByText(/Rezervarea a fost confirmată/).waitFor();
    } catch {
      throw new Error(`Member reservation failed: ${await page.locator('body').innerText()}; page errors: ${errors.join(' | ')}`);
    }
    await page.getByText('Rezervată').waitFor();
    await page.getByRole('button', { name: 'Anulează rezervarea', exact: true }).waitFor();
    await logout();

    await login(users.manager);
    await heading('Orarul studioului');
    await page.getByRole('button', { name: new RegExp(service.name) }).first().click();
    await page.getByText(users.member.email, { exact: true }).waitFor();
    await logout();

    await login(users.second);
    await page.getByText('Complet ocupată', { exact: true }).waitFor();
    await page.getByRole('button', { name: /^Înscrie-te pe listă ·/ }).first().click();
    await click('Înscrie-te pe listă');
    await page.getByText('Te-ai înscris pe lista de așteptare.').waitFor();
    await page.getByText('În așteptare', { exact: true }).waitFor();
    await logout();

    await login(users.member);
    await heading('Un moment pentru tine.');
    await page.getByRole('button', { name: 'Anulează rezervarea', exact: true }).click();
    await page.getByRole('dialog').waitFor();
    await page.keyboard.press('Shift+Tab');
    assert.equal(await page.evaluate(() => document.activeElement?.textContent.trim()), 'Confirmă anularea');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Închide dialogul');
    await click('Confirmă anularea');
    await page.getByText(/Rezervarea a fost anulată/).waitFor();
    assert.equal(await db.classOccurrence.count({ where: { id: created.id } }), 1);
    await logout();

    assert.equal(await runWaitlistJob(db), 1);
    await login(users.second);
    await page.getByText('Loc oferit', { exact: true }).waitFor();
    await page.locator('#asteptare').getByRole('button', { name: 'Confirmă oferta', exact: true }).click();
    await page.getByRole('radio', { name: 'Alege manual abonamentul' }).check();
    await page.locator('input[name="subscription"][value="' + secondGrant.id + '"]').check();
    await page.getByRole('dialog').getByRole('button', { name: 'Confirmă oferta', exact: true }).click();
    await page.getByText(/Rezervarea a fost confirmată/).waitFor();
    await page.locator('#rezervari').getByText('✓ Confirmată', { exact: true }).waitFor();
    await logout();

    await login(users.manager);
    await heading('Orarul studioului');
    await page.getByRole('button', { name: new RegExp(service.name) }).first().click();
    await page.getByText(users.second.email, { exact: true }).waitFor();

    mkdirSync('.local-test/screens', { recursive: true });
    for (const [width, height] of [[320, 720], [1440, 900]]) {
      await page.setViewportSize({ width, height });
      for (const theme of ['light', 'dark']) {
        await page.emulateMedia({ colorScheme: theme });
        await page.evaluate(value => { localStorage.setItem('ama-pilates-theme', value); }, theme);
        await page.reload();
        await heading('Orarul studioului');
        if (width <= 768) {
          const label = new Intl.DateTimeFormat('ro-RO', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' })
            .format(new Date(date + 'T12:00:00Z'));
          await page.getByRole('button', { name: label, exact: true }).click();
        }
        await page.getByRole('button', { name: new RegExp(service.name) }).filter({ visible: true }).first().waitFor();
        const screenWidth = await page.evaluate(() => document.documentElement.scrollWidth);
        assert.equal(screenWidth, width, `manager horizontal overflow at ${width}x${height} ${theme}`);
        assert.equal(await page.locator('html').getAttribute('data-theme'), theme);
        await page.screenshot({ animations: 'disabled',
          path: `.local-test/screens/DS-p35-manager-schedule.${theme}.${width}x${height}.png` });
        await logout();
        await login(users.member);
        await heading('Programul claselor');
        const memberWidth = await page.evaluate(() => document.documentElement.scrollWidth);
        if (memberWidth > width) {
          const overflowing = await page.locator('.editorial-studio *').evaluateAll(elements => elements
            .filter(element => element.getBoundingClientRect().right > document.documentElement.clientWidth + 1)
            .slice(0, 12).map(element => element.tagName + '.' + element.getAttribute('class')));
          assert.equal(memberWidth, width, `member horizontal overflow at ${width}x${height} ${theme}: ${overflowing.join(', ')}`);
        }
        await page.screenshot({ animations: 'disabled',
          path: `.local-test/screens/DS-p35-member-booking.${theme}.${width}x${height}.png` });
        await logout();
        await login(users.manager);
        await heading('Calendarul claselor');
      }
    }
  } else {
    await login(users.manager);
  }

  const manager = await db.account.findUniqueOrThrow({ where: { email: users.manager.email } });
  const unlimited = await db.subscriptionPlan.findFirstOrThrow({ where: { type: 'UNLIMITED', serviceId: service.id } });
  const packageGrant = await db.subscription.findFirstOrThrow({ where: { accountId: member.id, planId: plan.id } });
  await activateSubscription(db, member.id, unlimited.id, new Date());
  await db.financialEntry.create({ data: { subscriptionId: packageGrant.id, operationKey: randomUUID(),
    kind: 'COLLECTION', operatorId: manager.id, amount: plan.price, currency: plan.currency, occurredAt: new Date() } });
  const csrf = await (await context.request.get(origin + '/api/csrf')).json();
  for (const time of ['08:00', '10:00', '16:00']) {
    const response = await context.request.post(origin + '/api/classes', {
      headers: { origin, 'X-CSRF-Token': csrf.token },
      data: { roomId: room.id, instructorId: instructor.id, serviceId: service.id, date, time, durationMinutes: 50, capacity: 4 },
    });
    assert.equal(response.status(), 201);
  }
  await logout();
  await login(users.member);

  await page.getByText('2 abonamente active', { exact: true }).waitFor();
  await page.locator('#abonamente progress').waitFor();
  assert.equal(await page.locator('#abonamente progress').count(), 1);
  const eight = page.getByRole('button', { name: /Rezervă clasa · .* · 08:00/ });
  await eight.click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('radio', { name: /Alege automat abonamentul/ }).waitFor();
  assert.equal(await dialog.getByRole('radio', { name: /Alege automat abonamentul/ }).isChecked(), true);
  await dialog.getByRole('radio', { name: 'Alege manual abonamentul' }).check();
  assert.equal(await dialog.locator('input[name="subscription"]').count(), 2);
  await dialog.getByRole('radio', { name: /Ședință punctuală/ }).check();
  await dialog.getByText(/se confirmă după plata integrală/).waitFor();
  await dialog.getByRole('button', { name: 'Trimite cererea' }).click();
  await page.locator('#rezervari').getByText('◷ În așteptarea plății', { exact: true }).waitFor();

  const ten = page.getByRole('button', { name: /Rezervă clasa · .* · 10:00/ });
  await ten.click();
  await dialog.getByRole('radio', { name: 'Alege manual abonamentul' }).check();
  await dialog.locator('input[name="subscription"][value="' + packageGrant.id + '"]').check();
  await dialog.getByRole('button', { name: 'Rezervă clasa' }).click();
  await page.locator('#rezervari').getByText('✓ Confirmată', { exact: true }).waitFor();
  await page.reload();
  await page.locator('#abonamente progress[value="3"][max="4"]').waitFor();

  await page.locator('#documente summary').click();
  const documentLink = page.getByRole('link', { name: /Descarcă PDF · Încasare abonament/ });
  await documentLink.waitFor();
  const pdf = await context.request.get(new URL(await documentLink.getAttribute('href'), origin).href);
  assert.equal(pdf.status(), 200);
  assert.match(pdf.headers()['content-type'], /^application\/pdf/);
  await page.locator('#documente summary').click();
  await page.getByRole('button', { name: 'Generează codul QR' }).click();
  const qr = page.getByRole('img', { name: 'Cod QR pentru recepție' });
  await qr.waitFor();
  const original = await qr.getAttribute('src');
  assert.equal(original.startsWith('data:image/png;base64,'), true);
  await page.clock.setSystemTime(Date.now() + 61000);
  await page.getByText('Codul a expirat.', { exact: true }).waitFor();
  await page.clock.setSystemTime(Date.now());
  await page.getByRole('button', { name: 'Generează un cod nou' }).click();
  await qr.waitFor();
  assert.equal((await qr.getAttribute('src')) !== original, true);
  await page.clock.setSystemTime(Date.now() + 61000);
  await qr.waitFor({ state: 'hidden' });
  await page.clock.setSystemTime(Date.now());

  const calendarRoute = '**/api/classes?*';
  let releaseCalendar;
  const calendarGate = new Promise(resolve => { releaseCalendar = resolve; });
  await page.route(calendarRoute, async route => {
    await calendarGate;
    await route.fulfill({ status: 503, json: { code: 'UNAVAILABLE' } });
  }, { times: 1 });
  await page.getByRole('button', { name: 'Săptămâna următoare' }).click();
  await page.locator('#program').getByRole('status', { name: '' }).filter({ hasText: 'Se încarcă' }).waitFor();
  releaseCalendar();
  await page.locator('#program').getByRole('alert').waitFor();
  await page.locator('#program').getByRole('button', { name: 'Încearcă din nou' }).click();
  await page.getByRole('button', { name: 'Săptămâna următoare' }).click();
  await page.getByText('Nu sunt clase programate în această zi.', { exact: false }).waitFor();
  await page.getByRole('button', { name: 'Săptămâna anterioară' }).click();
  await page.getByRole('button', { name: 'Săptămâna anterioară' }).click();
  await page.locator('.member-class-card').first().waitFor();

  const mockApp = express().use(express.static('docs/design'));
  mockServer = mockApp.listen(34137, '127.0.0.1');
  await once(mockServer, 'listening');
  const mock = await context.newPage();
  const reference = 'http://localhost:34137/mocks/DS-p35-member-editorial-final.html';
  const root = process.env.P35_MEMBER_SCREEN_DIR || '.local-test/screens/comparative';
  mkdirSync(root, { recursive: true });

  for (const [width, height] of [[320, 720], [390, 844], [1440, 900]]) {
    for (const theme of ['light', 'dark']) {
      const suffix = `${theme}.${width}x${height}`;
      for (const target of [page, mock]) {
        await target.setViewportSize({ width, height });
        await target.emulateMedia({ colorScheme: theme });
      }
      await mock.goto(reference);
      await page.evaluate(value => {
        localStorage.setItem('ama-pilates-theme', value);
        window.dispatchEvent(new StorageEvent('storage', { key: 'ama-pilates-theme', newValue: value }));
      }, theme);
      await page.locator(`html[data-theme="${theme}"]`).waitFor({ state: 'attached' });
      await mock.locator(`html[data-theme="${theme}"]`).waitFor({ state: 'attached' });
      for (const [target, version] of [[page, 'react'], [mock, 'macheta']]) {
        await target.bringToFront();
        await target.evaluate(() => document.fonts.ready);
        await target.evaluate(() => window.scrollTo(0, 0));
        const viewport = await target.evaluate(() => document.documentElement.scrollWidth);
        assert.equal(viewport, width, `${version} ${suffix} horizontal overflow`);
        const capture = view => target.screenshot({ animations: 'disabled', path: `${root}/${version}.${view}.${suffix}.png`,
          ...(version === 'react' ? { mask: [qr] } : {}) });
        await capture('introducere');
        for (const [view, selector] of [['program', '#program'], ['rezervari', '#rezervari'],
          ['asteptare', '#asteptare'], ['abonamente', '#abonamente'], ['card', '#card']]) {
          await target.locator(selector).evaluate(element => element.scrollIntoView({ block: 'start', behavior: 'instant' }));
          const nav = target.locator('.studio-nav');
          if (width <= 390) {
            const box = await nav.boundingBox();
            assert.ok(box && box.y + box.height <= height + 1 && box.y > height * 0.8, 'fixed mobile nav');
          }
          await capture(view);
        }
        const reserve = version === 'react' ? target.getByRole('button', { name: /Rezervă clasa · .* · 16:00/ })
          : target.locator('[data-action="book"]').first();
        await reserve.click();
        await target.getByRole('dialog').getByRole('radio', { name: /Alege automat/ }).waitFor();
        await capture('dialog');
        await target.keyboard.press('Escape');
        await target.getByRole('dialog').waitFor({ state: 'hidden' });
      }
    }
  }
  await mock.close();
  assert.deepEqual(errors, []);
  console.log('PASS member editorial: subscription choices, pending payment, refreshed credits, PDF, QR, API loading/error/empty states, and side-by-side Chromium screenshots');
  if (!process.env.P35_MEMBER_ONLY) console.log('PASS studio calendar, edits, blocks and cancellation; member booking, waitlist, offer and cancellation');
} finally {
  await browser?.close();
  if (mockServer) await new Promise(resolveClose => mockServer.close(resolveClose));
  if (server) await new Promise(resolveServer => server.close(resolveServer));
  await db.$disconnect();
  const admin = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
  try { await admin.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`); }
  finally { await admin.$disconnect(); }
}
