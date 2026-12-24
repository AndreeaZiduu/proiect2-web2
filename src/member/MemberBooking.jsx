import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AccessSelector from './AccessSelector.jsx';
import { addDays, api, classClock, errorMessage, formatDateTime, formatDay, localDate, trapDialogTab, weekStart } from '../studio/http.js';
import './booking.css';

const statusNames = {
  WAITING: 'În așteptare', OFFERED: 'Loc oferit', CONFIRMED: 'Confirmată',
  WITHDRAWN: 'Retrasă', DECLINED: 'Refuzată', EXPIRED: 'Expirată', REVOKED: 'Revocată',
};

const subscriptionStatusNames = {
  NOT_STARTED: 'Încă neînceput', ACTIVE: 'Activ', FROZEN: 'Suspendat',
  EXPIRED: 'Expirat', REPLACED: 'Înlocuit',
};

function accessBody(access) {
  if (access.mode === 'subscription') return access.selectedId ? { selectedId: access.selectedId } : null;
  if (access.mode === 'single') return access.singlePlanId ? { singleSessionPlanId: access.singlePlanId } : null;
  return {};
}

function deadline(value) {
  return new Intl.DateTimeFormat('ro-RO', {
    timeZone: 'Europe/Bucharest', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit',
  }).format(new Date(value));
}

function classStatus(row) {
  const start = new Date(row.startsAt).getTime();
  const end = start + row.durationMinutes * 60000;
  if (Date.now() >= end) return 'Trecută';
  if (Date.now() >= start) return 'Începută';
  return '';
}

export default function MemberBooking() {
  const [week, setWeek] = useState(() => weekStart());
  const days = useMemo(() => Array.from({ length: 7 }, (_, index) => addDays(week, index)), [week]);
  const [classes, setClasses] = useState([]);
  const [lookup, setLookup] = useState([]);
  const [catalog, setCatalog] = useState(null);
  const [subscriptions, setSubscriptions] = useState([]);
  const [credits, setCredits] = useState({});
  const [reservations, setReservations] = useState([]);
  const [entries, setEntries] = useState([]);
  const [supportLoading, setSupportLoading] = useState(true);
  const [calendarLoading, setCalendarLoading] = useState(true);
  const [supportError, setSupportError] = useState('');
  const [calendarError, setCalendarError] = useState('');
  const [waitlistError, setWaitlistError] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [access, setAccess] = useState({ mode: 'automatic', selectedId: '', singlePlanId: '' });
  const [fullClassId, setFullClassId] = useState('');
  const [cancelTarget, setCancelTarget] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');
  const pendingActions = useRef(new Map());
  const closeRef = useRef(null);
  const dialogRef = useRef(null);

  const selected = classes.find(row => row.id === selectedId) || lookup.find(row => row.id === selectedId);
  const selectedStatus = selected ? classStatus(selected) : '';
  const classFor = id => classes.find(row => row.id === id) || lookup.find(row => row.id === id);
  const serviceName = id => {
    for (const service of catalog?.services ?? []) if (service.id === id) return service.name;
    return 'Clasă';
  };
  const activeReservation = row => !row.cancelledAt;
  const bookedIds = new Set(reservations.filter(activeReservation).map(row => row.occurrenceId));
  const pendingIds = new Set(reservations.filter(row => activeReservation(row) && row.paymentPending).map(row => row.occurrenceId));
  const waitlistedIds = new Set(entries.filter(row => ['WAITING', 'OFFERED'].includes(row.status)).map(row => row.occurrenceId));

  const loadCalendar = useCallback(async () => {
    setCalendarLoading(true);
    setCalendarError('');
    try {
      const result = await api(`/classes?from=${week}&through=${addDays(week, 6)}`);
      setClasses(result.occurrences);
    } catch (error) { setCalendarError(errorMessage(error, 'Nu am putut încărca orarul.')); }
    finally { setCalendarLoading(false); }
  }, [week]);

  const loadWaitlist = useCallback(async () => {
    try {
      const result = await api('/me/waitlist');
      setEntries(result.entries);
      setWaitlistError('');
    } catch (error) { setWaitlistError(errorMessage(error, 'Nu am putut actualiza lista de așteptare.')); }
  }, []);

  const loadSupport = useCallback(async () => {
    setSupportLoading(true);
    setSupportError('');
    try {
      const [nextCatalog, nextSubscriptions, nextReservations, nextWaitlist] = await Promise.all([
        api('/commercial-catalog'), api('/me/subscriptions'), api('/me/reservations'), api('/me/waitlist'),
      ]);
      setCatalog(nextCatalog);
      setSubscriptions(nextSubscriptions.subscriptions);
      setReservations(nextReservations.reservations);
      setEntries(nextWaitlist.entries);
      const balances = await Promise.all(nextSubscriptions.subscriptions.map(async subscription => {
        try { return [subscription.id, await api(`/me/subscriptions/${subscription.id}/credits`)]; }
        catch { return [subscription.id, null]; }
      }));
      setCredits(Object.fromEntries(balances));
      const today = localDate();
      const future = await api(`/classes?from=${today}&through=${addDays(today, 365)}`);
      setLookup(future.occurrences);
    } catch (error) { setSupportError(errorMessage(error, 'Nu am putut încărca abonamentele și rezervările.')); }
    finally { setSupportLoading(false); }
  }, []);

  useEffect(() => { loadCalendar(); }, [loadCalendar]);
  useEffect(() => { loadSupport(); }, [loadSupport]);
  useEffect(() => {
    const refresh = () => { if (!document.hidden) loadWaitlist(); };
    const timer = window.setInterval(refresh, 15000);
    window.addEventListener('focus', refresh);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, [loadWaitlist]);
  useEffect(() => {
    if (!cancelTarget) return undefined;
    closeRef.current?.focus();
    const closeOnEscape = event => {
      if (event.key === 'Escape') setCancelTarget(null);
      trapDialogTab(event, dialogRef.current);
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [cancelTarget]);

  async function mutate(action, path, body) {
    const encoded = JSON.stringify(body);
    let pending = pendingActions.current.get(action);
    if (!pending || pending.encoded !== encoded) {
      pending = { encoded, key: crypto.randomUUID() };
      pendingActions.current.set(action, pending);
    }
    try {
      const result = await api(path, { method: 'POST', body, idempotencyKey: pending.key });
      pendingActions.current.delete(action);
      return result;
    } catch (error) {
      if (error.status && error.status < 500) pendingActions.current.delete(action);
      throw error;
    }
  }

  function choose(row) {
    setSelectedId(row.id);
    setFullClassId('');
    setActionError('');
    setNotice('');
  }

  async function refreshAfterWrite() {
    await Promise.all([loadCalendar(), loadSupport()]);
  }

  async function book() {
    if (!selected) return;
    const choice = accessBody(access);
    if (choice === null) { setActionError('Alege abonamentul sau oferta punctuală.'); return; }
    setBusy(true); setActionError(''); setNotice('');
    try {
      const reservation = await mutate(`book:${selected.id}`, `/classes/${selected.id}/reservations`, choice);
      setNotice(reservation.paymentPending
        ? 'Cererea este în așteptarea plății integrale la recepție. Locul se confirmă după încasare.'
        : 'Rezervarea a fost confirmată de server. Soldurile sunt actualizate din API.');
      await refreshAfterWrite();
    } catch (error) {
      setActionError(errorMessage(error, 'Nu am putut confirma rezervarea.'));
      if (error.code === 'CLASS_FULL') setFullClassId(selected.id);
    } finally { setBusy(false); }
  }

  async function joinWaitlist(row) {
    const choice = accessBody(access);
    if (choice === null) { setActionError('Alege abonamentul sau oferta punctuală.'); return; }
    setBusy(true); setActionError('');
    try {
      await mutate(`waitlist:${row.id}`, `/classes/${row.id}/waitlist`, choice);
      setNotice('Înscrierea pe lista de așteptare a fost confirmată de server.');
      setFullClassId('');
      await Promise.all([loadWaitlist(), loadSupport()]);
    } catch (error) { setActionError(errorMessage(error, 'Nu am putut înscrie pe lista de așteptare.')); }
    finally { setBusy(false); }
  }

  async function withdraw(entry) {
    setBusy(true); setActionError('');
    try {
      await mutate(`withdraw:${entry.id}`, `/waitlist/${entry.id}/withdraw`, {});
      setNotice('Retragerea a fost confirmată de server.');
      await loadWaitlist();
    } catch (error) { setActionError(errorMessage(error, 'Nu am putut retrage înscrierea.')); }
    finally { setBusy(false); }
  }

  async function confirmOffer(entry) {
    const choice = accessBody(access);
    if (choice === null) { setActionError('Alege abonamentul sau oferta punctuală.'); return; }
    setBusy(true); setActionError('');
    try {
      const reservation = await mutate(`confirm:${entry.id}`, `/waitlist/${entry.id}/confirm`, choice);
      setNotice(reservation.paymentPending
        ? 'Oferta se confirmă după plata integrală la recepție, în termenul afișat.'
        : 'Oferta a fost confirmată de server. Soldurile au fost recitite din API.');
      await refreshAfterWrite();
    } catch (error) { setActionError(errorMessage(error, 'Nu am putut confirma oferta.')); }
    finally { setBusy(false); }
  }

  async function cancelReservation() {
    if (!cancelTarget) return;
    setBusy(true); setActionError('');
    try {
      await mutate(`cancel:${cancelTarget.id}`, `/reservations/${cancelTarget.id}/cancel`, {});
      setNotice('Anularea a fost confirmată de server. Soldul afișat a fost recitit din API.');
      setCancelTarget(null);
      await refreshAfterWrite();
    } catch (error) { setActionError(errorMessage(error, 'Nu am putut anula rezervarea.')); }
    finally { setBusy(false); }
  }

  const weekClasses = [...classes].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const classOnDay = day => weekClasses.filter(row => localDate(new Date(row.startsAt)) === day);

  return <section className="studio-workspace member-workspace" aria-labelledby="studio-title">
    <header className="workspace-heading">
      <div><p className="eyebrow">AMA Pilates · pentru tine</p><h2 id="studio-title">Clase și rezervări</h2>
        <p>Alege clasa; serverul verifică locul și drepturile de acces.</p></div>
      <div className="week-toolbar member-week-toolbar">
        <button className="studio-button" type="button" aria-label="Săptămâna anterioară" onClick={() => setWeek(addDays(week, -7))}>‹ <span>Anterior</span></button>
        <h3>{formatDay(week, { day: 'numeric', month: 'long' })} – {formatDay(addDays(week, 6), { day: 'numeric', month: 'long' })}</h3>
        <button className="studio-button" type="button" aria-label="Săptămâna următoare" onClick={() => setWeek(addDays(week, 7))}><span>Următor</span> ›</button>
      </div>
    </header>
    {notice && <p className="studio-feedback studio-feedback--success" role="status">{notice}</p>}
    {supportError && <p className="studio-feedback studio-feedback--error" role="alert">{supportError}
      <button className="studio-button" type="button" onClick={loadSupport}>Reîncearcă</button></p>}

    {calendarLoading || supportLoading ? <div className="schedule-loading" role="status" aria-busy="true">Se încarcă clasele și drepturile de acces…</div>
      : calendarError ? <p className="studio-feedback studio-feedback--error" role="alert">{calendarError}<button className="studio-button" type="button" onClick={loadCalendar}>Reîncearcă</button></p>
        : <div className="member-layout">
          <div className="member-calendar" aria-label="Calendarul claselor">
            {days.map(day => <section key={day} className={`member-day${day === localDate() ? ' member-day--today' : ''}`} aria-current={day === localDate() ? 'date' : undefined}>
              <h3><span>{formatDay(day, { weekday: 'long' })}</span><time dateTime={day}>{formatDay(day, { day: 'numeric', month: 'short' })}</time></h3>
              <div className="member-day__classes">
                {classOnDay(day).map(row => <button key={row.id} type="button" className={`member-class${selectedId === row.id ? ' member-class--selected' : ''}`}
                  aria-pressed={selectedId === row.id} onClick={() => choose(row)}>
                  <span>{classClock(row.startsAt)}</span><strong>{serviceName(row.serviceId)}</strong>
                  <span className="member-class__hint">{classStatus(row) || (pendingIds.has(row.id) ? 'În așteptarea plății' : bookedIds.has(row.id) ? 'Rezervată de tine' : waitlistedIds.has(row.id) ? 'Pe lista de așteptare' : 'Deschide detaliile')}</span>
                </button>)}
                {!classOnDay(day).length && <p className="day-empty">Nu sunt clase programate.</p>}
              </div>
            </section>)}
          </div>

          {selected && <aside className="member-detail" aria-labelledby="class-detail-title">
            <p className="eyebrow">Detaliile clasei</p><h3 id="class-detail-title">{serviceName(selected.serviceId)}</h3>
            <dl className="detail-list"><div><dt>Data și ora</dt><dd>{formatDateTime(selected.startsAt)}</dd></div>
              <div><dt>Durata</dt><dd>{selected.durationMinutes} minute</dd></div>
              <div><dt>Loc</dt><dd>{access.mode === 'single' ? 'Locul se confirmă după plata integrală.' : 'Confirmarea locului se face de server la rezervare.'}</dd></div></dl>
            {selectedStatus && <span className="status-pill status-pill--past">{selectedStatus}</span>}
            <AccessSelector subscriptions={subscriptions} credits={credits} catalog={catalog} {...access} onChange={setAccess} />
            {actionError && <p className="studio-feedback studio-feedback--error" role="alert">{actionError}</p>}
            <div className="member-actions">
              {pendingIds.has(selected.id) ? <p className="studio-feedback">Cererea așteaptă plata integrală la recepție.</p>
                : bookedIds.has(selected.id) ? <p className="studio-feedback studio-feedback--success">Ai o rezervare activă pentru această clasă.</p>
                : waitlistedIds.has(selected.id) ? <p className="studio-feedback">Ești înscris(ă) pe lista de așteptare.</p>
                  : <button className="studio-button studio-button--primary" type="button" onClick={book} disabled={busy || Boolean(selectedStatus)}>{busy ? 'Se trimite cererea…' : 'Rezervă clasa'}</button>}
              {fullClassId === selected.id && !waitlistedIds.has(selected.id) && !selectedStatus && <button className="studio-button" type="button" onClick={() => joinWaitlist(selected)} disabled={busy}>Înscrie-te pe lista de așteptare</button>}
            </div>
          </aside>}
        </div>}

    <section className="member-lists" aria-label="Rezervările și lista mea de așteptare">
      <section className="member-list-panel" aria-labelledby="my-reservations-title"><div className="detail-heading"><div><p className="eyebrow">Drepturi confirmate de API</p><h3 id="my-reservations-title">Rezervările mele</h3></div></div>
        {supportLoading ? <p role="status">Se încarcă rezervările…</p> : reservations.length ? <ul className="member-record-list">{reservations.map(row => {
          const occurrence = classFor(row.occurrenceId);
          return <li key={row.id} className={row.cancelledAt ? 'member-record member-record--closed' : 'member-record'}>
            <div><strong>{occurrence ? serviceName(occurrence.serviceId) : 'Rezervare'}</strong>
              <span>{formatDateTime(row.startsAt)} · {row.cancelledAt ? 'Anulată' : row.paymentPending ? 'În așteptarea plății' : 'Confirmată'}</span>
              {row.singleSession && <span>Ședință punctuală · {row.singleSession.price} {row.singleSession.currency}</span>}</div>
            {!row.cancelledAt && <button className="studio-button studio-button--quiet" type="button" onClick={() => setCancelTarget(row)}>Anulează</button>}
          </li>;
        })}</ul> : <p>Nu ai rezervări. Clasele disponibile apar în calendar.</p>}
      </section>
      <section className="member-list-panel" aria-labelledby="waitlist-title"><div className="detail-heading"><div><p className="eyebrow">Oferte și notificări</p><h3 id="waitlist-title">Lista de așteptare</h3></div>
        <button className="studio-button studio-button--quiet" type="button" onClick={loadWaitlist}>Actualizează</button></div>
        {waitlistError && <p className="studio-feedback studio-feedback--error" role="alert">{waitlistError}</p>}
        {!entries.length ? <p>Nu ai înscrieri pe lista de așteptare.</p> : <ul className="member-record-list">{entries.map(entry => {
          const occurrence = classFor(entry.occurrenceId);
          const offered = entry.status === 'OFFERED';
          const open = ['WAITING', 'OFFERED'].includes(entry.status);
          return <li key={entry.id} className="member-record">
            <div><strong>{occurrence ? serviceName(occurrence.serviceId) : 'Clasă din lista de așteptare'}</strong>
              <span>{occurrence ? formatDateTime(occurrence.startsAt) : 'Detaliile clasei nu sunt disponibile în intervalul curent al API-ului.'}</span>
              <span className={`status-pill status-pill--${offered ? 'offered' : open ? 'waiting' : 'closed'}`}>{statusNames[entry.status] || 'Stare actualizată'}</span>
              {offered && entry.expiresAt && <span>Confirmă până la {deadline(entry.expiresAt)}.</span>}
              {entry.notices?.map((noticeItem, index) => <span key={`${noticeItem.kind}-${index}`} role="status">{noticeItem.kind === 'OFFER_REVOKED' ? 'Oferta a fost revocată.' : noticeItem.kind === 'OFFER_EXPIRED' ? 'Oferta a expirat.' : 'Ai o actualizare pentru această înscriere.'}</span>)}
            </div>
            {open && <div className="member-record__actions">
              {offered && <><AccessSelector subscriptions={subscriptions} credits={credits} catalog={catalog} {...access} onChange={setAccess} />
                <button className="studio-button studio-button--primary" type="button" onClick={() => confirmOffer(entry)} disabled={busy || pendingIds.has(entry.occurrenceId)}>Confirmă oferta</button></>}
              <button className="studio-button studio-button--quiet" type="button" onClick={() => withdraw(entry)} disabled={busy}>Retrage înscrierea</button>
            </div>}
          </li>;
        })}</ul>}
      </section>
      <section className="member-list-panel member-subscriptions" aria-labelledby="my-subscriptions-title">
        <div className="detail-heading"><div><p className="eyebrow">Abonamente și sold</p><h3 id="my-subscriptions-title">Abonamentele mele</h3></div></div>
        {supportLoading ? <p role="status">Se încarcă abonamentele…</p> : subscriptions.length ? <ul className="member-record-list">
          {subscriptions.map(subscription => {
            const credit = credits[subscription.id];
            const planName = (catalog?.services ?? []).flatMap(service => service.plans ?? [])
              .find(plan => plan.id === subscription.planId)?.name || 'Abonament';
            const balance = !credit ? 'Sold indisponibil'
              : credit.remaining === null ? 'Sold nelimitat' : `${credit.remaining} ședințe rămase`;
            return <li key={subscription.id} className="member-record">
              <div><strong>{serviceName(subscription.serviceId)} · {planName}</strong>
                <span className={`status-pill status-pill--${subscription.state === 'ACTIVE' ? 'offered' : 'past'}`}>
                  {subscriptionStatusNames[subscription.state] || 'Stare actualizată'}</span>
                <span>Valabil de la {formatDay(subscription.startDate, { day: 'numeric', month: 'long', year: 'numeric' })}
                  {' '}până la {formatDay(subscription.effectiveExpiry, { day: 'numeric', month: 'long', year: 'numeric' })}.</span>
                <span>{balance}</span>
              </div>
            </li>;
          })}
        </ul> : <p>Nu ai abonamente înregistrate.</p>}
      </section>
    </section>
    {actionError && !selected && <p className="studio-feedback studio-feedback--error" role="alert">{actionError}</p>}

    {cancelTarget && <div className="studio-overlay" role="presentation"><section ref={dialogRef} className="studio-dialog" role="dialog" aria-modal="true" aria-labelledby="cancel-reservation-title">
      <div className="detail-heading"><h3 id="cancel-reservation-title">Anulezi rezervarea?</h3><button ref={closeRef} className="icon-button" type="button" aria-label="Închide confirmarea" onClick={() => setCancelTarget(null)}>×</button></div>
      <p>Pragul de 24 de ore este aplicat de server. Anularea eligibilă restituie dreptul folosit; sub prag, debitarea se păstrează conform politicii. Soldul afișat se actualizează numai după răspunsul serverului.</p>
      {cancelTarget.singleSession && <p>Ședința punctuală are plata și eventualele restituiri gestionate separat de soldul abonamentelor.</p>}
      <div className="dialog-actions"><button className="studio-button" type="button" onClick={() => setCancelTarget(null)}>Păstrează rezervarea</button><button className="studio-button studio-button--danger" type="button" onClick={cancelReservation} disabled={busy}>{busy ? 'Se anulează…' : 'Confirmă anularea'}</button></div>
      {actionError && <p className="studio-feedback studio-feedback--error" role="alert">{actionError}</p>}
    </section></div>}
  </section>;
}
