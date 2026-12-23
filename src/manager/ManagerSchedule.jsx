import React, { useEffect, useMemo, useRef, useState } from 'react';
import { addDays, api, classClock, errorMessage, formatDay, formatDateTime, localDate, trapDialogTab, weekStart } from '../studio/http.js';
import './schedule.css';

const emptyDraft = { roomId: '', instructorId: '', serviceId: '', date: '', time: '', durationMinutes: '', capacity: '', repeatThrough: '' };

function classState(row) {
  if (row.cancelledAt) return ['Anulată', 'cancelled'];
  const start = new Date(row.startsAt).getTime();
  const end = start + row.durationMinutes * 60000;
  if (Date.now() >= end) return ['Trecută', 'past'];
  if (Date.now() >= start) return ['Începută', 'started'];
  return null;
}

function occurrenceKind(row) {
  if (!row.seriesId) return 'Unică';
  const actualDate = localDate(new Date(row.startsAt));
  const originalDate = row.seriesDate ? String(row.seriesDate).slice(0, 10) : actualDate;
  return actualDate === originalDate ? 'Recurentă' : 'Excepție';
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

function Field({ label, children }) {
  return <label className="studio-field"><span>{label}</span>{children}</label>;
}

export default function ManagerSchedule() {
  const [week, setWeek] = useState(() => weekStart());
  const [reloadKey, setReloadKey] = useState(0);
  const days = useMemo(() => Array.from({ length: 7 }, (_, index) => addDays(week, index)), [week]);
  const [occurrences, setOccurrences] = useState([]);
  const [occupancy, setOccupancy] = useState({});
  const [options, setOptions] = useState(null);
  const [catalog, setCatalog] = useState(null);
  const [optionsError, setOptionsError] = useState('');
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [optionsRetry, setOptionsRetry] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [selected, setSelected] = useState(null);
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
  const closeRef = useRef(null);
  const dialogRef = useRef(null);

  const services = catalog?.services ?? [];
  const serviceName = id => services.find(service => service.id === id)?.name || 'Serviciu';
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
    api(`/classes?from=${week}&through=${addDays(week, 6)}`, { signal: controller.signal })
      .then(async result => {
        const rows = result.occurrences;
        setOccurrences(rows);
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

  useEffect(() => {
    if (!formMode && !cancelTarget) return undefined;
    closeRef.current?.focus();
    const closeOnEscape = event => {
      if (event.key === 'Escape') {
        setFormMode('');
        setCancelTarget(null);
      }
      trapDialogTab(event, dialogRef.current);
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [formMode, cancelTarget]);

  async function loadRoster(row) {
    setSelected(row);
    setRoster([]);
    setRosterError('');
    setRosterLoading(true);
    try {
      const result = await api(`/classes/${row.id}/reservations`);
      setRoster(result.reservations);
    } catch (error) {
      setRosterError(errorMessage(error, 'Nu am putut încărca participanții.'));
    } finally {
      setRosterLoading(false);
    }
  }

  async function reload() {
    const result = await api(`/classes?from=${week}&through=${addDays(week, 6)}`);
    setOccurrences(result.occurrences);
    const nextOccupancy = await limitedMap(result.occurrences, 4, async row => {
      if (row.cancelledAt) return [row.id, { count: 0 }];
      try {
        const rosterResult = await api(`/classes/${row.id}/reservations`);
        return [row.id, { count: rosterResult.reservations.length }];
      } catch (error) { return [row.id, { error: errorMessage(error) }]; }
    });
    setOccupancy(Object.fromEntries(nextOccupancy));
    if (selected) {
      const updated = result.occurrences.find(row => row.id === selected.id);
      if (updated) await loadRoster(updated);
      else setSelected(null);
    }
  }

  function startCreate() {
    setSelected(null);
    setRoster([]);
    setDraft({ ...emptyDraft, date: selected ? localDate(new Date(selected.startsAt)) : localDate() });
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
      await reload();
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
      await reload();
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
      await reload();
    } catch (error) { setActionError(errorMessage(error, 'Nu am putut anula clasa.')); }
    finally { setBusy(false); }
  }

  const ordered = [...occurrences].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const selectedStatus = selected ? classState(selected) : null;
  const canEdit = selected && !selectedStatus;

  return <section className="studio-workspace manager-workspace" aria-labelledby="studio-title">
    <header className="workspace-heading">
      <div><p className="eyebrow">Studio · administrare</p><h2 id="studio-title">Orarul claselor</h2>
        <p>Gestionează clasele, seriile și disponibilitatea resurselor.</p></div>
      <div className="workspace-actions">
        <button className="studio-button studio-button--primary" type="button" onClick={startCreate} disabled={optionsLoading || Boolean(optionsError)}>Adaugă clasă</button>
        <button className="studio-button" type="button" onClick={() => { setDraft({ ...emptyDraft, date: localDate() }); setFormMode('block'); }}>Blochează interval</button>
        <button className="studio-button studio-button--quiet" type="button" onClick={() => { setRoomName(''); setFormMode('room'); }}>Adaugă sală</button>
      </div>
    </header>

    {notice && <p className="studio-feedback studio-feedback--success" role="status">{notice}</p>}
    {optionsLoading && <p className="studio-feedback" role="status">Se încarcă sălile și instructorii…</p>}
    {optionsError && <p className="studio-feedback studio-feedback--error" role="alert">{optionsError}
      <button className="studio-button" type="button" onClick={() => setOptionsRetry(value => value + 1)}>Reîncearcă</button></p>}

    <div className="week-toolbar">
      <button className="studio-button" type="button" aria-label="Săptămâna anterioară" onClick={() => setWeek(addDays(week, -7))}>‹ <span>Săptămâna anterioară</span></button>
      <h3>{formatDay(week, { day: 'numeric', month: 'long' })} – {formatDay(addDays(week, 6), { day: 'numeric', month: 'long', year: 'numeric' })}</h3>
      <button className="studio-button" type="button" aria-label="Săptămâna următoare" onClick={() => setWeek(addDays(week, 7))}><span>Săptămâna următoare</span> ›</button>
    </div>
    <ul className="schedule-legend" aria-label="Legendă clase">
      <li><span className="legend-mark legend-mark--unique" aria-hidden="true"></span>Clasă unică</li>
      <li><span className="legend-mark legend-mark--series" aria-hidden="true"></span>Recurentă</li>
      <li><span className="legend-mark legend-mark--exception" aria-hidden="true"></span>Excepție</li>
      <li><span className="legend-mark legend-mark--cancelled" aria-hidden="true"></span>Anulată</li>
    </ul>

    {loading ? <div className="schedule-loading" role="status" aria-busy="true">Se încarcă orarul…</div>
      : loadError ? <div className="studio-feedback studio-feedback--error" role="alert">{loadError}
        <button className="studio-button" type="button" onClick={() => setReloadKey(value => value + 1)}>Reîncearcă</button></div>
        : <div className="schedule-layout">
          <div className="week-grid" aria-label="Calendar săptămânal">
            {days.map(day => <section key={day} className={`week-day${day === localDate() ? ' week-day--today' : ''}`} aria-current={day === localDate() ? 'date' : undefined}>
              <h4><span>{formatDay(day, { weekday: 'long' })}</span><time dateTime={day}>{formatDay(day, { day: 'numeric', month: 'short' })}</time></h4>
              <div className="day-classes">
                {ordered.filter(row => localDate(new Date(row.startsAt)) === day).map(row => {
                  const status = classState(row);
                  const kind = occurrenceKind(row);
                  const count = occupancy[row.id];
                  return <button key={row.id} type="button" className={`class-card class-card--${row.cancelledAt ? 'cancelled' : kind === 'Unică' ? 'unique' : kind === 'Excepție' ? 'exception' : 'series'}${selected?.id === row.id ? ' class-card--selected' : ''}`}
                    onClick={() => loadRoster(row)} aria-label={`${serviceName(row.serviceId)}, ${classClock(row.startsAt)}, ${kind}, detalii și participanți`} aria-pressed={selected?.id === row.id}>
                    <span className="class-card__time">{classClock(row.startsAt)}</span>
                    <strong>{serviceName(row.serviceId)}</strong>
                    <span>{roomNameFor(row.roomId)}</span>
                    <span>{instructorFor(row.instructorId) || 'Instructor indisponibil'}</span>
                    <span className="class-card__occupancy">{count?.error ? count.error : count ? `${count.count}/${row.capacity} rezervări confirmate` : row.cancelledAt ? `0/${row.capacity} rezervări confirmate` : 'Se încarcă rezervările…'}</span>
                    {status && <span className={`status-pill status-pill--${status[1]}`}>{status[0]}</span>}
                    <span className="class-card__details">Deschide detaliile <span aria-hidden="true">→</span></span>
                  </button>;
                })}
                {!ordered.some(row => localDate(new Date(row.startsAt)) === day) && <p className="day-empty">Fără clase programate</p>}
              </div>
            </section>)}
          </div>

          {selected && <aside className="class-detail" aria-labelledby="class-detail-title">
            <div className="detail-heading"><div><p className="eyebrow">Detalii și participanți</p><h3 id="class-detail-title">{serviceName(selected.serviceId)}</h3></div>
              <button className="icon-button" type="button" aria-label="Închide detaliile clasei" onClick={() => { setSelected(null); setRoster([]); }}>×</button></div>
            <dl className="detail-list"><div><dt>Data și ora</dt><dd>{formatDateTime(selected.startsAt)}</dd></div>
              <div><dt>Durata</dt><dd>{selected.durationMinutes} minute</dd></div>
              <div><dt>Sală</dt><dd>{roomNameFor(selected.roomId)}</dd></div>
              <div><dt>Instructor</dt><dd>{instructorFor(selected.instructorId) || 'Instructor indisponibil'}</dd></div>
              <div><dt>Tip</dt><dd>{occurrenceKind(selected)}</dd></div>
              <div><dt>Ocupare</dt><dd>{occupancy[selected.id]?.error || `${occupancy[selected.id]?.count ?? '—'}/${selected.capacity} rezervări confirmate`}</dd></div></dl>
            <section className="participant-list" aria-labelledby="participants-title">
              <h4 id="participants-title">Participanți confirmați ({roster.length})</h4>
              {rosterLoading ? <p role="status">Se încarcă participanții…</p>
                : rosterError ? <p className="studio-feedback--error" role="alert">{rosterError}</p>
                  : roster.length ? <ul>{roster.map(person => <li key={person.id}><span>{person.memberEmail}</span></li>)}</ul>
                    : <p>Nu sunt rezervări confirmate pentru această clasă.</p>}
            </section>
            {canEdit && <div className="detail-actions">
              <button className="studio-button" type="button" onClick={() => startEdit(false)}>Editează clasa</button>
              {selected.seriesId && <button className="studio-button" type="button" onClick={() => startEdit(true)}>Editează seria</button>}
              <button className="studio-button studio-button--danger" type="button" onClick={() => setCancelTarget(selected)}>Anulează clasa</button>
            </div>}
          </aside>}
        </div>}

    {formMode && <div className="studio-overlay" role="presentation">
      <section ref={dialogRef} className="studio-dialog" role="dialog" aria-modal="true" aria-labelledby="form-title">
        <div className="detail-heading"><h3 id="form-title">{formMode === 'room' ? 'Adaugă sală' : formMode === 'block' ? 'Blochează un interval' : selected ? editingSeries ? 'Editează seria' : 'Editează clasa' : 'Adaugă clasă'}</h3>
          <button ref={closeRef} className="icon-button" type="button" aria-label="Închide formularul" onClick={() => setFormMode('')}>×</button></div>
        {formMode === 'room' ? <form onSubmit={createRoom} className="studio-form">
          <Field label="Numele sălii"><input autoFocus required maxLength="120" value={roomName} onChange={event => setRoomName(event.target.value)} /></Field>
          <div className="dialog-actions"><button className="studio-button" type="button" onClick={() => setFormMode('')}>Renunță</button><button className="studio-button studio-button--primary" disabled={busy}>Adaugă sala</button></div>
        </form> : formMode === 'block' ? <form onSubmit={createBlock} className="studio-form">
          <Field label="Resursă"><select required value={blockResource} onChange={event => setBlockResource(event.target.value)}><option value="">Alege sala sau instructorul</option>
            {(options?.rooms ?? []).map(room => <option key={room.id} value={`room:${room.id}`}>Sală · {room.name}</option>)}
            {(options?.instructors ?? []).map(person => <option key={person.id} value={`instructor:${person.id}`}>Instructor · {person.email}</option>)}
          </select></Field>
          <Field label="Data"><input required type="date" value={draft.date} onChange={event => setDraft({ ...draft, date: event.target.value })} /></Field>
          <Field label="Ora de început"><input required type="time" value={draft.time} onChange={event => setDraft({ ...draft, time: event.target.value })} /></Field>
          <Field label="Durata în minute"><input required type="number" min="1" max="1500" value={draft.durationMinutes} onChange={event => setDraft({ ...draft, durationMinutes: event.target.value })} /></Field>
          <div className="dialog-actions"><button className="studio-button" type="button" onClick={() => setFormMode('')}>Renunță</button><button className="studio-button studio-button--primary" disabled={busy}>Blochează intervalul</button></div>
        </form> : <form onSubmit={saveClass} className="studio-form">
          <Field label="Sală"><select required value={draft.roomId} onChange={event => setDraft({ ...draft, roomId: event.target.value })}><option value="">Alege sala</option>{(options?.rooms ?? []).map(room => <option key={room.id} value={room.id}>{room.name}</option>)}</select></Field>
          <Field label="Instructor"><select required value={draft.instructorId} onChange={event => setDraft({ ...draft, instructorId: event.target.value })}><option value="">Alege instructorul</option>{(options?.instructors ?? []).map(person => <option key={person.id} value={person.id}>{person.email}</option>)}</select></Field>
          <Field label="Serviciu"><select required value={draft.serviceId} onChange={event => setDraft({ ...draft, serviceId: event.target.value })}><option value="">Alege serviciul</option>{services.map(service => <option key={service.id} value={service.id}>{service.name}</option>)}</select></Field>
          {!editingSeries && <Field label="Data"><input required type="date" value={draft.date} onChange={event => setDraft({ ...draft, date: event.target.value })} /></Field>}
          <Field label="Ora de început"><input required type="time" value={draft.time} onChange={event => setDraft({ ...draft, time: event.target.value })} /></Field>
          <Field label="Durata în minute"><input required type="number" min="1" max="1500" value={draft.durationMinutes} onChange={event => setDraft({ ...draft, durationMinutes: event.target.value })} /></Field>
          <Field label="Capacitate"><input required type="number" min="1" value={draft.capacity} onChange={event => setDraft({ ...draft, capacity: event.target.value })} /></Field>
          {!selected && <><label className="studio-check"><input type="checkbox" checked={repeat} onChange={event => setRepeat(event.target.checked)} /> Repetă săptămânal</label>
            {repeat && <Field label="Repetă până la"><input required type="date" min={draft.date} value={draft.repeatThrough} onChange={event => setDraft({ ...draft, repeatThrough: event.target.value })} /></Field>}</>}
          {editingSeries && <p className="form-note">Se actualizează aparițiile viitoare care nu sunt excepții. Instanțele modificate separat rămân neschimbate.</p>}
          <div className="dialog-actions"><button className="studio-button" type="button" onClick={() => setFormMode('')}>Renunță</button><button className="studio-button studio-button--primary" disabled={busy}>{busy ? 'Se salvează…' : selected ? 'Salvează modificările' : repeat ? 'Creează seria' : 'Creează clasa'}</button></div>
        </form>}
        {actionError && <p className="studio-feedback studio-feedback--error" role="alert">{actionError}</p>}
      </section>
    </div>}

    {cancelTarget && <div className="studio-overlay" role="presentation"><section ref={dialogRef} className="studio-dialog" role="dialog" aria-modal="true" aria-labelledby="cancel-title">
      <div className="detail-heading"><h3 id="cancel-title">Anulezi această clasă?</h3><button ref={closeRef} className="icon-button" type="button" aria-label="Închide confirmarea" onClick={() => setCancelTarget(null)}>×</button></div>
      <p>Anularea de către studio restituie creditele active indiferent de pragul de 24 de ore. Pentru o ședință punctuală deja încasată, serverul înregistrează obligația de restituire; confirmarea plății efective se face separat.</p>
      <p>Rezervările și ofertele active vor fi tratate de server în aceeași operațiune.</p>
      <div className="dialog-actions"><button className="studio-button" type="button" onClick={() => setCancelTarget(null)}>Păstrează clasa</button><button className="studio-button studio-button--danger" type="button" onClick={cancelClass} disabled={busy}>{busy ? 'Se anulează…' : 'Confirmă anularea'}</button></div>
      {actionError && <p className="studio-feedback studio-feedback--error" role="alert">{actionError}</p>}
    </section></div>}
  </section>;
}
