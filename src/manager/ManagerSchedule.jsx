import React, { useEffect, useMemo, useRef, useState } from 'react';
import { addDays, api, classClock, errorMessage, formatDay, formatDateTime, localDate, weekStart } from '../studio/http.js';
import { StudioDialog } from '../studio/Editorial.jsx';
import ManagerCalendar, { classKind, scheduleKinds } from './ManagerCalendar.jsx';
import ManagerAttendance from './ManagerAttendance.jsx';
import ManagerPaymentDialog from './ManagerPaymentDialog.jsx';
import { Field, Feedback } from './ManagerData.jsx';

const emptyDraft = { roomId: '', instructorId: '', serviceId: '', date: '', time: '', durationMinutes: '', capacity: '', repeatThrough: '' };

function classState(row) {
  if (row.cancelledAt) return ['Anulată', 'cancelled'];
  const start = new Date(row.startsAt).getTime();
  const end = start + row.durationMinutes * 60000;
  if (Date.now() >= end) return ['Trecută', 'past'];
  if (Date.now() >= start) return ['Începută', 'started'];
  return null;
}

function limitedMap(items, limit, run) {
  const result = Array(items.length);
  let next = 0;
  return Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      result[index] = await run(items[index]);
    }
  })).then(() => result);
}

export default function ManagerSchedule() {
  const [day, setDay] = useState(() => {
    const today = localDate();
    const tomorrow = addDays(today, 1);
    return weekStart(today) === weekStart(tomorrow) ? tomorrow : today;
  });
  const week = weekStart(day);
  const [reloadKey, setReloadKey] = useState(0);
  const days = useMemo(() => Array.from({ length: 7 }, (_, index) => addDays(week, index)), [week]);
  const [occurrences, setOccurrences] = useState([]);
  const [blocks, setBlocks] = useState([]);
  const [occupancy, setOccupancy] = useState({});
  const [options, setOptions] = useState(null);
  const [catalog, setCatalog] = useState(null);
  const [optionsError, setOptionsError] = useState('');
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [optionsRetry, setOptionsRetry] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [selected, setSelected] = useState(null);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [paymentNotice, setPaymentNotice] = useState('');
  const returnFromPayment = useRef(false);
  const classTitle = useRef(null);
  const [roster, setRoster] = useState([]);
  const [rosterLoading, setRosterLoading] = useState(false);
  const [rosterError, setRosterError] = useState('');
  const [formMode, setFormMode] = useState('');
  const [draft, setDraft] = useState(emptyDraft);
  const [repeat, setRepeat] = useState(false);
  const [editingSeries, setEditingSeries] = useState(false);
  const [roomName, setRoomName] = useState('');
  const [blockResource, setBlockResource] = useState('');
  const [cancelTarget, setCancelTarget] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');
  const rosterRequest = useRef(null);

  const services = catalog?.services ?? [];
  const serviceName = id => services.find(service => service.id === id)?.name || 'Serviciu';
  const shortService = (id, dense) => {
    const service = services.find(item => item.id === id);
    if (service?.name === 'Pilates Reformer de grup') return dense ? 'Grup' : 'Reformer grup';
    if (service?.name === 'Pilates Reformer individual') return dense ? '1:1' : 'Reformer 1:1';
    return service?.name ?? 'Serviciu';
  };
  const roomNameFor = id => options?.rooms.find(room => room.id === id)?.name || 'Sală indisponibilă';
  const instructorFor = id => options?.instructors.find(person => person.id === id)?.email || null;

  useEffect(() => {
    const controller = new AbortController();
    setOptionsLoading(true);
    Promise.all([
      api('/schedule-options', { signal: controller.signal }),
      api('/commercial-catalog', { signal: controller.signal }),
    ]).then(([nextOptions, nextCatalog]) => {
      setOptions(nextOptions);
      setCatalog(nextCatalog);
      setOptionsError('');
    }).catch(error => {
      if (error.name !== 'AbortError') setOptionsError(errorMessage(error, 'Nu am putut încărca sălile și instructorii.'));
    }).finally(() => { if (!controller.signal.aborted) setOptionsLoading(false); });
    return () => controller.abort();
  }, [optionsRetry]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError('');
    const query = `?from=${week}&through=${addDays(week, 6)}`;
    Promise.all([api('/classes' + query, { signal: controller.signal }),
      api('/schedule-blocks' + query, { signal: controller.signal })])
      .then(async ([schedule, availability]) => {
        const rows = schedule.occurrences;
        setOccurrences(rows);
        setBlocks(availability.blocks);
        const nextOccupancy = await limitedMap(rows, 4, async row => {
          if (row.cancelledAt) return [row.id, { count: 0 }];
          try {
            const result = await api(`/classes/${row.id}/reservations`, { signal: controller.signal });
            return [row.id, { count: result.reservations.length }];
          } catch (error) {
            if (error.name === 'AbortError') throw error;
            return [row.id, { error: errorMessage(error, 'Nu s-a putut încărca ocuparea.') }];
          }
        });
        if (!controller.signal.aborted) setOccupancy(Object.fromEntries(nextOccupancy));
      }).catch(error => {
        if (error.name !== 'AbortError') setLoadError(errorMessage(error, 'Nu am putut încărca orarul.'));
      }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [week, reloadKey]);

  useEffect(() => () => rosterRequest.current?.abort(), []);

  useEffect(() => {
    if (!paymentOpen && returnFromPayment.current) {
      classTitle.current?.focus();
      returnFromPayment.current = false;
    }
  }, [paymentOpen]);

  function closePayment() {
    returnFromPayment.current = true;
    setPaymentOpen(false);
  }

  async function loadRoster(row) {
    rosterRequest.current?.abort();
    const controller = new AbortController();
    rosterRequest.current = controller;
    setSelected(row);
    setRoster([]);
    setRosterError('');
    setRosterLoading(true);
    try {
      const result = await api(`/classes/${row.id}/reservations`, { signal: controller.signal });
      if (!controller.signal.aborted) {
        setRoster(result.reservations);
        setOccupancy(previous => ({ ...previous, [row.id]: { count: result.reservations.length } }));
      }
    } catch (error) {
      if (!controller.signal.aborted) setRosterError(errorMessage(error, 'Nu am putut încărca participanții.'));
    } finally {
      if (!controller.signal.aborted) setRosterLoading(false);
    }
  }

  function reload() {
    setReloadKey(value => value + 1);
  }

  function startCreate() {
    setSelected(null);
    setRoster([]);
    setDraft({ ...emptyDraft, date: day });
    setRepeat(false);
    setEditingSeries(false);
    setFormMode('class');
    setActionError('');
  }

  function startEdit(series) {
    if (!selected) return;
    setDraft({ roomId: selected.roomId, instructorId: selected.instructorId, serviceId: selected.serviceId,
      date: localDate(new Date(selected.startsAt)), time: classClock(selected.startsAt),
      durationMinutes: String(selected.durationMinutes), capacity: String(selected.capacity), repeatThrough: '' });
    setEditingSeries(series);
    setFormMode('class');
    setActionError('');
  }

  async function saveClass(event) {
    event.preventDefault();
    setBusy(true);
    setActionError('');
    setNotice('');
    const base = { roomId: draft.roomId, instructorId: draft.instructorId, serviceId: draft.serviceId,
      time: draft.time, durationMinutes: Number(draft.durationMinutes), capacity: Number(draft.capacity) };
    try {
      if (selected && formMode === 'class') {
        const body = editingSeries ? base : { ...base, date: draft.date };
        await api(editingSeries ? `/class-series/${selected.seriesId}` : `/classes/${selected.id}`,
          { method: 'PATCH', body });
        setNotice(editingSeries ? 'Seria a fost actualizată. Excepțiile au rămas neschimbate.' : 'Clasa a fost actualizată.');
      } else {
        const body = { ...base, date: draft.date, ...(repeat && draft.repeatThrough ? { repeatThrough: draft.repeatThrough } : {}) };
        await api('/classes', { method: 'POST', body });
        setNotice(repeat ? 'Seria săptămânală a fost creată.' : 'Clasa a fost creată.');
      }
      setFormMode('');
      setSelected(null);
      reload();
    } catch (error) { setActionError(errorMessage(error, 'Nu am putut salva clasa. Verifică datele și conflictele.')); }
    finally { setBusy(false); }
  }

  async function createRoom(event) {
    event.preventDefault();
    setBusy(true);
    setActionError('');
    try {
      await api('/rooms', { method: 'POST', body: { name: roomName } });
      setRoomName('');
      const next = await api('/schedule-options');
      setOptions(next);
      setNotice('Sala a fost adăugată.');
      setFormMode('');
    } catch (error) { setActionError(errorMessage(error, 'Nu am putut adăuga sala.')); }
    finally { setBusy(false); }
  }

  async function createBlock(event) {
    event.preventDefault();
    setBusy(true);
    setActionError('');
    const [kind, id] = blockResource.split(':');
    const body = { date: draft.date, time: draft.time, durationMinutes: Number(draft.durationMinutes),
      [kind === 'room' ? 'roomId' : 'instructorId']: id };
    try {
      await api('/schedule-blocks', { method: 'POST', body });
      setNotice('Intervalul indisponibil a fost înregistrat.');
      setFormMode('');
      setSelected(null);
      reload();
    } catch (error) { setActionError(errorMessage(error, 'Nu am putut bloca intervalul. Verifică suprapunerile.')); }
    finally { setBusy(false); }
  }

  async function cancelClass() {
    if (!cancelTarget) return;
    setBusy(true);
    setActionError('');
    try {
      await api(`/classes/${cancelTarget.id}/cancel`, { method: 'POST', body: {} });
      setNotice('Serverul a confirmat anularea clasei.');
      setCancelTarget(null);
      setSelected(null);
      reload();
    } catch (error) { setActionError(errorMessage(error, 'Nu am putut anula clasa.')); }
    finally { setBusy(false); }
  }

  const canEdit = selected && !classState(selected);
  function openForm(mode) {
    setActionError('');
    setDraft({ ...emptyDraft, date: day });
    setBlockResource('');
    setRoomName('');
    setFormMode(mode);
  }
  function dismiss() {
    if (busy) return;
    if (formMode) setFormMode('');
    else if (cancelTarget) setCancelTarget(null);
    else {
      rosterRequest.current?.abort();
      setSelected(null);
      setPaymentNotice('');
    }
    setActionError('');
  }

  const roomButton = <button className="button" type="button" onClick={() => openForm('room')}>Adaugă sală</button>;
  const blockButton = <button className="button secondary" type="button" onClick={() => openForm('block')}
    disabled={optionsLoading || Boolean(optionsError)}>Blochează interval</button>;
  return <section className="manager-page" id="orar" aria-labelledby="schedule-title">
    <div className="section-head schedule-head">
      <div><h2 id="schedule-title">Calendarul claselor</h2>
        <p className="small muted">{formatDay(week, { day: 'numeric', month: 'long' })} – {formatDay(days[6], { day: 'numeric', month: 'long', year: 'numeric' })}</p></div>
      <div className="week-controls" role="group" aria-label="Navigare în calendar">
        <button className="button secondary" type="button" onClick={() => setDay(localDate())}>Astăzi</button>
        <button className="button secondary icon" type="button" aria-label="Săptămâna anterioară" onClick={() => setDay(addDays(day, -7))}>‹</button>
        <button className="button secondary icon" type="button" aria-label="Săptămâna următoare" onClick={() => setDay(addDays(day, 7))}>›</button>
      </div>
    </div>
    <div className="schedule-tools">
      <div className="actions">
        <button className="button primary" type="button" onClick={startCreate} disabled={optionsLoading || Boolean(optionsError)}>
          <span aria-hidden="true">+</span> Adaugă clasă
        </button>
        <span className="schedule-desktop-action">{blockButton}</span>
        <span className="schedule-desktop-action">{roomButton}</span>
        <details className="manager-options"><summary className="button secondary">Mai multe <span aria-hidden="true">⌄</span></summary>
          <div className="account-panel" onClick={event => { if (event.target.closest('button')) event.currentTarget.parentElement.open = false; }}>
            {blockButton}{roomButton}
          </div>
        </details>
      </div>
      <ul className="schedule-legend" aria-label="Legenda calendarului">
        {scheduleKinds.map(([kind, label]) => <li key={kind}><i className={kind} aria-hidden="true" />{label}</li>)}
      </ul>
    </div>
    <Feedback success={notice} />
    {optionsError && <div className="inline-message error" role="alert">{optionsError}
      <button className="button secondary" type="button" onClick={() => setOptionsRetry(value => value + 1)}>Încearcă din nou</button>
    </div>}
    {loading ? <p className="empty" role="status">Se încarcă orarul…</p>
      : loadError ? <div className="inline-message error" role="alert">{loadError}
        <button className="button secondary" type="button" onClick={reload}>Încearcă din nou</button>
      </div> : <ManagerCalendar days={days} day={day} onDay={setDay} occurrences={occurrences} blocks={blocks}
        occupancy={occupancy} labels={{ service: serviceName, shortService, room: roomNameFor, instructor: instructorFor }} onSelect={loadRoster} />}
    {!loading && !loadError && !occurrences.length && !blocks.length && <p className="small muted schedule-foot">Nicio clasă sau blocaj în săptămâna selectată.</p>}
    <p className="small muted schedule-foot">Ora locală a studioului · București.</p>

    {selected && paymentOpen && <ManagerPaymentDialog row={selected} service={serviceName(selected.serviceId)}
      room={roomNameFor(selected.roomId)} onClose={closePayment} onCollected={() => {
        setPaymentNotice('Încasarea a fost înregistrată.');
        closePayment();
        void loadRoster(selected);
        reload();
      }} />}

    {selected && !paymentOpen && !formMode && !cancelTarget && <StudioDialog onDismiss={dismiss}>
      <div className="manager-dialog-summary"><p className="class-meta">
        <span className={'badge ' + ({ recurring: 'sage', exception: 'warm', cancelled: 'rose' }[classKind(selected)[0]] ?? '')}>
          {classKind(selected)[1]}
        </span>
      </p>
        <h2 id="dialog-title" ref={classTitle} tabIndex={-1}>{serviceName(selected.serviceId)}</h2>
        <p className="small muted">{formatDateTime(selected.startsAt)} · {selected.durationMinutes} min</p>
      </div>
      <div className="dialog-body">
        <dl className="manager-detail-grid">
          <div><dt>Sală</dt><dd>{roomNameFor(selected.roomId)}</dd></div>
          <div><dt>Instructor</dt><dd>{instructorFor(selected.instructorId) ?? 'Instructor indisponibil'}</dd></div>
          <div><dt>Capacitate</dt><dd>{selected.capacity} {selected.capacity === 1 ? 'loc' : 'locuri'}</dd></div>
          <div><dt>Ocupare</dt><dd>{occupancy[selected.id]?.count ?? '—'}/{selected.capacity} rezervări confirmate</dd></div>
        </dl>
        <Feedback success={paymentNotice} />
        <ManagerAttendance key={selected.id} row={selected} roster={roster} loading={rosterLoading} failure={rosterError}
          onReload={() => { void loadRoster(selected); reload(); }}
          onTakePayment={() => { setPaymentNotice(''); setPaymentOpen(true); }} />
        {canEdit && <div className="actions">
          <button className="button primary" type="button" onClick={() => startEdit(false)}>Editează clasa</button>
          {selected.seriesId && <button className="button secondary" type="button" onClick={() => startEdit(true)}>Editează seria</button>}
          <button className="button danger" type="button" onClick={() => setCancelTarget(selected)}>Anulează clasa</button>
        </div>}
      </div>
    </StudioDialog>}

    {formMode && <StudioDialog onDismiss={dismiss}>
      <div className="dialog-body simple">
        <h2 id="dialog-title">{formMode === 'room' ? 'Adaugă sală' : formMode === 'block' ? 'Blochează un interval'
          : selected ? editingSeries ? 'Editează seria' : 'Editează clasa' : 'Adaugă clasă'}</h2>
        {formMode === 'room' ? <form onSubmit={createRoom} className="editorial-form">
          <Field label="Numele sălii"><input autoFocus required maxLength="120" value={roomName} onChange={event => setRoomName(event.target.value)} /></Field>
          <div className="actions"><button className="button secondary" type="button" onClick={dismiss}>Renunță</button><button className="button primary" disabled={busy}>Adaugă sala</button></div>
        </form> : formMode === 'block' ? <form onSubmit={createBlock} className="editorial-form">
          <Field label="Resursă"><select required value={blockResource} onChange={event => setBlockResource(event.target.value)}><option value="">Alege sala sau instructorul</option>
            {(options?.rooms ?? []).map(room => <option key={room.id} value={`room:${room.id}`}>Sală · {room.name}</option>)}
            {(options?.instructors ?? []).map(person => <option key={person.id} value={`instructor:${person.id}`}>Instructor · {person.email}</option>)}
          </select></Field>
          <Field label="Data"><input required type="date" value={draft.date} onChange={event => setDraft({ ...draft, date: event.target.value })} /></Field>
          <Field label="Ora de început"><input required type="time" value={draft.time} onChange={event => setDraft({ ...draft, time: event.target.value })} /></Field>
          <Field label="Durata în minute"><input required type="number" min="1" max="1500" value={draft.durationMinutes} onChange={event => setDraft({ ...draft, durationMinutes: event.target.value })} /></Field>
          <div className="actions"><button className="button secondary" type="button" onClick={dismiss}>Renunță</button><button className="button primary" disabled={busy}>Blochează intervalul</button></div>
        </form> : <form onSubmit={saveClass} className="editorial-form">
          <Field label="Sală"><select required value={draft.roomId} onChange={event => setDraft({ ...draft, roomId: event.target.value })}><option value="">Alege sala</option>{(options?.rooms ?? []).map(room => <option key={room.id} value={room.id}>{room.name}</option>)}</select></Field>
          <Field label="Instructor"><select required value={draft.instructorId} onChange={event => setDraft({ ...draft, instructorId: event.target.value })}><option value="">Alege instructorul</option>{(options?.instructors ?? []).map(person => <option key={person.id} value={person.id}>{person.email}</option>)}</select></Field>
          <Field label="Serviciu"><select required value={draft.serviceId} onChange={event => setDraft({ ...draft, serviceId: event.target.value })}><option value="">Alege serviciul</option>{services.map(service => <option key={service.id} value={service.id}>{service.name}</option>)}</select></Field>
          {!editingSeries && <Field label="Data"><input required type="date" value={draft.date} onChange={event => setDraft({ ...draft, date: event.target.value })} /></Field>}
          <Field label="Ora de început"><input required type="time" value={draft.time} onChange={event => setDraft({ ...draft, time: event.target.value })} /></Field>
          <Field label="Durata în minute"><input required type="number" min="1" max="1500" value={draft.durationMinutes} onChange={event => setDraft({ ...draft, durationMinutes: event.target.value })} /></Field>
          <Field label="Capacitate"><input required type="number" min="1" value={draft.capacity} onChange={event => setDraft({ ...draft, capacity: event.target.value })} /></Field>
          {!selected && <><label className="choice field-wide"><input type="checkbox" checked={repeat} onChange={event => setRepeat(event.target.checked)} /> Repetă săptămânal</label>
            {repeat && <Field label="Repetă până la"><input required type="date" min={draft.date} value={draft.repeatThrough} onChange={event => setDraft({ ...draft, repeatThrough: event.target.value })} /></Field>}</>}
          {editingSeries && <p className="access-note field-wide">Se actualizează aparițiile viitoare care nu sunt excepții. Instanțele modificate separat rămân neschimbate.</p>}
          <div className="actions"><button className="button secondary" type="button" onClick={dismiss}>Renunță</button><button className="button primary" disabled={busy}>{busy ? 'Se salvează…' : selected ? 'Salvează modificările' : repeat ? 'Creează seria' : 'Creează clasa'}</button></div>
        </form>}
        <Feedback error={actionError} />
      </div>
    </StudioDialog>}

    {cancelTarget && <StudioDialog onDismiss={dismiss}><div className="dialog-body simple">
      <h2 id="dialog-title">Anulezi această clasă?</h2>
      <p>Anularea de către studio restituie creditele active indiferent de pragul de 24 de ore.</p>
      <p>Pentru o ședință punctuală încasată, serverul înregistrează obligația de restituire. Plata efectivă se confirmă separat.</p>
      <div className="actions"><button className="button secondary" type="button" onClick={dismiss}>Păstrează clasa</button>
        <button className="button danger" type="button" onClick={cancelClass} disabled={busy}>{busy ? 'Se anulează…' : 'Confirmă anularea'}</button>
      </div>
      <Feedback error={actionError} />
    </div></StudioDialog>}
  </section>;
}
