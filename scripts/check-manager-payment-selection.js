import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import express from 'express';

const { chromium } = createRequire(import.meta.url)('playwright');
const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const app = express();
app.use(express.static(dist));
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');

const classId = '9c19feaa-a63e-4e56-9640-943c1237f884';
const classDate = {
  id: classId, startsAt: '2028-08-03T09:00:00.000Z', endsAt: '2028-08-03T09:50:00.000Z',
  roomId: 'room', instructorId: 'instructor', serviceId: 'service',
  capacity: 4, durationMinutes: 50,
};
const ana = { id: '235d4db9-afcf-4cb0-85c6-9906e5f87acb', email: 'ana@example.test' };
const mara = { id: 'c729d3ef-400a-4f13-9194-dbe2383f53cf', email: 'mara@example.test' };
const bookings = [
  { id: 'a69d59c1-6a1e-4df0-b707-8d0f96c239b2', memberId: ana.id },
  { id: 'da12e4b7-e6c9-4525-ac35-2d9899dc1881', memberId: mara.id },
].map((request, index) => ({
  ...request, occurrenceId: classId, paymentPending: true, requestVersion: String(index).repeat(43),
  singleSession: { planId: 'test-plan', price: '75.00', currency: 'RON' },
}));

let browser;
try {
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(5000);
  await page.clock.setFixedTime(new Date('2028-08-02T09:00:00Z'));

  let pending = bookings;
  let collected = null;
  let stale = false;
  const submissions = [];
  const fixtures = new Map([
    ['/api/me/roles', { activeRole: 'MANAGER', roles: ['MANAGER'] }],
    ['/api/schedule-options', { rooms: [{ id: 'room', name: 'Sala Reformer' }],
      instructors: [{ id: 'instructor', email: 'instructor@example.test' }] }],
    ['/api/commercial-catalog', { services: [{ id: 'service', type: 'GROUP', name: 'Pilates Reformer de grup', plans: [] }] }],
    ['/api/classes', { occurrences: [classDate] }],
    ['/api/schedule-blocks', { blocks: [] }],
    ['/api/csrf', { token: 'test-fixture' }],
    [`/api/classes/${classId}/attendance`, { occurrenceId: classId, closedAt: null, reservations: [] }],
  ]);
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === `/api/classes/${classId}/payment-requests`) return route.fulfill({ json: { requests: pending } });
    if (path === `/api/classes/${classId}/reservations`) {
      return route.fulfill({ json: { reservations: collected ? [{ ...collected, memberEmail: mara.email }] : [] } });
    }
    if (path === '/api/members/lookup') {
      const email = route.request().postDataJSON().email.trim().toLowerCase();
      return route.fulfill({ json: { member: [ana, mara].find(person => person.email === email) ?? null } });
    }
    if (path.endsWith('/single-session/collections')) {
      const body = route.request().postDataJSON();
      submissions.push({ path, body });
      if (stale) {
        pending = pending.map(request => request.id === bookings[0].id
          ? { ...request, requestVersion: 'A'.repeat(43) } : request);
        return route.fulfill({ status: 409, json: { code: 'PAYMENT_REQUEST_STALE' } });
      }
      collected = pending.find(request => path === `/api/reservations/${request.id}/single-session/collections`);
      assert.ok(collected);
      assert.deepEqual(body, { memberId: collected.memberId, requestVersion: collected.requestVersion });
      pending = pending.filter(request => request !== collected);
      return route.fulfill({ status: 201, json: { reservationId: collected.id, amount: '75.00', currency: 'RON' } });
    }
    return route.fulfill({ json: fixtures.get(path) ?? {}, status: fixtures.has(path) ? 200 : 404 });
  });

  await page.goto(`http://127.0.0.1:${server.address().port}/#orar`);
  await page.getByRole('button', { name: /Pilates Reformer de grup, 12:00/ }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('heading', { name: 'Cereri în așteptarea plății' }).waitFor();
  await dialog.getByRole('button', { name: 'Înregistrează încasarea', exact: true }).click();

  const paymentDialog = page.getByRole('dialog', { name: 'Înregistrează încasarea' });
  const email = paymentDialog.getByLabel('E-mailul membrului');
  const search = paymentDialog.getByRole('button', { name: 'Caută membrul' });
  const confirm = paymentDialog.getByRole('button', { name: 'Confirmă încasarea integrală' });
  const lookup = async value => {
    await email.fill(value);
    const response = page.waitForResponse(item => item.url().endsWith('/api/members/lookup'));
    await search.click();
    await response;
  };

  assert.equal(await confirm.isDisabled(), true);
  await lookup('absent@example.test');
  await paymentDialog.getByText(/Nu am găsit o cerere/).waitFor();
  assert.equal(await confirm.isDisabled(), true);
  await lookup('MARA@example.test');
  await paymentDialog.getByText(mara.email, { exact: true }).waitFor();
  assert.equal(await confirm.isEnabled(), true);
  await email.fill(ana.email);
  assert.equal(await confirm.isDisabled(), true);
  assert.deepEqual(submissions, []);

  await lookup(mara.email);
  await paymentDialog.getByText(mara.email, { exact: true }).waitFor();
  await confirm.click();
  await dialog.getByRole('heading', { name: 'Participanți confirmați (1)' }).waitFor();
  assert.deepEqual(submissions, [{ path: `/api/reservations/${bookings[1].id}/single-session/collections`,
    body: { memberId: mara.id, requestVersion: bookings[1].requestVersion } }]);
  assert.equal(await dialog.getByRole('heading', { name: 'Pilates Reformer de grup', exact: true })
    .evaluate(element => element === element.ownerDocument.activeElement), true);
  assert.deepEqual(pending.map(request => request.id), [bookings[0].id]);

  pending = [bookings[0], { ...bookings[0], id: 'b3a5f997-1a55-4132-9b86-bf6eaafe3cd3' }];
  await page.reload();
  await page.getByRole('button', { name: /Pilates Reformer de grup, 12:00/ }).click();
  await dialog.getByRole('button', { name: 'Înregistrează încasarea', exact: true }).click();
  await lookup(ana.email);
  await paymentDialog.getByText(/Există mai multe cereri/).waitFor();
  assert.equal(await confirm.isDisabled(), true);
  assert.equal(submissions.length, 1);

  pending = [bookings[0]];
  stale = true;
  await page.keyboard.press('Escape');
  await dialog.getByRole('button', { name: 'Înregistrează încasarea', exact: true }).click();
  await lookup(ana.email);
  await confirm.click();
  await paymentDialog.getByRole('status').filter({ hasText: /Cererea a fost modificată sau procesată/ }).waitFor();
  assert.equal(await confirm.isDisabled(), true);
  assert.equal(submissions.length, 2);
  assert.equal(pending.length, 1);
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
