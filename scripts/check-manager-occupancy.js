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

const month = '2026-12';
const simultaneous = '2026-12-16T07:00:00.000Z';
const classes = [
  { occurrenceId: 'group', startsAt: simultaneous, capacity: 8, reserved: 7, present: 6,
    reservationOccupancy: '0.8750', actualOccupancy: '0.7500' },
  { occurrenceId: 'private', startsAt: simultaneous, capacity: 4, reserved: 1, present: 0,
    reservationOccupancy: '0.2500', actualOccupancy: '0.0000' },
  { occurrenceId: 'open', startsAt: '2026-12-30T07:00:00.000Z', capacity: 4, reserved: 3, present: null,
    reservationOccupancy: '0.7500', actualOccupancy: null },
];
const occurrences = [
  { id: 'private', startsAt: simultaneous, serviceId: 'private-service', roomId: 'small' },
  { id: 'group', startsAt: simultaneous, serviceId: 'group-service', roomId: 'reformer' },
  { id: 'open', startsAt: classes[2].startsAt, serviceId: 'group-service', roomId: 'small' },
  { id: 'cancelled', startsAt: simultaneous, serviceId: 'cancelled-service', roomId: 'small', cancelledAt: '2026-12-15T17:00:00Z' },
];
const hours = [{ localHour: '09:00', reserved: 11, reservedCapacity: 16, present: 6, actualCapacity: 12,
  reservationOccupancy: '0.6875', actualOccupancy: '0.5000' }];
const fixtures = new Map([
  ['/api/me/roles', { activeRole: 'MANAGER', roles: ['MANAGER'] }],
  ['/api/schedule-options', { rooms: [{ id: 'reformer', name: 'Sala Reformer' }, { id: 'small', name: 'Sala Mică' }],
    instructors: [] }],
  ['/api/commercial-catalog', { services: [
    { id: 'group-service', name: 'Pilates Reformer de grup', plans: [] },
    { id: 'private-service', name: 'Pilates individual', plans: [] },
    { id: 'cancelled-service', name: 'Clasă anulată din orar', plans: [] },
  ] }],
  ['/api/settings/consumption', { policy: 'UNLIMITED_FIRST', simultaneous: true }],
  ['/api/reports/retention', { retention: '0.6000', retainedMembers: 12, previousMembers: 20 }],
]);

let browser;
try {
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(4000);
  await page.clock.setFixedTime(new Date('2026-12-30T12:00:00Z'));
  let attempts = 0;
  let metadataUnavailable = false;
  const { promise: initialResponse, resolve: releaseInitialResponse } = Promise.withResolvers();
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path === '/api/reports/occupancy') {
      const selection = url.searchParams.get('month');
      if (selection === '2026-11') return route.fulfill({ json: { month: selection, classes: [], hours: [] } });
      assert.equal(selection, month);
      attempts++;
      if (attempts === 1) {
        await initialResponse;
        return route.fulfill({ status: 503, json: { code: 'REQUEST_FAILED' } });
      }
      return route.fulfill({ json: { month, classes, hours } });
    }
    if (path === '/api/classes') {
      if (metadataUnavailable) return route.fulfill({ status: 503, json: { code: 'REQUEST_FAILED' } });
      const range = [url.searchParams.get('from'), url.searchParams.get('through')];
      const rows = range[0] <= '2026-12-16' && range[1] >= '2026-12-30' ? occurrences : [];
      return route.fulfill({ json: { occurrences: rows } });
    }
    return route.fulfill({ json: fixtures.get(path) ?? {}, status: fixtures.has(path) ? 200 : 404 });
  });

  await page.goto(`http://127.0.0.1:${server.address().port}/#rapoarte`);
  const reports = page.locator('#rapoarte');
  const perClass = reports.getByRole('region', { name: 'Ocupare pe clasă' });
  try {
    await reports.getByRole('heading', { name: 'Rapoarte lunare' }).waitFor();
    await perClass.getByRole('status').filter({ hasText: /Se încarcă/ }).waitFor();
  } finally {
    releaseInitialResponse();
  }
  await perClass.getByRole('alert').waitFor();
  await perClass.getByRole('button', { name: 'Încearcă din nou' }).click();
  const table = perClass.getByRole('table');
  await table.getByRole('columnheader', { name: 'Prezențe confirmate / capacitate' }).waitFor();

  const group = table.getByRole('row').filter({ hasText: 'Sala Reformer' });
  const individual = table.getByRole('row').filter({ hasText: 'Pilates individual' });
  const open = table.getByRole('row').filter({ hasText: 'Neconfirmate' });
  await group.getByText('7 / 8', { exact: true }).waitFor();
  await group.getByText('6 / 8', { exact: true }).waitFor();
  await group.getByText(/75\s*% efectivă/).waitFor();
  await individual.getByText('Sala Mică', { exact: false }).waitFor();
  await individual.getByText('1 / 4', { exact: true }).waitFor();
  await individual.getByText('0 / 4', { exact: true }).waitFor();
  await individual.getByText(/^0\s*% efectivă$/).waitFor();
  await open.getByText('3 / 4', { exact: true }).waitFor();
  await open.getByText('Ocupare efectivă indisponibilă', { exact: true }).waitFor();
  assert.doesNotMatch(await open.innerText(), /0 \/ 4|absenț|neprezent/i);
  assert.equal(await table.getByRole('row').count(), 4);
  assert.doesNotMatch(await table.innerText(), /Clasă anulată din orar/);
  await reports.getByText(/09:00.*50\s*% efectivă.*68,75\s*% rezervată/).waitFor();
  await reports.getByText('12 reveniri / 20 membri').waitFor();

  const monthInput = reports.getByLabel('Luna', { exact: true });
  await monthInput.fill('2026-11');
  await perClass.getByText('Nicio clasă în luna selectată.', { exact: true }).waitFor();
  assert.equal(await table.count(), 0);

  metadataUnavailable = true;
  await monthInput.fill(month);
  await table.getByText('7 / 8', { exact: true }).waitFor();
  await table.getByText('0 / 4', { exact: true }).waitFor();
  await table.getByText('Neconfirmate', { exact: true }).waitFor();
  assert.equal(await table.getByRole('row').count(), 4);
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
