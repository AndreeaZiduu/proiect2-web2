import React from 'react';
import { classClock, formatDay, localDate } from '../studio/http.js';
import { layoutDay, timeAxis } from './calendar-layout.js';

export const scheduleKinds = [
  ['single', 'Unică'], ['recurring', 'Recurentă'], ['exception', 'Excepție'],
  ['cancelled', 'Anulată'], ['blocked', 'Blocaj'],
];

export function classKind(row) {
  if (row.cancelledAt) return scheduleKinds[3];
  if (!row.seriesId) return scheduleKinds[0];
  return row.exception ? scheduleKinds[2] : scheduleKinds[1];
}

const daysShort = ['Lu', 'Ma', 'Mi', 'Jo', 'Vi', 'Sâ', 'Du'];
const daysLong = ['luni', 'marți', 'miercuri', 'joi', 'vineri', 'sâmbătă', 'duminică'];
const dayNumber = day => Number(day.slice(-2));
const capitalize = text => text[0].toLocaleUpperCase('ro-RO') + text.slice(1);
const hours = minute => String(Math.floor(minute / 60)).padStart(2, '0') + ':' + String(minute % 60).padStart(2, '0');

function Event({ row, axisStart, mobile, labels, occupancy, onSelect }) {
  const { item, start, end, lane, lanes } = row;
  const blocked = item.blocked;
  const [kind, kindLabel] = blocked ? scheduleKinds[4] : classKind(item);
  const title = blocked ? 'Interval blocat' : labels.service(item.serviceId);
  const room = item.roomId ? labels.room(item.roomId) : '';
  const instructor = item.instructorId ? labels.instructor(item.instructorId) : '';
  const compactTitle = labels.shortService(item.serviceId, lanes > 1);
  const compactDetails = [instructor?.split('@')[0], room].filter(Boolean).join(' · ');
  const count = occupancy[item.id];
  const availability = count?.count === undefined ? 'Ocupare indisponibilă' : count.count + '/' + item.capacity + ' rezervări confirmate';
  const details = [room, instructor, !blocked && availability].filter(Boolean).join(' · ');
  const style = mobile ? undefined : {
    '--start': start - axisStart * 60, '--length': end - start, '--lane': lane, '--lanes': lanes,
  };
  const time = <time dateTime={item.startsAt}>{hours(start)}</time>;
  if (blocked) return <div className="schedule-event blocked" style={style} title={details}>
    <span className={mobile ? 'agenda-time' : 'event-time'}>{time}</span>
    <div className={mobile ? 'agenda-event' : 'event-copy'}><strong>{title}</strong><span className="event-meta">{details}</span></div>
  </div>;
  return <button type="button" className={'schedule-event ' + kind} style={style} onClick={() => onSelect(item)}
    aria-haspopup="dialog" aria-label={`${title}, ${classClock(item.startsAt)}, ${kindLabel}, detalii și participanți`}
    title={[title, details].join(' · ')}>
    <span className={mobile ? 'agenda-time' : 'event-time'}>{time}{!mobile && <span>{count?.count ?? '—'}/{item.capacity}</span>}</span>
    <span className={mobile ? 'agenda-event' : 'event-copy'}><strong>{mobile ? title : compactTitle}</strong>
      <span className="event-meta">{mobile ? [kindLabel, details].filter(Boolean).join(' · ') : compactDetails}</span>
    </span>
  </button>;
}

export default function ManagerCalendar({ days, day, onDay, occurrences, blocks, occupancy, labels, onSelect }) {
  const today = localDate();
  const items = [...occurrences, ...blocks.map(item => ({ ...item, blocked: true }))];
  const columns = days.map(date => layoutDay(items, date));
  const { first, last } = timeAxis(columns.flat());
  const span = last - first;
  const daily = columns[days.indexOf(day)] ?? [];
  const event = (row, mobile = false) => <Event key={row.item.id} row={row} mobile={mobile} axisStart={first}
    labels={labels} occupancy={occupancy} onSelect={onSelect} />;
  return <>
    <div className="weekly" aria-label="Calendar săptămânal pe ore">
      <div className="week-corner">Ora</div>
      {days.map((date, index) => <div key={date} className="week-day" style={{ gridColumn: index + 2 }}
        aria-current={date === today ? 'date' : undefined}><span>{daysLong[index]}</span><b>{dayNumber(date)}</b></div>)}
      <div className="hour-labels">{Array.from({ length: span }, (_, index) =>
        <time key={index}>{hours(60 * (first + index))}</time>)}</div>
      {columns.map((rows, index) => <div className={'week-column' + (days[index] === today ? ' current' : '')}
        key={days[index]} style={{ gridColumn: index + 2, minHeight: 'calc(' + span + ' * var(--hour-size))' }}>
        {rows.map(row => event(row))}
      </div>)}
    </div>
    <div className="daily">
      <div className="calendar"><div className="days" role="group" aria-label="Zile din săptămână">
        {days.map((date, index) => <button key={date} className="day" type="button" aria-pressed={day === date}
          aria-current={date === today ? 'date' : undefined} aria-label={formatDay(date, { weekday: 'long', month: 'long', day: 'numeric' })}
          onClick={() => onDay(date)}><span>{daysShort[index]}</span><b>{dayNumber(date)}</b></button>)}
      </div></div>
      <h3 id="agenda-title">{capitalize(formatDay(day, { weekday: 'long', day: 'numeric', month: 'long' }))}</h3>
      <div className="daily-agenda" aria-labelledby="agenda-title">{daily.length ? daily.map(row => event(row, true))
        : <p className="empty">Nicio clasă sau blocaj în această zi.</p>}</div>
    </div>
  </>;
}
