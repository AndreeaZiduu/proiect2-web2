import React, { useEffect, useRef, useState } from 'react';
import { StudioDialog } from '../studio/Editorial.jsx';
import { addDays, classClock, formatDay, localDate } from '../studio/http.js';
import { Feedback, Field, Result, price, useManagerAction as useAction,
  useManagerData as useData } from '../manager/ManagerData.jsx';
import { MemberLookup, plansFrom, ReceiptLink } from './ReceptionistData.jsx';
import ReceptionistQr from './ReceptionistQr.jsx';

const statuses = {
  PRESENT: ['sage', 'Prezent'],
  NO_SHOW: ['rose', 'Neprezentat'],
};
const classHours = row => classClock(row.startsAt) + '–' + classClock(row.endsAt);
const MINUTE = 60000;

function availableForCheckIn(row, now) {
  const offset = now - Date.parse(row.startsAt);
  return !row.cancelledAt && offset >= -15 * MINUTE && offset <= 10 * MINUTE;
}

function classState(row, now) {
  if (row.cancelledAt) return ['rose', 'Anulată'];
  if (availableForCheckIn(row, now)) return ['sage', 'Check-in disponibil'];
  if (now >= Date.parse(row.endsAt)) return ['', 'Terminată'];
  if (now >= Date.parse(row.startsAt)) return ['sage', 'În desfășurare'];
  return ['warm', 'Programată'];
}

function Badge({ state: [tone, label] }) {
  return <span className={'badge ' + tone}>{label}</span>;
}

function BookingOptions({ row, member, catalog, completed, onBusy }) {
  const [options, setOptions] = useState(null);
  const [choice, setChoice] = useState('');
  const quote = useAction();
  const booking = useAction();
  const path = '/classes/' + row.id;
  const plans = plansFrom(catalog);

  useEffect(() => onBusy(quote.busy || booking.busy), [quote.busy, booking.busy, onBusy]);

  function load() {
    void quote.run(path + '/booking-options', { memberId: member.id }, result => {
      setOptions(result);
      setChoice(result.automaticSubscriptionId ? 'auto' : '');
    });
  }

  return <div className="reception-stack">
    <strong>{member.email}</strong>
    {!options ? <>
      <button className="button secondary" type="button" disabled={quote.busy} onClick={load}>
        {quote.busy ? 'Se verifică accesul…' : 'Verifică opțiunile de acces'}
      </button>
      <Feedback error={quote.error} />
    </> : !options.subscriptions.length && !options.singleSessions.length ?
      <p className="empty" role="status">Membrul nu are opțiuni eligibile pentru această clasă.</p> :
      <form className="access-form" onSubmit={event => {
        event.preventDefault();
        if (!choice) return;
        const [type, id] = choice.split(':');
        const access = type === 'single' ? { singleSessionPlanId: id } : type === 'subscription' ? { selectedId: id } : {};
        void booking.run(path + '/reservations', { memberId: member.id, ...access }, result =>
          completed(result.paymentPending ? 'Cerere în așteptarea plății integrale.' : 'Rezervarea a fost confirmată.'));
      }}>
        <Field label="Modalitate de acces">
          <select required disabled={booking.busy} value={choice} onChange={event => setChoice(event.target.value)}>
            <option value="">Alege accesul</option>
            {options.automaticSubscriptionId && <option value="auto">Abonament ales automat</option>}
            {options.subscriptions.map(item => <option key={item.id} value={'subscription:' + item.id}>
              {plans.find(plan => plan.id === item.planId)?.name ?? 'Abonament eligibil'}
              {item.remaining != null && ' · ' + item.remaining + ' ședințe'}
            </option>)}
            {options.singleSessions.map(item => <option key={item.planId} value={'single:' + item.planId}>
              {plans.find(plan => plan.id === item.planId)?.name ?? 'Ședință punctuală'} · {price(item.price, item.currency)}
            </option>)}
          </select>
        </Field>
        {choice.startsWith('single:') && <p className="small muted">Locul se confirmă după încasarea integrală.</p>}
        <Feedback error={booking.error} />
        {booking.error && <button className="button secondary" type="button" disabled={quote.busy || booking.busy}
          onClick={load}>Verifică din nou opțiunile</button>}
        <button className="button primary" disabled={!choice || booking.busy || quote.busy}>
          {choice.startsWith('single:') ? 'Trimite cererea punctuală' : 'Confirmă rezervarea'}
        </button>
      </form>}
  </div>;
}

const cancellationEffects = {
  CANCEL_REQUEST: 'Cererea în așteptarea plății va fi anulată.',
  REFUND_DUE: 'Rezervarea va fi anulată și se va înregistra o obligație de restituire.',
  PAYMENT_RETAINED: 'Rezervarea va fi anulată, iar plata rămâne încasată.',
  CREDIT_RESTORED: 'Rezervarea va fi anulată, iar creditul va fi restituit.',
  CREDIT_RETAINED: 'Rezervarea va fi anulată, iar creditul va fi reținut.',
};

function reservationLabel(item) {
  const reference = item.id.slice(0, 8).toUpperCase();
  if (!item.paymentPending) return 'Rezervare confirmată · ' + reference;
  return 'Cerere neplătită · ' + reference + ' · ' + price(item.singleSession.price, item.singleSession.currency);
}

function ReservationDialog({ kind, row, roster, pending, catalog, reload, onClose, completed }) {
  const [member, setMember] = useState(null);
  const [selectedId, setSelectedId] = useState('');
  const [quote, setQuote] = useState(null);
  const [bookBusy, setBookBusy] = useState(false);
  const [refreshNotice, setRefreshNotice] = useState('');
  const action = useAction();
  const collect = kind === 'collect';
  const booking = kind === 'book';
  const cancellation = kind === 'cancel';
  const requests = pending.data?.requests ?? [];
  const confirmed = (roster.data?.reservations ?? []).map(item => ({ ...item, id: item.reservationId }));
  const possible = collect ? requests : [...new Map([...requests, ...confirmed].map(item => [item.id, item])).values()];
  const matches = member ? possible.filter(item => item.memberId === member.id) : [];
  const selected = matches.length === 1 ? matches[0] : matches.find(item => item.id === selectedId);
  const currentQuote = selected?.id === quote?.id ? quote : null;
  const title = collect ? 'Înregistrează încasarea punctuală' : booking ? 'Rezervă pentru membru' : 'Anulează în numele membrului';

  function identify(next) {
    setMember(next);
    setSelectedId('');
    setQuote(null);
    setRefreshNotice('');
  }

  function refreshFailure(failure) {
    if (!['CANCELLATION_STALE', 'PAYMENT_REQUEST_STALE', 'KEY_CONFLICT', 'ALREADY_CANCELLED'].includes(failure.code)) return false;
    setQuote(null);
    setSelectedId('');
    setRefreshNotice(cancellation
      ? 'Situația rezervării s-a schimbat. Verifică noul efect înainte de a confirma anularea.'
      : 'Cererea s-a schimbat. Verifică lista actualizată înainte de a confirma încasarea.');
    reload();
    return true;
  }

  function confirm(event) {
    event.preventDefault();
    if (!selected || (collect && !selected.requestVersion)) return;
    const path = '/reservations/' + selected.id;
    const memberId = member.id;
    if (cancellation && !currentQuote) {
      setRefreshNotice('');
      void action.run(path + '/cancel/preview', { memberId },
        result => setQuote({ ...result, id: selected.id }), 'POST', refreshFailure);
      return;
    }
    const body = collect ? { memberId, requestVersion: selected.requestVersion }
      : { memberId, cancellationVersion: currentQuote.cancellationVersion };
    void action.run(path + (collect ? '/single-session/collections' : '/cancel'), body, result =>
      completed(collect ? 'Încasare confirmată. Rezervarea este disponibilă.' : 'Rezervarea sau cererea a fost anulată.',
        collect ? result.entryId : null), 'POST', refreshFailure);
  }

  const sources = collect ? [pending] : [roster, pending];
  return <StudioDialog onDismiss={() => { if (!action.busy && !bookBusy) onClose(); }}>
    <div className="dialog-body reception-stack">
      <h2 id="dialog-title">{title}</h2>
      <p className="small muted">{row.serviceName} · {formatDay(localDate(new Date(row.startsAt)))} · {classHours(row)} · {row.roomName}</p>
      {refreshNotice && <p className="inline-message" role="status">{refreshNotice}</p>}
      {!member && <MemberLookup onMember={identify} />}
      {member && booking && <BookingOptions row={row} member={member} catalog={catalog} completed={completed} onBusy={setBookBusy} />}
      {member && !booking && <>
        <strong>{member.email}</strong>
        {sources.map((source, index) => <Result key={index} result={source} retry={() => {
          setQuote(null);
          reload();
        }} />)}
        {matches.length === 0 && sources.every(source => !source.pending && !source.error) &&
          <p className="empty">Nu există o înregistrare eligibilă pentru acest membru la clasa selectată.</p>}
        {matches.length > 0 && <form className="access-form" onSubmit={confirm}>
          {matches.length > 1 && <Field label="Înregistrare">
            <select value={selectedId} required disabled={action.busy} onChange={event => {
              setSelectedId(event.target.value);
              setQuote(null);
            }}>
              <option value="">Alege rezervarea sau cererea</option>
              {matches.map(item => <option key={item.id} value={item.id}>{reservationLabel(item)}</option>)}
            </select>
          </Field>}
          {selected && <>
            <p className="small muted">{reservationLabel(selected)}</p>
            {collect && <label className="choice">
              <input key={selected.id} type="checkbox" required disabled={action.busy} /> Am încasat integral suma indicată.
            </label>}
            {currentQuote && <p className="inline-message" role="status">{cancellationEffects[currentQuote.effect]}</p>}
            <button type="submit" className="button primary" disabled={action.busy || (collect && !selected.requestVersion)}>
              {collect ? 'Confirmă încasarea' : currentQuote ? 'Confirmă anularea' : 'Verifică efectul anulării'}
            </button>
          </>}
          <Feedback error={action.error} />
        </form>}
      </>}
      {member && <button className="button secondary" type="button" disabled={action.busy || bookBusy}
        onClick={() => identify(null)}>Caută alt membru</button>}
    </div>
  </StudioDialog>;
}

export default function ReceptionistSchedule({ catalog }) {
  const [day, setDay] = useState(localDate);
  const [selectedId, setSelectedId] = useState(null);
  const [revision, setRevision] = useState(0);
  const [dialog, setDialog] = useState(null);
  const [notice, setNotice] = useState(null);
  const [now, setNow] = useState(Date.now);
  const detail = useRef(null);
  const [agendaRevision, setAgendaRevision] = useState(0);
  const agenda = useData('/classes?from=' + day + '&through=' + day, agendaRevision);
  const rows = agenda.data?.occurrences ?? [];
  const row = rows.find(item => item.id === selectedId) ?? rows[0];
  const future = row && !row.cancelledAt && Date.parse(row.startsAt) > now;
  const path = row && !row.cancelledAt ? '/classes/' + row.id : null;
  const roster = useData(path ? path + '/attendance' : null, revision);
  const pending = useData(path && future ? path + '/payment-requests' : null, revision);
  const participants = roster.data?.reservations ?? [];

  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, []);

  const reload = () => setRevision(value => value + 1);
  function changeDay(next) {
    setDay(next);
    setSelectedId(null);
    setDialog(null);
    setNotice(null);
  }
  function select(id) {
    setSelectedId(id);
    setDialog(null);
    setNotice(null);
    if (window.matchMedia('(max-width: 48rem)').matches) window.requestAnimationFrame(() => detail.current?.focus());
  }
  function completed(message, entryId) {
    setDialog(null);
    setNotice({ message, entryId });
    reload();
  }

  return <section className="reception-columns" aria-label="Orar operațional">
    <section className="reception-panel" aria-labelledby="reception-agenda">
      <div className="section-head">
        <div><h2 id="reception-agenda">Agenda claselor</h2><p className="small muted">{formatDay(day, {
          weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
        })}</p></div>
        <div className="week-controls" role="group" aria-label="Navigare în agendă">
          <button type="button" className="button secondary icon" onClick={() => changeDay(addDays(day, -1))} aria-label="Ziua anterioară">‹</button>
          <button type="button" className="button secondary" onClick={() => changeDay(localDate())}>Astăzi</button>
          <button type="button" className="button secondary icon" onClick={() => changeDay(addDays(day, 1))} aria-label="Ziua următoare">›</button>
        </div>
      </div>
      <Result result={agenda} retry={() => setAgendaRevision(value => value + 1)}>
        {rows.length ? <div className="reception-stack">{rows.map(item =>
          <button key={item.id} type="button" className="button secondary reception-class"
            aria-pressed={item.id === row?.id} onClick={() => select(item.id)}>
            <span className="time">{classClock(item.startsAt)}</span>
            <span><strong>{item.serviceName}</strong><small>{classHours(item)} · {item.roomName}</small></span>
            <Badge state={classState(item, now)} />
          </button>)}</div> : <p className="empty" role="status">Nu sunt clase în ziua selectată.</p>}
      </Result>
    </section>
    {row && <section className="reception-panel reception-detail" ref={detail} tabIndex={-1} aria-labelledby="reception-class">
      <div className="section-head">
        <div><p className="small muted">Detaliul clasei</p><h2 id="reception-class">{row.serviceName}</h2></div>
        <Badge state={classState(row, now)} />
      </div>
      <p className="muted">{classHours(row)} · {row.roomName}</p>
      {row.cancelledAt ? <p className="empty">Clasa a fost anulată.</p> : <>
        <div className="section-head"><h3>Participanți confirmați</h3>
          <span className="badge">{roster.data ? participants.length + ' / ' : ''}{row.capacity} locuri</span>
        </div>
        <Result result={roster} retry={reload}>
          {participants.length ? <ul className="reception-stack reception-roster">{participants.map(item =>
            <li className="reception-line" key={item.reservationId}>
              <span>{[item.firstName, item.lastName].filter(Boolean).join(' ') || 'Nume indisponibil'}</span>
              <Badge state={statuses[item.status] ?? ['warm', 'Prezență neconfirmată']} />
            </li>)}</ul> : <p className="empty">Clasa nu are participanți confirmați.</p>}
        </Result>
        <div className="actions">
          {availableForCheckIn(row, now) && !roster.data?.closedAt && <button className="button primary" type="button"
            onClick={() => setDialog('qr')}>Scanează cardul QR</button>}
          {future && <button className="button primary" type="button" onClick={() => setDialog('book')}>Rezervă pentru membru</button>}
          {future && (participants.length > 0 || pending.data?.requests.length > 0) && <button className="button secondary"
            type="button" onClick={() => setDialog('cancel')}>Anulează o rezervare</button>}
          <button className="button secondary" type="button" onClick={reload}>Actualizează participanții</button>
        </div>
        {future && <section className="reception-inset">
          <h3>Cereri în așteptarea plății</h3>
          <Result result={pending} retry={reload}>
            {pending.data?.requests.length ? <>
              <p className="small muted">{pending.data.requests.length === 1 ? '1 cerere' : pending.data.requests.length + ' cereri'}
                {' · Locul se confirmă după încasarea integrală.'}</p>
              <button className="button secondary" type="button" onClick={() => setDialog('collect')}>Identifică și încasează</button>
            </> : <p className="empty">Nicio cerere în așteptarea plății.</p>}
          </Result>
        </section>}
      </>}
      {notice && <div className="reception-stack"><Feedback success={notice.message} /><ReceiptLink entryId={notice.entryId} /></div>}
      {dialog === 'qr' && <ReceptionistQr row={row} onClose={() => setDialog(null)}
        onCheckedIn={() => completed('Prezența a fost înregistrată.')} />}
      {dialog && dialog !== 'qr' && <ReservationDialog kind={dialog} row={row} roster={roster} pending={pending}
        catalog={catalog} reload={reload} onClose={() => setDialog(null)} completed={completed} />}
    </section>}
  </section>;
}
