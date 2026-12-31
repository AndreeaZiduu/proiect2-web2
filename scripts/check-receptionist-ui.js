/* global document, window, Image */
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
import { seedAcademicCatalog } from './seed-academic-catalog.js';
import { seedCatalog } from './seed-catalog.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const origin = 'http://localhost:34147';
const schema = 'reception_ui_' + randomUUID().replaceAll('-', '');
const connectionString = migrateTestDatabase(schema);
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString,
  options: '-c timezone=UTC -c search_path=' + schema }, { schema }) });
const password = randomBytes(24).toString('base64url');
const passwordHash = await hashPassword(password);
const now = Date.now();
const at = minutes => new Date(now + minutes * 60000);
const pictures = process.argv.includes('--screenshots');
let server, browser;

function makeAccount(role, label) {
  return db.account.create({ data: {
    email: label + '@example.test', passwordHash, roles: { create: [{ role }] },
  } });
}

async function login(page, account) {
  await page.goto(origin + '/login');
  await page.getByLabel('E-mail').fill(account.email);
  await page.locator('#password').fill(password);
  const response = page.waitForResponse(item => item.url().endsWith('/api/login'));
  await page.getByRole('button', { name: 'Autentificare', exact: true }).click();
  assert.equal((await response).ok(), true);
}

function button(page, name) {
  return page.getByRole('button', { name, exact: true });
}

function link(page, name) {
  return page.getByRole('link', { name, exact: true });
}

async function identify(page, email) {
  await page.getByLabel('E-mailul exact al membrului').fill(email);
  await button(page, 'Caută membrul').click();
  await page.getByText(email, { exact: true }).waitFor();
}

async function capture(page, view, theme, width, height) {
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth >
    document.documentElement.clientWidth), false);
  if (!pictures) return;
  await page.screenshot({
    fullPage: width === 1440,
    path: `docs/design/screens/DS-p35-receptionist.${view}.${theme}.${width}x${height}.png`,
  });
}

async function simulateCamera(page, qrDataUrl) {
  await page.evaluate(data => {
    window.receptionCameraActive = 0;
    navigator.mediaDevices.getUserMedia = async () => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 512;
      const paint = canvas.getContext('2d');
      const qr = new Image();
      qr.src = data;
      await qr.decode();
      const stream = canvas.captureStream(12);
      const [track] = stream.getTracks();
      window.receptionCameraActive++;
      const draw = window.setInterval(() => paint.drawImage(qr, 0, 0, 512, 512), 60);
      const stop = track.stop.bind(track);
      track.stop = () => {
        if (track.readyState === 'live') window.receptionCameraActive--;
        window.clearInterval(draw);
        stop();
      };
      return stream;
    };
  }, qrDataUrl);
}

try {
  await db.$transaction(seedCatalog);
  await db.$transaction(seedAcademicCatalog);
  const [desk, first, second, instructor, room, service] = await Promise.all([
    makeAccount('RECEPTIONIST', 'reception'),
    makeAccount('MEMBER', 'member'),
    makeAccount('MEMBER', 'another-member'),
    makeAccount('INSTRUCTOR', 'instructor'),
    db.room.create({ data: { name: 'Sala Reformer' } }),
    db.service.findFirstOrThrow({ where: { type: 'GROUP' } }),
  ]);
  const createClass = offset => db.classOccurrence.create({ data: {
    serviceId: service.id, instructorId: instructor.id, roomId: room.id,
    startsAt: at(offset), endsAt: at(offset + 50), capacity: 4, durationMinutes: 50,
  } });
  const [firstClass, secondClass] = await Promise.all([createClass(8), createClass(100)]);
  const four = await db.subscriptionPlan.findFirstOrThrow({
    where: { serviceId: service.id, source: 'NOR', sessionLimit: 4, type: 'PACKAGE' },
  });
  const ten = await db.subscriptionPlan.findFirstOrThrow({
    where: { serviceId: service.id, source: 'ACADEMIC', sessionLimit: 10, type: 'PACKAGE' },
  });
  server = createApp({ db, origin, authSecret: randomBytes(32).toString('hex') }).listen(34147, '127.0.0.1');
  await once(server, 'listening');
  browser = await chromium.launch();
  if (pictures) mkdirSync('docs/design/screens', { recursive: true });

  const context = await browser.newContext();
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const pageErrors = [];
  page.on('pageerror', failure => pageErrors.push(failure.message));
  await login(page, desk);
  await page.getByRole('heading', { name: 'Orarul recepției' }).waitFor();
  await link(page, 'Membri').click();
  await page.getByLabel('E-mailul exact al membrului').fill('absent@example.test');
  await button(page, 'Caută membrul').click();
  await page.getByText('Nu am găsit un membru activ', { exact: false }).waitFor();
  await identify(page, first.email);
  await button(page, 'Activează cu încasare').click();
  await page.getByRole('dialog').getByRole('combobox').selectOption(four.id);
  await page.getByLabel('Am încasat integral suma indicată.').check();
  await button(page, 'Confirmă plata integrală și activarea').click();
  await page.getByText('Abonament activat după încasarea integrală.').waitFor();
  const receipt = await page.getByRole('link', { name: 'Descarcă chitanța PDF' }).first().getAttribute('href');
  const pdf = await context.request.get(origin + receipt);
  assert.match(pdf.headers()['content-type'], /application\/pdf/);

  await link(page, 'Orar').click();
  await button(page, 'Rezervă pentru membru').click();
  await identify(page, first.email);
  await button(page, 'Verifică opțiunile de acces').click();
  await button(page, 'Confirmă rezervarea').click();
  await page.getByText('Rezervarea a fost confirmată.').waitFor();
  assert.equal(await db.reservation.count({ where: { occurrenceId: firstClass.id, memberId: first.id } }), 1);

  const memberContext = await browser.newContext();
  const memberPage = await memberContext.newPage();
  await login(memberPage, first);
  const qr = await (await memberContext.request.get(origin + '/api/me/qr-card')).json();
  assert.match(qr.qrDataUrl, /^data:image\/png/);

  await button(page, 'Scanează cardul QR').click();
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('Denied', 'NotAllowedError'));
  });
  await button(page, 'Pornește camera').click();
  await page.getByText('Accesul la cameră a fost refuzat.', { exact: false }).waitFor();
  await page.getByLabel('Codul citit la scanare').fill('invalid-demo');
  await button(page, 'Înregistrează check-in').click();
  await page.getByText('Cod invalid sau expirat. Cere un card nou.').waitFor();
  assert.equal(await page.getByLabel('Codul citit la scanare').inputValue(), '');

  await simulateCamera(page, qr.qrDataUrl);
  await button(page, 'Pornește camera').click();
  await page.getByText('Prezența a fost înregistrată.').waitFor();
  await page.getByText('Prezent', { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => window.receptionCameraActive), 0);
  assert.equal(await db.attendanceEvent.count({ where: { reservation: { occurrenceId: firstClass.id } } }), 1);
  await button(page, 'Scanează cardul QR').click();
  await page.getByLabel('Codul citit la scanare').fill(qr.token);
  await button(page, 'Înregistrează check-in').click();
  await page.getByText('Prezența este deja înregistrată.').waitFor();
  await page.keyboard.press('Escape');
  await memberContext.close();

  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = () => new Promise(resolve => {
      const canvas = document.createElement('canvas');
      const stream = canvas.captureStream();
      window.finishReceptionCamera = () => {
        window.receptionLateTrack = stream.getTracks()[0];
        resolve(stream);
      };
    });
  });
  await button(page, 'Scanează cardul QR').click();
  await button(page, 'Pornește camera').click();
  await page.getByText('Se așteaptă accesul la cameră…').waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
  await page.evaluate(() => window.finishReceptionCamera());
  await page.waitForFunction(() => window.receptionLateTrack.readyState === 'ended');

  await page.locator('.reception-class').nth(1).click();
  await button(page, 'Rezervă pentru membru').click();
  await identify(page, second.email);
  await button(page, 'Verifică opțiunile de acces').click();
  const access = page.getByLabel('Modalitate de acces');
  const single = await access.locator('option[value^="single:"]').first().getAttribute('value');
  await access.selectOption(single);
  await button(page, 'Trimite cererea punctuală').click();
  await page.getByText('Cerere în așteptarea plății integrale.', { exact: true }).waitFor();
  await button(page, 'Identifică și încasează').click();
  await identify(page, second.email);
  await page.getByLabel('Am încasat integral suma indicată.').check();
  await button(page, 'Confirmă încasarea').click();
  await page.getByText('Încasare confirmată. Rezervarea este disponibilă.').waitFor();
  const paid = await db.reservation.findFirstOrThrow({ where: { occurrenceId: secondClass.id, memberId: second.id } });
  assert.equal(paid.paymentPending, false);
  await button(page, 'Anulează o rezervare').click();
  await identify(page, second.email);
  await button(page, 'Confirmă anularea').click();
  await page.getByText('Rezervarea sau cererea a fost anulată.').waitFor();

  await link(page, 'Membri').click();
  await identify(page, first.email);
  await button(page, 'Simulează o conversie').click();
  await page.getByRole('dialog').getByRole('combobox').selectOption(ten.id);
  await button(page, 'Calculează diferența').click();
  await page.getByLabel('Membrul a acceptat condițiile afișate.').check();
  if (await page.getByLabel('Am încasat integral suma indicată.').isVisible()) {
    await page.getByLabel('Am încasat integral suma indicată.').check();
  }
  await button(page, 'Confirmă operațiunea').click();
  await page.getByText('Conversia a fost confirmată.', { exact: true }).waitFor();
  await button(page, 'Îngheață abonamentul').click();
  const start = addDays(localDate(), 2);
  await page.getByLabel('Prima zi de înghețare').fill(start);
  await page.getByLabel('Prima zi de reluare').fill(addDays(start, 4));
  await button(page, 'Simulează înghețarea').click();
  await page.getByLabel('Membrul a acceptat condițiile afișate.').check();
  await button(page, 'Confirmă operațiunea').click();
  await page.getByText('Înghețarea a fost înregistrată.', { exact: true }).waitFor();
  assert.equal((await context.request.get(origin + '/api/settings/off-peak')).status(), 403);
  assert.deepEqual(pageErrors, []);
  await context.close();
  console.log('RECEPTIONIST flux HTTP + Chromium, decodare jsQR și eliberarea fluxului video simulată OK');

  for (const [width, height] of [[320, 720], [390, 844], [1440, 900]]) {
    for (const theme of ['light', 'dark']) {
      const view = await browser.newContext({ viewport: { width, height }, colorScheme: theme });
      const screen = await view.newPage();
      await login(screen, desk);
      await screen.getByText('Prezent', { exact: true }).waitFor();
      await capture(screen, 'orar', theme, width, height);
      await button(screen, 'Scanează cardul QR').click();
      await screen.getByRole('dialog').waitFor();
      await capture(screen, 'qr', theme, width, height);
      await screen.keyboard.press('Escape');
      await link(screen, 'Membri').click();
      await identify(screen, first.email);
      await screen.getByRole('heading', { name: 'Încasări și documente' }).waitFor();
      if (width < 1440) {
        await screen.getByRole('heading', { name: 'Fișa membrului' }).evaluate(node => node.scrollIntoView());
      }
      await capture(screen, 'membri', theme, width, height);
      await link(screen, 'Catalog').click();
      await screen.getByRole('heading', { name: 'Produse academice' }).waitFor();
      await capture(screen, 'catalog', theme, width, height);
      await view.close();
      console.log(`RECEPTIONIST ${width}x${height} ${theme} OK`);
    }
  }
} finally {
  await browser?.close();
  if (server) await new Promise(resolve => server.close(resolve));
  try {
    await db.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
  } finally {
    await db.$disconnect();
  }
}
