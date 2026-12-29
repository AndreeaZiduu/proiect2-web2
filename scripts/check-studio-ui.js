/* global document */
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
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
let server, browser;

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
      await page.waitForFunction(role => [role, 'Un moment pentru tine.', 'Alege rolul de acces']
        .includes(document.querySelector('#title')?.textContent), expected, { timeout: 4000 });
    } catch {
      const text = await page.locator('body').innerText();
      const cookies = await context.cookies(origin);
      throw new Error(`Expected ${expected}; URL ${page.url()}; page: ${text}; cookies: ${cookies.map(cookie => cookie.name).join(', ')}; errors: ${errors.join(' | ')}`);
    }
    const chooser = page.getByRole('heading', { name: 'Alege rolul de acces', exact: true });
    if (await chooser.isVisible().catch(() => false)) await click(expected);
    const title = await page.locator(expected === 'Membru' ? '.account-menu summary' : '#title').innerText();
    if (title.replace(/\s*⌄$/, '') !== expected) {
      const cookies = await context.cookies(origin);
      throw new Error(`Expected ${expected}, found ${title}; cookies: ${cookies.map(cookie => cookie.name).join(', ')}`);
    }
    await heading(expected === 'Membru' ? 'Un moment pentru tine.' : expected);
    if (user === users.member) {
      await page.locator('.class-card').first().waitFor();
      await heading('Abonamentele mele');
    }
  };
  const logout = async () => {
    const account = page.locator('.account-menu summary');
    if (await account.isVisible()) await account.click();
    await click('Deconectare');
    await heading('Bine ai revenit!');
  };

  await login(users.manager);
  await heading('Manager');
  await heading('Orarul claselor');
  await click('Adaugă clasă');
  await page.getByLabel('Sală').selectOption(room.id);
  await page.getByLabel('Instructor').selectOption(instructor.id);
  await page.getByLabel('Serviciu').selectOption(service.id);
  const date = studioDate(new Date(Date.now() + 86400000));
  await page.locator('input[type="date"]').fill(date);
  await page.locator('input[type="time"]').fill('18:00');
  await page.locator('input[type="number"]').nth(0).fill('50');
  await page.locator('input[type="number"]').nth(1).fill('1');
  await click('Creează clasa');
  const classCard = page.getByRole('button', { name: new RegExp(service.name) });
  await classCard.waitFor();
  await classCard.click();
  await page.getByText('0/1 rezervări confirmate').first().waitFor();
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
  await heading('Manager');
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
  await heading('Manager');
  await page.getByRole('button', { name: new RegExp(service.name) }).first().click();
  await page.getByText(users.second.email, { exact: true }).waitFor();

  mkdirSync('.local-test/screens', { recursive: true });
  for (const [width, height] of [[320, 720], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    for (const theme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme: theme });
      await page.evaluate(value => { localStorage.setItem('ama-pilates-theme', value); }, theme);
      await page.reload();
      await heading('Manager');
      await page.getByRole('button', { name: new RegExp(service.name) }).first().waitFor();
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
      await heading('Orarul claselor');
    }
  }
  assert.deepEqual(errors, []);
  console.log('PASS manager class/series edits, instructor change, block and cancellation; member reservation, waitlist, offer, manual subscription and cancellation; light/dark 320x720 and 1440x900');
} finally {
  await browser?.close();
  if (server) await new Promise(resolveServer => server.close(resolveServer));
  await db.$disconnect();
  const admin = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
  try { await admin.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`); }
  finally { await admin.$disconnect(); }
}
