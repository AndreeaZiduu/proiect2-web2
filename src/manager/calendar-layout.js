import { classClock, localDate } from '../studio/http.js';

const minutes = instant => {
  const [hours, mins] = classClock(instant).split(':').map(Number);
  return hours * 60 + mins;
};

export function layoutDay(items, day) {
  const rows = items.flatMap(item => {
    const startDate = localDate(new Date(item.startsAt));
    const endDate = localDate(new Date(item.endsAt));
    if (day < startDate || day > endDate) return [];
    const start = startDate < day ? 0 : minutes(item.startsAt);
    const end = endDate > day ? 1440 : minutes(item.endsAt);
    return end > start ? [{ item, start, end }] : [];
  }).sort((a, b) => a.start - b.start || b.end - a.end);

  let group = [];
  let groupEnd = 0;
  let laneEnds = [];
  function applyWidths() {
    group.forEach(row => { row.lanes = laneEnds.length; });
  }
  for (const row of rows) {
    if (row.start >= groupEnd) {
      applyWidths();
      group = [];
      laneEnds = [];
    }
    const available = laneEnds.findIndex(end => end <= row.start);
    row.lane = available < 0 ? laneEnds.length : available;
    laneEnds[row.lane] = row.end;
    group.push(row);
    groupEnd = Math.max(row.end, groupEnd);
  }
  applyWidths();
  return rows;
}

export function timeAxis(rows) {
  return rows.reduce(({ first, last }, row) => ({
    first: Math.min(first, Math.floor(row.start / 60)),
    last: Math.max(last, Math.ceil(row.end / 60)),
  }), { first: 7, last: 22 });
}
