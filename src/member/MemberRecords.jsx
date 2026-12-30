import React from 'react';
import { Badge, dateObject, dayLabel, LoadState } from './MemberAgenda.jsx';
import { classClock, formatDay, localDate } from '../studio/http.js';

const groups = {
  confirmed: ['Rezervări viitoare', 'Nu ai rezervări viitoare.'],
  pending: ['În așteptarea plății', 'Nu ai cereri în așteptarea plății.'],
  history: ['Istoric', 'Nu ai clase în istoricul rezervărilor.'],
  cancelled: ['Rezervări anulate', 'Nu ai rezervări anulate.'],
};

function ticketGroup(row) {
  if (row.cancelledAt) return 'cancelled';
  if (row.paymentPending) return 'pending';
  return Date.parse(row.startsAt) > Date.now() ? 'confirmed' : 'history';
}

function Ticket({ row, group, title, access, onCancel }) {
  const date = localDate(new Date(row.startsAt));
  const tag = group === 'cancelled' ? ['rose', '× Anulată'] : group === 'pending' ? ['warm', '◷ În așteptarea plății']
    : group === 'confirmed' ? ['sage', '✓ Confirmată']
      : row.attendanceStatus === 'PRESENT' ? ['sage', '✓ Participată']
        : row.attendanceStatus === 'NO_SHOW' ? ['rose', 'Neprezentare'] : ['', 'Prezență neconfirmată'];
  return <article className="ticket">
    <time className="ticket-date" dateTime={date} aria-label={dayLabel(date)}>
      <b>{dateObject(date).getUTCDate()}</b><span>{formatDay(date, { month: 'short' })}</span>
    </time>
    <div className="ticket-copy">
      <strong>{title}</strong>
      <p className="small muted">{classClock(row.startsAt)} · {row.durationMinutes} min</p>
      <p className="small muted">{row.singleSession ? 'Ședință punctuală · ' + row.singleSession.price + ' ' + row.singleSession.currency : access ?? 'Abonament'}</p>
      <Badge tone={tag[0]}>{tag[1]}</Badge>
      {group === 'pending' && <p className="small muted">Achită integral la recepție pentru a confirma locul.</p>}
      {group !== 'cancelled' && Date.parse(row.startsAt) > Date.now() &&
        <button type="button" className="button" onClick={() => onCancel(row)}>Anulează rezervarea</button>}
    </div>
  </article>;
}

export function Reservations({ result, services, planFor, retry, onCancel }) {
  const rows = result.data?.reservations ?? [];
  return <section className="member-section" id="rezervari" aria-labelledby="reservations-title">
    <h2 id="reservations-title" tabIndex={-1}>Rezervările mele</h2>
    <LoadState result={result} retry={retry} fallback="Nu am putut încărca rezervările.">
      <div id="reservation-groups">
        {Object.entries(groups).map(([group, [title, empty]]) => {
          const selected = rows.filter(row => ticketGroup(row) === group);
          return <section className="ticket-group" key={group}>
            <h3>{title}</h3>
            {selected.length ? selected.map(row => <Ticket key={row.id} row={row} group={group}
              title={services.get(row.serviceId)?.name ?? 'Clasă Pilates'} access={planFor(row.subscriptionId)} onCancel={onCancel} />)
              : <p className="empty">{empty}</p>}
          </section>;
        })}
      </div>
    </LoadState>
  </section>;
}

export function waitStatus(entry, now) {
  return entry.status === 'OFFERED' && Date.parse(entry.expiresAt) <= now ? 'EXPIRED' : entry.status;
}

export function entryTime(entry) {
  return entry.notices?.at(-1)?.classStartsAt;
}

const waitLabels = {
  OFFERED: ['sage', '✧ Loc oferit'], WAITING: ['warm', '◷ În așteptare'],
  EXPIRED: ['', 'Ofertă expirată'], REVOKED: ['', 'Ofertă revocată'],
  WITHDRAWN: ['', 'Înscriere retrasă'], CONFIRMED: ['sage', '✓ Confirmată'],
};
const deadline = new Intl.DateTimeFormat('ro-RO', { timeZone: 'Europe/Bucharest', dateStyle: 'long', timeStyle: 'short' });

export function Waitlist({ result, classes, services, pending, now, retry, onOffer, onWithdraw }) {
  const rows = result.data?.entries ?? [];
  return <section className="member-section" id="asteptare" aria-labelledby="waitlist-title">
    <h2 id="waitlist-title" tabIndex={-1}>Lista de așteptare</h2>
    <LoadState result={result} retry={retry} fallback="Nu am putut încărca lista de așteptare.">
      <div className="waitlist">
        {rows.length ? [...rows].sort((a, b) => Number(waitStatus(b, now) === 'OFFERED') - Number(waitStatus(a, now) === 'OFFERED'))
          .map(entry => {
            const status = waitStatus(entry, now);
            const [tone, label] = waitLabels[status] ?? ['', 'Înscriere'];
            const row = classes.get(entry.occurrenceId);
            const starts = row?.startsAt ?? entryTime(entry);
            const offered = status === 'OFFERED';
            const paymentPending = pending.has(entry.occurrenceId);
            return <article className={'wait-entry' + (offered ? ' featured' : '')} key={entry.id}>
              <Badge tone={tone}>{label}</Badge>
              <h3>{services.get(row?.serviceId)?.name ?? 'Clasă din lista de așteptare'}</h3>
              {starts && <p className="small muted">{dayLabel(localDate(new Date(starts)))} · {classClock(starts)}
                {row?.durationMinutes && ' · ' + row.durationMinutes + ' min'}</p>}
              {offered && <p className="deadline">{paymentPending ? 'Achită integral până la' : 'Confirmă până la'}{' '}
                <time dateTime={entry.expiresAt}>{deadline.format(new Date(entry.expiresAt))}</time>.</p>}
              {(offered || status === 'WAITING') && <div className="actions">
                {offered && !paymentPending && <button className="button primary" type="button"
                  onClick={() => onOffer(entry, row)}>Confirmă oferta</button>}
                <button className="button secondary" type="button" onClick={() => onWithdraw(entry, offered)}>
                  {offered ? 'Refuză oferta' : 'Retrage înscrierea'}
                </button>
              </div>}
            </article>;
          }) : <p className="empty">Nu ai înscrieri pe lista de așteptare.</p>}
      </div>
    </LoadState>
  </section>;
}
