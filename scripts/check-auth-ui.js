/* global document, getComputedStyle */
// Run against a local production build with the repository's on-demand Playwright.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { createApp } from '../server/app.js';
import { hashPassword } from '../server/credentials.js';
import { connectDatabase } from '../server/database.js';
import { migrateTestDatabase } from '../test/migrate.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const db = connectDatabase(migrateTestDatabase());
const id = () => randomBytes(24).toString('hex');
const roles = ['MEMBER', 'INSTRUCTOR', 'RECEPTIONIST', 'MANAGER'];
const users = [0, 1, 2, 4].map(count => ({
  email: id() + '@example.test', password: id(), roles: roles.slice(0, count),
}));
const origin = 'http://localhost:34135';
const server = createApp({ db, origin, authSecret: id() }).listen(34135, '127.0.0.1');
let browser;
try {
  await once(server, 'listening');
  for (const user of users) {
    await db.account.create({ data: {
      email: user.email, passwordHash: await hashPassword(user.password),
      roles: { create: user.roles.map(role => ({ role })) },
    } });
  }
  browser = await chromium.launch();
  const context = await browser.newContext({ colorScheme: 'light' });
  context.setDefaultTimeout(5000);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.name));
  const click = async (name, tab = page) => {
    const button = tab.getByRole('button', { name, exact: true });
    if (['Deconectare', 'Schimbă rolul'].includes(name) && !await button.isVisible() &&
        await tab.locator('.account-menu summary').isVisible()) {
      await tab.locator('.account-menu summary').click();
    }
    await button.click();
  };
  const title = (name, tab = page) => ['Membru', 'Manager'].includes(name)
    ? tab.locator('.account-menu summary', { hasText: name }).waitFor()
    : tab.getByRole('heading', { name, exact: true }).waitFor();
  const login = async ({ email, password }) => {
    await page.locator('#email').fill(email);
    await page.locator('#password').fill(password);
    await click('Autentificare');
  };
  const logout = async () => {
    await click('Deconectare');
    await title('Bine ai revenit!');
  };
  await page.goto(origin + '/login');
  await title('Bine ai revenit!');
  await page.locator('.theme-toggle').click();
  await page.reload();
  await page.locator('html[data-theme="dark"]').waitFor({ state: 'attached' });
  await click('Afișează parola');
  assert.equal(await page.locator('#password').getAttribute('type'), 'text');
  await click('Ascunde parola');
  await login({ ...users[0], password: id() });
  await page.getByRole('alert').waitFor();
  await click('Ai uitat parola?');
  await page.getByText('Recuperarea parolei va fi disponibilă ulterior.').waitFor();
  await login(users[0]);
  await page.getByText('Nu există roluri disponibile pentru acest cont.').waitFor();
  assert.equal(await page.locator('.role-card').count(), 0);
  await logout();
  await login(users[1]);
  await title('Membru');
  assert.equal(await page.getByText('Schimbă rolul').count(), 0);
  await logout();
  await login(users[2]);
  await title('Alege rolul de acces');
  assert.equal(await page.locator('.role-card').count(), 2);
  await page.locator('.role-card').first().focus();
  await page.keyboard.press('Enter');
  await title('Membru');
  const tab = await context.newPage();
  await tab.goto(origin + '/login');
  await title('Membru', tab);
  await click('Schimbă rolul', tab);
  await click('Instructor', tab);
  await title('Instructor', tab);
  await page.bringToFront();
  await title('Instructor');
  await page.reload();
  await title('Instructor');
  await db.accountRole.deleteMany({ where: { account: { email: users[2].email }, role: 'INSTRUCTOR' } });
  await page.reload();
  await title('Alege rolul de acces');
  assert.equal(await page.locator('.role-card').count(), 1);
  await logout();
  await tab.bringToFront();
  await title('Bine ai revenit!', tab);
  await tab.close();
  await login(users[3]);
  await title('Alege rolul de acces');
  assert.equal(await page.locator('.role-card').count(), 4);
  await click('Manager');
  await title('Manager');
  await click('Schimbă rolul');
  await click('Recepție');
  await title('Recepție');
  await context.setOffline(true);
  await click('Deconectare');
  await page.getByRole('alert').waitFor();
  await context.setOffline(false);
  await logout();
  await click('Ai uitat parola?');
  await page.getByText('Recuperarea parolei va fi disponibilă ulterior.').waitFor();
  await click('Creează un cont nou');
  await page.getByText('Înregistrarea va fi disponibilă ulterior.').waitFor();
  if (process.argv.includes('--screenshots')) {
    for (const [width, height] of [[320, 720], [1440, 900]]) {
      await page.setViewportSize({ width, height });
      for (const theme of ['light', 'dark']) {
        await page.emulateMedia({ colorScheme: theme });
        await page.evaluate(() => localStorage.clear());
        await page.reload();
        await title('Bine ai revenit!');
        const capture = async screen => {
          await page.mouse.move(0, 0);
          await page.evaluate(() => document.fonts.ready);
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
          assert.equal(await page.locator('html').getAttribute('data-theme'), theme);
          assert.equal(await page.locator('.panel').evaluate(node =>
            getComputedStyle(node).backdropFilter), 'blur(14px)');
          await page.screenshot({
            animations: 'disabled',
            path: `docs/design/screens/DS-p35-${screen}.${theme}.${width}x${height}.png`,
          });
        };
        await capture('login');
        await login(users[3]);
        await title('Alege rolul de acces');
        await capture('role-selection');
        await click('Membru');
        await title('Membru');
        await capture('active-role');
        await logout();
      }
    }
  }
  assert.deepEqual(errors, []);
  console.log('PASS login, theme, 0/1/2/4 roles, switching, revocation, two tabs and logout');
} finally {
  await browser?.close();
  server.close();
  await db.account.deleteMany({ where: { email: { in: users.map(user => user.email) } } });
  await db.$disconnect();
}
