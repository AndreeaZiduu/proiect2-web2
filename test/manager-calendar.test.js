import { expect, it } from 'vitest';
import { layoutDay, timeAxis } from '../src/manager/calendar-layout.js';

const day = '2030-07-08';
const timestamp = (time, date = day) => date + 'T' + time + ':00+03:00';
const event = (id, from, to) => ({ id, startsAt: timestamp(from), endsAt: timestamp(to) });

it('keeps simultaneous events in separate lanes and gives subsequent events the full day width', () => {
  const rows = layoutDay([event('a', '09:00', '10:00'), event('b', '09:05', '09:35'),
    event('c', '09:35', '09:58'), event('d', '10:00', '10:50')], day);
  expect(rows.map(({ item, start, end, lane, lanes }) => [item.id, start, end, lane, lanes])).toEqual([
    ['a', 540, 600, 0, 2], ['b', 545, 575, 1, 2], ['c', 575, 598, 1, 2], ['d', 600, 650, 0, 1],
  ]);
});

it('clips cross-midnight blocks and widens the axis for early and late work', () => {
  const rows = layoutDay([
    { id: 'continued', startsAt: timestamp('23:30', '2030-07-07'), endsAt: timestamp('00:45') },
    { id: 'overnight', startsAt: timestamp('22:30'), endsAt: timestamp('01:00', '2030-07-09') },
    { id: 'outside', startsAt: timestamp('20:00', '2030-07-07'), endsAt: timestamp('00:00') },
  ], day);
  expect(rows.map(({ item, start, end }) => [item.id, start, end])).toEqual([
    ['continued', 0, 45], ['overnight', 1350, 1440],
  ]);
  expect(timeAxis(rows)).toEqual({ first: 0, last: 24 });
  expect(timeAxis([])).toEqual({ first: 7, last: 22 });
});
