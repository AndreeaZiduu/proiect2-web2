/* global document */
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { createApp } from '../server/app.js';
import { hashPassword } from '../server/credentials.js';
import { migrateTestDatabase } from '../test/migrate.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const schema = 'p35_staff_ui_' + randomUUID().replaceAll('-', '');
const connectionString = migrateTestDatabase(schema);
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString,
  options: '-c timezone=UTC -c search_path=' + schema }, { schema }) });
const port = 34357;
const origin = 'http://localhost:' + port;
const password = randomBytes(18).toString('base64url');
const safeEmail = label => label + '@example.test';
const allowed = new Set();
const messages = [];
const mail = { demoMode: true, available: true, allows: email => allowed.has(email),
  async send(message) {
    assert.ok(allowed.has(message.to));
    messages.push(message);
    return true;
  },
};

const button = (page, name) => page.getByRole('button', { name, exact: true });
const link = (page, name) => page.getByRole('link', { name, exact: true });
const heading = (page, name) => page.getByRole('heading', { name, exact: true }).waitFor();
const field = (page, name) => page.getByLabel(name, { exact: true });
const pictures = process.argv.includes('--screenshots');
const reviewPictures = process.argv.includes('--review-screenshots');
const reviewViews = ['accept-invitation.login-cont-nou', 'manager-staff.retrimitere', 'manager-staff.revocare'];

async function login(page, email) {
  await page.goto(origin + '/login');
  await field(page, 'E-mail').fill(email);
  await page.locator('#password').fill(password);
  const completed = page.waitForResponse(item => item.url().endsWith('/api/login'));
  await button(page, 'Autentificare').click();
  assert.equal((await completed).status(), 200);
}

async function capture(page, view, theme, width, height) {
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true, view);
  assert.equal(await page.locator('.state-gallery').count(), 0, 'review-only UI must not ship');
  if (pictures || reviewPictures && reviewViews.includes(view)) await page.screenshot({
    path: `docs/design/screens/DS-p35-${view}.react.${theme}.${width}x${height}.png`,
  });
}

function message(email, subject) {
  const match = messages.findLast(item => item.to === email && item.subject.startsWith(subject));
  assert.ok(match, 'Expected one captured link from the simulated transport');
  return match.link;
}

let browser, server;
try {
  const hash = await hashPassword(password);
  server = createApp({ db, origin, authSecret: randomBytes(32).toString('hex'), mail, trustProxy: 1 }).listen(port, '127.0.0.1');
  await once(server, 'listening');
  browser = await chromium.launch();
  const service = await db.service.create({ data: { name: 'Pilates de test', type: 'GROUP', durationMinutes: 50 } });
  const room = await db.room.create({ data: { name: 'Sala de test' } });
  let client = 0;
  for (const [width, height] of [[320, 720], [1440, 900]]) {
    for (const theme of ['light', 'dark']) {
      const prefix = 'demo-' + width + '-' + theme;
      const manager = safeEmail(prefix + '-manager'), newcomer = safeEmail(prefix + '-nou'), member = safeEmail(prefix + '-membru');
      for (const email of [manager, newcomer, member]) allowed.add(email);
      const fixture = (label, role, firstName, enabled = true) => db.account.create({ data: {
        email: safeEmail(prefix + '-' + label), passwordHash: hash, firstName, lastName: 'Demo', enabled,
        roles: { create: { role } },
      } });
      await fixture('manager', 'MANAGER', 'Manager');
      await fixture('manager-doi', 'MANAGER', 'Al doilea manager');
      await fixture('receptie', 'RECEPTIONIST', 'Recepție', false);
      const instructor = await fixture('instructor', 'INSTRUCTOR', 'Instructor');
      const now = Date.now() + 86400000;
      await db.classOccurrence.createMany({ data: [0, 86400000].map(offset => ({
        instructorId: instructor.id, roomId: room.id, serviceId: service.id, capacity: 4, durationMinutes: 50,
        startsAt: new Date(now + offset), endsAt: new Date(now + offset + 50 * 60_000),
      })) });

      const context = await browser.newContext({ viewport: { width, height }, colorScheme: theme,
        extraHTTPHeaders: { 'X-Forwarded-For': '192.0.2.' + ++client },
      });
      await context.route('**/*', route => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.name));
      const shot = view => capture(page, view, theme, width, height);
      await page.goto(origin + '/login');
      await heading(page, 'Bine ai revenit!');
      await page.locator('.skip-link').focus();
      await page.keyboard.press('Tab');
      assert.equal(await page.locator('.theme-toggle').evaluate(node => node === document.activeElement), true);
      await page.locator('#title').focus();
      await shot('login-accounts');
      await link(page, 'Creează un cont nou').click();
      await heading(page, 'Înregistrare');
      await page.getByText('Mod demonstrativ.', { exact: false }).waitFor();
      await shot('register-demo');
      await field(page, 'Nume').fill('Demo');
      await field(page, 'Prenume').fill('Membru');
      await field(page, 'E-mail').fill(member);
      await page.locator('#password').fill(password);
      await page.locator('#confirmation').fill(password);
      await button(page, 'Creează contul').click();
      await heading(page, 'Verifică e-mailul');
      await shot('verify-email');
      const superseded = message(member, 'Confirmă adresa');
      await link(page, 'Retrimite linkul').click();
      await field(page, 'E-mail').fill(member);
      await button(page, 'Retrimite linkul').click();
      await heading(page, 'Verifică e-mailul');
      const verify = message(member, 'Confirmă adresa');
      assert.ok(verify.startsWith(origin + '/verify-email#'));
      await page.goto(superseded);
      await button(page, 'Confirmă adresa').click();
      await heading(page, 'Link indisponibil');
      await page.goto(verify);
      await heading(page, 'Confirmă adresa');
      await button(page, 'Confirmă adresa').click();
      await heading(page, 'Adresă confirmată');

      await page.goto(origin + '/forgot-password');
      await heading(page, 'Recuperează parola');
      await shot('forgot-password');
      await field(page, 'E-mail').fill(member);
      await button(page, 'Trimite linkul').click();
      await heading(page, 'Verifică e-mailul');
      const resetLink = message(member, 'Resetează parola');
      await page.goto(origin + '/reset-password#token=' + randomBytes(32).toString('hex'));
      await page.locator('#password').fill(password);
      await page.locator('#confirmation').fill(password);
      await button(page, 'Resetează parola').click();
      await heading(page, 'Link indisponibil');
      await page.goto(resetLink);
      await heading(page, 'Alege o parolă nouă');
      assert.equal(await page.locator('#password').inputValue(), '');
      await shot('reset-password');
      const replacement = randomBytes(18).toString('base64url');
      await page.locator('#password').fill(replacement);
      await page.locator('#confirmation').fill(replacement);
      await button(page, 'Resetează parola').click();
      await heading(page, 'Parolă resetată');

      await login(page, manager);
      await link(page, 'Studio').click();
      await link(page, 'Personal').click();
      await heading(page, 'Conturi de personal');
      await shot('manager-staff');
      const instructorRow = page.getByRole('listitem').filter({ hasText: instructor.email });
      await button(instructorRow, 'Gestionează contul ' + instructor.email).click();
      await page.getByText('Clase viitoare alocate acestui instructor: 2.', { exact: false }).waitFor();
      await page.keyboard.press('Escape');
      const self = page.getByRole('listitem').filter({ hasText: 'Contul tău' });
      await button(self, 'Gestionează contul ' + manager).click();
      await page.getByRole('dialog', { name: 'Îți dezactivezi contul?' }).waitFor();
      await shot('manager-staff.confirmare');
      await page.keyboard.press('Escape');
      await page.locator('.account-menu summary').click();
      await link(page, 'Profil').click();
      await heading(page, 'Datele contului');
      await shot('profile');
      await field(page, 'Prenume').fill('Manager nou');
      await button(page, 'Salvează datele').click();
      await page.getByText('Datele au fost salvate.').waitFor();
      await page.goto(origin + '/login#personal');
      await button(page, 'Invită personal').click();
      const invite = page.getByRole('dialog', { name: 'Invită personal' });
      await invite.getByLabel('E-mail').fill(newcomer);
      await invite.getByLabel('Rol profesional').selectOption('INSTRUCTOR');
      await invite.getByRole('button', { name: 'Trimite invitația' }).click();
      await heading(page, 'Invitații trimise');
      await page.getByText(newcomer, { exact: true }).waitFor();
      const invitationRow = page.getByRole('listitem').filter({ hasText: newcomer });
      for (const [action, title, view] of [
        ['Retrimite', 'Retrimiți invitația?', 'manager-staff.retrimitere'],
        ['Revocă', 'Revoci invitația?', 'manager-staff.revocare'],
      ]) {
        const opener = button(invitationRow, action + ' invitația pentru ' + newcomer + ', Instructor');
        await opener.press('Enter');
        const dialog = page.getByRole('dialog', { name: title });
        await dialog.getByText(newcomer + ' · Instructor', { exact: true }).waitFor({ timeout: 5000 });
        assert.equal(await dialog.evaluate(node => document.getElementById(node.getAttribute('aria-describedby').split(' ')[0]).textContent),
          newcomer + ' · Instructor');
        assert.equal(await dialog.evaluate(node => node.contains(document.activeElement)), true);
        await shot(view);
        await page.keyboard.press('Escape');
        await dialog.waitFor({ state: 'hidden' });
        assert.equal(await opener.evaluate(node => node === document.activeElement), true);
      }

      const invitationLink = message(newcomer, 'Invitație pentru personal');
      await context.clearCookies();
      await page.goto(origin + '/accept-invitation#token=' + randomBytes(32).toString('hex'));
      await heading(page, 'Invitație indisponibilă');
      await page.goto(invitationLink);
      await heading(page, 'Invitație pentru personal');
      await shot('accept-invitation');
      await field(page, 'Nume').fill('Demo');
      await field(page, 'Prenume').fill('Instructor');
      await button(page, 'Ai deja cont? Autentifică-te').press('Enter');
      await heading(page, 'Bine ai revenit!');
      const backToCreation = button(page, 'Înapoi la crearea contului');
      await backToCreation.waitFor();
      await page.waitForFunction(() => document.activeElement?.textContent === 'Bine ai revenit!');
      await shot('accept-invitation.login-cont-nou');
      await backToCreation.press('Enter');
      await heading(page, 'Invitație pentru personal');
      await page.waitForFunction(() => document.activeElement?.textContent === 'Invitație pentru personal');
      assert.equal(page.url(), invitationLink);
      assert.equal(await field(page, 'Nume').inputValue(), 'Demo');
      assert.equal(await field(page, 'Prenume').inputValue(), 'Instructor');
      await page.locator('#password').fill(password);
      await page.locator('#confirmation').fill(password);
      await button(page, 'Creează contul și acceptă').click();
      await heading(page, 'Invitație acceptată');
      await login(page, newcomer);
      await heading(page, 'Clasele mele');
      await page.locator('.account-menu summary').click();
      await link(page, 'Profil').click();
      await heading(page, 'Datele contului');
      await button(page, 'Activează rolul Membru').click();
      await page.getByText('Rolul Membru este disponibil.', { exact: false }).waitFor();
      await page.getByText('Instructor · activ').waitFor();
      await page.locator('.account-menu summary').click();
      await button(page, 'Schimbă rolul').click();
      await heading(page, 'Alege rolul de acces');
      await button(page, 'Membru').click();
      await heading(page, 'Datele contului');
      assert.equal(await page.locator('#card, #notificari, #documente').count(), 0);
      await page.locator('.account-menu summary').click();
      await link(page, 'Cardul meu digital').click();
      await page.locator('#card').waitFor();
      assert.deepEqual(errors, []);
      await context.close();
      await db.classOccurrence.deleteMany({ where: { instructorId: instructor.id } });
      await db.staffInvitation.deleteMany({ where: { email: { startsWith: prefix } } });
      await db.account.deleteMany({ where: { email: { startsWith: prefix } } });
      console.log(`PASS · ${width} × ${height} · ${theme}`);
    }
  }
} finally {
  await browser?.close();
  if (server) await new Promise(resolve => server.close(resolve));
  await db.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
  await db.$disconnect();
}
