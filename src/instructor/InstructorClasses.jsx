import React, { useEffect, useRef, useState } from 'react';
import { StudioDialog } from '../studio/Editorial.jsx';
import { addDays, api, classClock, formatDay, localDate, weekStart } from '../studio/http.js';
import { instructorError, ReadState, useInstructorQuery } from './InstructorData.jsx';

function classState(row, now, closedAt) {
  if (row.cancelledAt) return ['Anulată', 'rose'];
  if (closedAt) return ['Prezențe închise', 'sage'];
  if (Date.parse(row.endsAt) <= now) return ['Terminată', 'warm'];
  if (Date.parse(row.startsAt) <= now) return ['În desfășurare', 'sage'];
  return ['Programată', ''];
}

const attendanceStates = {
  PRESENT: ['Prezent', 'sage'],
  NO_SHOW: ['Neprezentat', 'rose'],
};
const localSpan = row => classClock(row.startsAt) + '–' + classClock(row.endsAt);

function Status({ state: [label, tone] }) {
  return <span className={'badge ' + tone}>{label}</span>;
}

function ClassDetail({ row, now, roster, onClosed, detail }) {
  const path = '/classes/' + row.id + '/attendance';
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [closureUnavailable, setClosureUnavailable] = useState(false);
  const key = useRef(null);
  const request = useRef(null);
  const closeButton = useRef(null);
  const closedAt = roster.data?.closedAt;
  const ended = Date.parse(row.endsAt) <= now;
  const canClose = ended && !row.cancelledAt && roster.data && !closedAt && !closureUnavailable;

  useEffect(() => () => request.current?.abort(), []);

  function dismiss() {
    if (request.current) return;
    setConfirming(false);
    window.requestAnimationFrame(() => closeButton.current?.focus());
  }

  async function closeAttendance() {
    if (request.current || !canClose) return;
    const controller = new AbortController();
    request.current = controller;
    key.current ??= crypto.randomUUID();
    setBusy(true);
    setError('');
    try {
      const result = await api(path + '/close', { method: 'POST', body: {},
        idempotencyKey: key.current, signal: controller.signal });
      if (controller.signal.aborted) return;
      key.current = null;
      setConfirming(false);
      setNotice(`Prezențele au fost închise la ${classClock(result.closedAt)}. Prezenți: ${result.present}. Neprezentări: ${result.noShows}.`);
      onClosed(result.closedAt);
      roster.reload();
      window.requestAnimationFrame(() => detail.current?.focus({ preventScroll: true }));
    } catch (failure) {
      if (controller.signal.aborted) return;
      if (failure.status && failure.status < 500) key.current = null;
      setConfirming(false);
      if (failure.code === 'CLASS_CLOSED' || failure.code === 'CLOSURE_UNAVAILABLE') {
        setClosureUnavailable(failure.code === 'CLOSURE_UNAVAILABLE');
        setError(failure.code === 'CLASS_CLOSED' ? 'Prezențele au fost deja închise. Lista se actualizează.'
          : 'Prezențele acestei clase nu pot fi închise.');
        roster.reload();
      } else {
        setError(instructorError(failure, 'Prezențele nu au putut fi închise. Încearcă din nou.'));
      }
      window.requestAnimationFrame(() => detail.current?.focus({ preventScroll: true }));
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  const participants = roster.data?.reservations ?? [];
  return <section className="instructor-panel instructor-detail" id="class-detail" ref={detail}
    tabIndex={-1} aria-labelledby="class-title">
    <div className="instructor-panel-head">
      <div><p className="small muted">Detaliul clasei</p><h2 id="class-title">{row.serviceName}</h2></div>
      <Status state={classState(row, now, closedAt)} />
    </div>
    <p className="muted">{formatDay(localDate(new Date(row.startsAt)), {
      weekday: 'long', day: 'numeric', month: 'long',
    })} · {localSpan(row)}</p>
    <p className="small muted">{row.roomName} · {row.capacity} {row.capacity === 1 ? 'loc' : 'locuri'}</p>
    {row.cancelledAt ? <p className="empty">Clasa a fost anulată.</p> : <>
      <div className="instructor-roster-head">
        <h3>Participanți confirmați</h3>
        <button className="button secondary" type="button" disabled={roster.pending || busy}
          onClick={roster.reload}>Actualizează</button>
      </div>
      <ReadState result={roster} loading="Se încarcă participanții…" failure="Participanții nu au putut fi încărcați.">
        {participants.length ? <ul className="instructor-list instructor-roster">{participants.map(person =>
          <li key={person.reservationId}>
            <span>{[person.firstName, person.lastName].filter(Boolean).join(' ') || 'Nume indisponibil'}</span>
            <Status state={attendanceStates[person.status] ?? ['Prezență neconfirmată', 'warm']} />
          </li>)}</ul> : <p className="empty" role="status">Clasa nu are participanți confirmați.</p>}
      </ReadState>
      {closedAt && !notice && <p className="small muted">Prezențe închise la {classClock(closedAt)}.</p>}
      {!ended && <p className="small muted">Închiderea este disponibilă după terminarea clasei.</p>}
      {canClose && <p className="small muted">Clasa s-a terminat. Verifică prezențele înainte de închidere.</p>}
      {error && <p className="inline-message error" role="alert">{error}</p>}
      {notice && <p className="inline-message success" role="status">{notice}</p>}
      {canClose && <button className="button primary" ref={closeButton} type="button" disabled={busy}
        onClick={() => setConfirming(true)}>Închide prezențele</button>}
    </>}
    {confirming && <StudioDialog onDismiss={dismiss}>
      <div className="dialog-body instructor-confirmation">
        <h2 id="dialog-title">Închizi prezențele clasei?</h2>
        <p>Rezervările confirmate fără prezență înregistrată vor fi marcate drept neprezentări.</p>
        <div className="actions">
          <button className="button secondary" type="button" disabled={busy} onClick={dismiss}>Renunță</button>
          <button className="button primary" type="button" disabled={busy} onClick={closeAttendance}>
            {busy ? 'Se închid prezențele…' : 'Confirmă închiderea'}
          </button>
        </div>
      </div>
    </StudioDialog>}
  </section>;
}

export default function InstructorClasses() {
  const [week, setWeek] = useState(weekStart);
  const [selectedId, setSelectedId] = useState(null);
  const [closed, setClosed] = useState({});
  const [now, setNow] = useState(Date.now);
  const detail = useRef(null);
  const through = addDays(week, 6);
  const agenda = useInstructorQuery(`/classes?from=${week}&through=${through}`);
  const classes = agenda.data?.occurrences ?? [];
  const selected = classes.find(row => row.id === selectedId) ?? classes[0];
  const roster = useInstructorQuery(selected && !selected.cancelledAt ? '/classes/' + selected.id + '/attendance' : null);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  function select(id) {
    setSelectedId(id);
    if (window.matchMedia('(max-width: 48rem)').matches) {
      window.requestAnimationFrame(() => detail.current?.focus());
    }
  }

  function changeWeek(next) {
    setSelectedId(null);
    setWeek(next);
  }

  const days = Map.groupBy(classes, row => localDate(new Date(row.startsAt)));
  return <section className="instructor-columns" aria-label="Programul instructorului">
    <div className="instructor-panel">
      <div className="instructor-panel-head">
        <div><h2>Săptămâna mea</h2><p className="small muted">{formatDay(week)} – {formatDay(through)}</p></div>
        <div className="week-controls" role="group" aria-label="Navigare în program">
          <button className="button secondary icon" type="button" aria-label="Săptămâna anterioară"
            onClick={() => changeWeek(addDays(week, -7))}>‹</button>
          <button className="button secondary" type="button" onClick={() => changeWeek(weekStart())}>Astăzi</button>
          <button className="button secondary icon" type="button" aria-label="Săptămâna următoare"
            onClick={() => changeWeek(addDays(week, 7))}>›</button>
        </div>
      </div>
      <ReadState result={agenda} loading="Se încarcă programul…" failure="Programul nu a putut fi încărcat.">
        {classes.length ? <div className="instructor-list">{[...days].map(([day, rows]) =>
          <React.Fragment key={day}>
            <h3>{formatDay(day, { weekday: 'long', day: 'numeric', month: 'long' })}</h3>
            {rows.map(row => <button key={row.id} type="button" className="instructor-class"
              aria-pressed={selected?.id === row.id} onClick={() => select(row.id)}>
              <span className="time">{classClock(row.startsAt)}</span>
              <span><strong>{row.serviceName}</strong><small>{localSpan(row)} · {row.roomName}</small></span>
              <Status state={classState(row, now, selected?.id === row.id ? roster.data?.closedAt ?? closed[row.id] : closed[row.id])} />
            </button>)}
          </React.Fragment>)}</div> : <p className="empty" role="status">Nu ai clase programate în această săptămână.</p>}
      </ReadState>
    </div>
    {selected && <ClassDetail key={selected.id} row={selected} now={now} roster={roster} detail={detail}
      onClosed={closedAt => setClosed(previous => ({ ...previous, [selected.id]: closedAt }))} />}
  </section>;
}
