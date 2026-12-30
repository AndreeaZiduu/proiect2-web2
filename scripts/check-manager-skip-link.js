import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import express from 'express';

const { chromium } = createRequire(import.meta.url)('playwright');
const app = express();
app.use(express.static(fileURLToPath(new URL('../dist/', import.meta.url))));
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');

const fixtures = new Map([
  ['/api/me/roles', { activeRole: 'MANAGER', roles: ['MANAGER'] }],
  ['/api/schedule-options', { rooms: [], instructors: [] }],
  ['/api/commercial-catalog', { services: [] }],
  ['/api/classes', { occurrences: [] }],
  ['/api/schedule-blocks', { blocks: [] }],
  ['/api/reports/expiring-subscriptions', { subscriptions: [] }],
  ['/api/reports/occupancy', { classes: [], hours: [] }],
  ['/api/reports/retention', { retention: null, retainedMembers: 0, previousMembers: 0 }],
  ['/api/settings/consumption', { policy: 'UNLIMITED_FIRST', simultaneous: true }],
]);

const sections = [
  ['#finante', 'finante', 'Finanțele studioului'],
  ['#membri', 'membri', 'Membrii studioului'],
  ['#studio', 'studio', 'Administrarea studioului'],
  ['#catalog', 'studio', 'Administrarea studioului'],
  ['#instructori', 'studio', 'Administrarea studioului'],
  ['#rapoarte', 'studio', 'Administrarea studioului'],
  ['#setari', 'studio', 'Administrarea studioului'],
  ['#orar', 'orar', 'Orarul studioului'],
  ['', 'orar', 'Orarul studioului'],
];

let browser;
try {
  browser = await chromium.launch();
  const origin = `http://127.0.0.1:${server.address().port}/`;
  for (const [width, height, colorScheme] of [[1440, 900, 'light'], [320, 720, 'dark']]) {
    const page = await browser.newPage({ viewport: { width, height }, colorScheme });
    page.setDefaultTimeout(5000);
    await page.route('**/api/**', route => {
      const fixture = fixtures.get(new URL(route.request().url()).pathname);
      return route.fulfill({ json: fixture ?? {}, status: fixture ? 200 : 404 });
    });
    for (const [index, [hash, section, title]] of sections.entries()) {
      await page.goto(origin + '?section-check=' + index + hash);
      const main = page.getByRole('main');
      const heading = main.getByRole('heading', { name: title, exact: true });
      await heading.waitFor();
      const skip = page.getByRole('link', { name: 'Sari la conținut' });
      await page.waitForFunction(() => globalThis.document.activeElement?.id === 'title');
      await skip.focus();
      assert.equal(await skip.evaluate(link => link === link.ownerDocument.activeElement), true);
      assert.equal(await skip.evaluate(link => {
        const { x, y, width, height } = link.getBoundingClientRect();
        return link.contains(link.ownerDocument.elementFromPoint(x + width / 2, y + height / 2));
      }), true, 'Linkul focalizat trebuie să fie vizibil deasupra antetului.');
      const historyLength = await page.evaluate(() => globalThis.history.length);
      await page.keyboard.press('Enter');

      assert.equal(new URL(page.url()).hash, hash, 'Activarea păstrează fragmentul URL.');
      assert.equal(await page.evaluate(() => globalThis.history.length), historyLength);
      const current = page.getByRole('navigation', { name: 'Navigare principală' }).locator('[aria-current="location"]');
      assert.equal(await current.getAttribute('href'), '#' + section);
      assert.equal(await heading.isVisible(), true);
      assert.equal(await main.evaluate(el => [el, el.querySelector('h1')].includes(el.ownerDocument.activeElement)), true);
      await page.keyboard.press('Tab');
      assert.equal(await main.evaluate(el => el.contains(el.ownerDocument.activeElement)), true);
    }
    await page.goto(origin + '?history-check=1#membri');
    const navigation = page.getByRole('navigation', { name: 'Navigare principală' });
    await navigation.getByRole('link', { name: 'Studio', exact: true }).click();
    await page.getByRole('navigation', { name: 'Zonele studioului' }).getByRole('link', { name: 'Rapoarte' }).click();
    await page.waitForURL(url => url.hash === '#rapoarte');
    const skip = page.getByRole('link', { name: 'Sari la conținut' });
    await skip.press('Enter');
    assert.equal(new URL(page.url()).hash, '#rapoarte');
    await page.goBack();
    assert.equal(new URL(page.url()).hash, '#studio');
    await page.getByRole('heading', { name: 'Administrarea studioului', exact: true }).waitFor();
    await page.goBack();
    assert.equal(new URL(page.url()).hash, '#membri');
    await page.getByRole('heading', { name: 'Membrii studioului', exact: true }).waitFor();
    await page.close();
  }
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
