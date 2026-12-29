/* global document, window, requestAnimationFrame */
// Run against the local MANAGER preview with synthetic data.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const origin = new URL(process.env.P35_MANAGER_PREVIEW ?? 'http://localhost:34139');
assert.equal(origin.hostname, 'localhost');
const memberEmail = 'preview-member@example.test';
const report = '.local-test/screens/manager-comparative';
const browser = await chromium.launch();
const errors = [];

async function rendered(page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].map(image => image.decode().catch(() => undefined)));
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
}

async function go(page, title, id) {
  await page.getByRole('navigation', { name: 'Navigare principală' }).getByRole('link', { name: title, exact: true }).click();
  await page.locator('#' + id).waitFor();
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
}

async function capture(page, path, width) {
  await rendered(page);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, path + ' horizontal overflow');
  await page.screenshot({ path, animations: 'disabled' });
}

try {
  mkdirSync(report, { recursive: true });
  const reference = new URL('/referinta/mocks/DS-p35-manager-editorial-final.html', origin).href;
  for (const [width, height] of [[1440, 900], [320, 720], [390, 844]]) {
    for (const theme of ['light', 'dark']) {
      const context = await browser.newContext({ viewport: { width, height }, colorScheme: theme });
      context.setDefaultTimeout(7500);
      const page = await context.newPage();
      const mock = await context.newPage();
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(new URL('/preview-manager', origin).href);
      await mock.goto(reference);
      const suffix = theme + '.' + width + 'x' + height;
      for (const [tab, variant] of [[page, 'react'], [mock, 'macheta']]) {
        await tab.bringToFront();
        await tab.locator(`html[data-theme="${theme}"]`).waitFor({ state: 'attached' });
        await tab.locator('.schedule-event').filter({ visible: true }).first().waitFor();
        await capture(tab, `${report}/${variant}.orar.${suffix}.png`, width);
        if (variant === 'react') {
          await capture(tab, `docs/design/screens/DS-p35-manager-editorial-react.${suffix}.png`, width);
        }
        await tab.locator('button.schedule-event').filter({ visible: true }).first().click();
        await tab.getByRole('dialog').getByRole('heading', { name: /Pilates Reformer/ }).waitFor();
        await capture(tab, `${report}/${variant}.dialog.${suffix}.png`, width);
        await tab.keyboard.press('Escape');
        await tab.getByRole('dialog').waitFor({ state: 'hidden' });
        await go(tab, 'Membri', 'membri');
        if (variant === 'react') {
          await tab.getByLabel('E-mailul membrului').fill(memberEmail.toUpperCase());
          await tab.getByRole('button', { name: 'Caută membrul' }).click();
          await tab.locator('.member-plan.unlimited').waitFor();
          await tab.locator('.member-plan progress').first().waitFor();
        }
        await capture(tab, `${report}/${variant}.membri.${suffix}.png`, width);
        await go(tab, 'Finanțe', 'finante');
        if (variant === 'react') await tab.getByRole('link', { name: 'Descarcă chitanța PDF' }).first().waitFor();
        await capture(tab, `${report}/${variant}.finante.${suffix}.png`, width);
        await go(tab, 'Studio', 'studio');
        if (variant === 'react') await tab.getByText('Ofertă NOR consemnată în interviu').waitFor();
        await capture(tab, `${report}/${variant}.studio.${suffix}.png`, width);
      }
      if (width === 1440 && theme === 'light') {
        await page.bringToFront();
        await page.getByRole('button', { name: 'Politica de consum' }).click();
        await page.getByLabel('Ordinea de consum').waitFor();
        await page.keyboard.press('Escape');
        await go(page, 'Membri', 'membri');
        await page.locator('.member-plan.unlimited').waitFor();
        const activePackage = page.locator('.member-plan').filter({ hasText: '4 ședințe' }).filter({ hasText: '✓ Activ' }).first();
        await activePackage.getByRole('button', { name: 'Simulează o înghețare' }).click();
        await page.getByRole('button', { name: 'Calculează simularea' }).click();
        await page.getByText(/Expirarea recalculată/).waitFor();
        await page.keyboard.press('Escape');
        await activePackage.getByRole('button', { name: 'Simulează o conversie' }).click();
        const target = page.getByLabel('Plan');
        const eight = target.locator('option').filter({ hasText: /· 8 ședințe/ }).first();
        await target.selectOption({ label: await eight.innerText() });
        await page.getByRole('button', { name: 'Calculează simularea' }).click();
        await page.getByText(/Expirarea după conversie/).waitFor();
        await page.keyboard.press('Escape');
        await go(page, 'Finanțe', 'finante');
        const link = page.getByRole('link', { name: 'Descarcă chitanța PDF' }).first();
        const pdf = await context.request.get(new URL(await link.getAttribute('href'), origin).href);
        assert.equal(pdf.status(), 200);
        assert.match(pdf.headers()['content-type'], /^application\/pdf/);
      }
      await context.close();
    }
  }
  assert.deepEqual(errors, []);
  console.log('PASS manager: calendar and dialog, exact email lookup, balances, freeze and conversion previews, PDF, studio, and 60 comparative screenshots');
} finally {
  await browser.close();
}
