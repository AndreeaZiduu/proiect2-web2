import React from 'react';
import studioPhoto from '../../docs/design/assets/ama-pilates-studio.png';
import groupPhoto from '../../docs/design/assets/member-editorial-reformer-group.png';
import { addDays, classClock, errorMessage, formatDay, localDate } from '../studio/http.js';

export const classImage = service => service?.type === 'GROUP' ? groupPhoto : studioPhoto;
export const dateObject = date => new Date(date + 'T12:00:00Z');
export const dayLabel = date => {
  const label = formatDay(date, { weekday: 'long', month: 'long', day: 'numeric' });
  return label[0].toLocaleUpperCase('ro-RO') + label.slice(1);
};
const range = new Intl.DateTimeFormat('ro-RO', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' });
const wideDays = ['Luni', 'Marți', 'Miercuri', 'Joi', 'Vineri', 'Sâmbătă', 'Duminică'];
const shortDays = ['Lu', 'Ma', 'Mi', 'Jo', 'Vi', 'Sâ', 'Du'];

export function MemberIntro() {
  return <section className="intro" aria-labelledby="title">
    <div className="intro-copy">
      <p className="studio-label">AMA Pilates Studio</p>
      <h1 id="title" tabIndex={-1}>Un moment <em>pentru tine.</em></h1>
      <p className="intro-description">Alege o clasă de Pilates în ritmul tău.</p>
      <a className="button primary" href="#program">Descoperă programul <span aria-hidden="true">↓</span></a>
    </div>
    <figure className="intro-visual"><img src={studioPhoto} alt="Un aparat Reformer într-un interior luminos" /></figure>
  </section>;
}

export function Badge({ tone = '', children }) {
  return <span className={'badge ' + tone}>{children}</span>;
}

export function Availability({ row }) {
  if (row.bookingState === 'closed' || new Date(row.startsAt) <= new Date()) return <Badge>Clasă începută</Badge>;
  if (row.availableSeats == null) return <Badge>Disponibilitate neconfirmată</Badge>;
  if (row.availableSeats === 0) return <Badge tone="warm">Complet ocupată</Badge>;
  if (row.bookingState === 'waitlist') return <Badge tone="warm">Prioritate pentru lista de așteptare</Badge>;
  return <Badge tone="sage">{row.availableSeats === 1 ? '1 loc liber' : row.availableSeats + ' locuri libere'}</Badge>;
}

function ClassCard({ row, service, reservation, entry, onOpen }) {
  const label = service?.name ?? 'Clasă Pilates';
  const time = <time className="time" dateTime={row.startsAt}>{classClock(row.startsAt)}</time>;
  const closed = row.bookingState === 'closed' || +new Date(row.startsAt) <= Date.now();
  const join = row.bookingState === 'waitlist';
  let action;
  if (reservation || entry) {
    action = <a className="button secondary" href={reservation ? '#rezervari' : '#asteptare'}>
      {reservation ? 'Vezi rezervarea' : entry.status === 'OFFERED' ? 'Vezi oferta' : 'Vezi înscrierea'}<span aria-hidden="true">→</span>
    </a>;
  } else if (closed) {
    action = <button className="button secondary" type="button" disabled>Clasă începută</button>;
  } else {
    const buttonLabel = join ? 'Înscrie-te pe listă' : 'Rezervă clasa';
    action = <button className={'button ' + (join ? 'secondary' : 'primary')} type="button"
      aria-label={buttonLabel + ' · ' + label + ' · ' + classClock(row.startsAt)} aria-haspopup="dialog"
      onClick={() => onOpen(join ? 'join' : 'book', row)}>{buttonLabel}<span aria-hidden="true">→</span></button>;
  }
  return <article className="member-class-card">
    <div className="class-media"><img className={'class-photo ' + (service?.type === 'GROUP' ? 'group' : 'solo')} src={classImage(service)} alt="" />{time}</div>
    <span className="list-time">{time}</span>
    <div className="class-info"><div><h3>{label}</h3>
      <div className="class-meta"><span className="small muted">{row.durationMinutes} min</span>
        {reservation ? <Badge tone={reservation.paymentPending ? 'warm' : 'sage'}>
          {reservation.paymentPending ? 'În așteptarea plății' : 'Rezervată'}
        </Badge> : entry ? <Badge tone={entry.status === 'OFFERED' ? 'sage' : 'warm'}>
          {entry.status === 'OFFERED' ? 'Loc oferit' : 'În așteptare'}
        </Badge> : <Availability row={row} />}
      </div>
    </div>{action}</div>
  </article>;
}

export function LoadState({ result, retry, fallback, children }) {
  if (result.pending) return <p className="empty" role="status">Se încarcă…</p>;
  if (result.error) return <div className="inline-message error" role="alert">
    <p>{errorMessage(result.error, fallback)}</p>
    <button className="button secondary" type="button" onClick={retry}>Încearcă din nou</button>
  </div>;
  return children;
}

export default function MemberAgenda({ week, day, onDay, onWeek, onToday, compact, onCompact, calendar, catalog,
  reservations, entries, onOpen, retry }) {
  const days = Array.from({ length: 7 }, (_, index) => addDays(week, index));
  const rows = (calendar.data?.occurrences ?? []).filter(row => localDate(new Date(row.startsAt)) === day);
  const free = rows.filter(row => row.bookingState === 'direct' && row.availableSeats > 0).length;
  return <section className="program" id="program" aria-labelledby="program-title">
    <div className="section-head">
      <h2 id="program-title" tabIndex={-1}>Programul claselor</h2>
      <div className="week-controls" role="group" aria-label="Navigare în calendar">
        <button type="button" className="button secondary" onClick={onToday}>Astăzi</button>
        <button type="button" className="button secondary icon" aria-label="Săptămâna anterioară" onClick={() => onWeek(-7)}>‹</button>
        <button type="button" className="button secondary icon" aria-label="Săptămâna următoare" onClick={() => onWeek(7)}>›</button>
      </div>
    </div>
    <div className="calendar"><p className="week-range">{range.formatRange(dateObject(week), dateObject(days[6]))}</p>
      <div className="days" role="group" aria-label="Zile din săptămână">
        {days.map((date, index) => <button key={date} type="button" className="day" aria-label={dayLabel(date)}
          aria-pressed={day === date} aria-current={date === localDate() ? 'date' : undefined} onClick={() => onDay(date)}>
          <span className="day-wide">{wideDays[index]}</span>
          <span className="day-narrow" aria-hidden="true">{shortDays[index]}</span>
          <b>{dateObject(date).getUTCDate()}</b>
        </button>)}
      </div>
    </div>
    <div className="agenda-head">
      <div><h3 id="date-label">{dayLabel(day)}</h3><p className="muted small" aria-live="polite">
        {calendar.data && (rows.length === 0 ? 'Nicio clasă' : (rows.length === 1 ? '1 clasă' : rows.length + ' clase') + ' · ' + free + ' cu locuri libere')}
      </p></div>
      <div className="view-controls" role="group" aria-label="Afișarea programului">
        <button type="button" className="button" aria-pressed={!compact} onClick={() => onCompact(false)}>Carduri</button>
        <button type="button" className="button" aria-pressed={compact} onClick={() => onCompact(true)}>Compact</button>
      </div>
    </div>
    <LoadState result={calendar} retry={retry} fallback="Nu am putut încărca programul.">
      <div id="classes" className={'classes' + (compact ? ' compact' : '')} aria-labelledby="date-label">
        {rows.length ? rows.map(row => <ClassCard key={row.id} row={row} service={catalog.get(row.serviceId)}
          reservation={reservations.get(row.id)} entry={entries.get(row.id)} onOpen={onOpen} />)
          : <p className="empty">Nu sunt clase programate în această zi. Alege o altă zi din calendar.</p>}
      </div>
    </LoadState>
  </section>;
}
