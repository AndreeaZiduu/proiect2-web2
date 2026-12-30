import React, { useEffect, useRef, useState } from 'react';
import { addDays, api, errorMessage, localDate, weekStart } from '../studio/http.js';
import { StudioDialog } from '../studio/Editorial.jsx';
import AccessSelector from './AccessSelector.jsx';
import MemberAgenda, { MemberIntro } from './MemberAgenda.jsx';
import MemberPlans from './MemberPlans.jsx';
import { DigitalCard, MemberUpdates } from './MemberAccount.jsx';
import { entryTime, Reservations, waitStatus, Waitlist } from './MemberRecords.jsx';
import { useMemberQuery } from './useMemberQuery.js';

const weekPath = week => '/classes?from=' + week + '&through=' + addDays(week, 6);
const modeMessage = {
  ADVANCE_BOOKING_RESTRICTED: 'Rezervarea în avans este restricționată. Te rugăm să contactezi recepția.',
  WAITLIST_PRIORITY: 'Locul este disponibil cu prioritate pentru lista de așteptare.',
  OFFER_UNAVAILABLE: 'Oferta nu mai este disponibilă.',
  INELIGIBLE: 'Accesul ales nu mai este eligibil. Alege o altă opțiune.',
};

function useWaitlistClasses(entries, calendar) {
  const key = [...new Set(entries.flatMap(entry => {
    const starts = entryTime(entry);
    return starts ? [localDate(new Date(starts))] : [];
  }))].sort().join(',');
  const [result, setResult] = useState(null);
  useEffect(() => {
    if (!key) return undefined;
    const controller = new AbortController();
    async function read() {
      const results = [];
      const dates = key.split(',');
      for (let offset = 0; offset < dates.length && !controller.signal.aborted; offset += 4) {
        const batch = await Promise.allSettled(dates.slice(offset, offset + 4)
          .map(date => api('/classes?from=' + date + '&through=' + date, { signal: controller.signal })));
        results.push(...batch.flatMap(item => item.status === 'fulfilled' ? item.value.occurrences : []));
      }
      if (!controller.signal.aborted) setResult({ key, rows: results });
    }
    void read();
    return () => controller.abort();
  }, [key]);
  return new Map([...(result?.key === key ? result.rows : []), ...(calendar.data?.occurrences ?? [])].map(row => [row.id, row]));
}

function ConfirmDialog({ state, busy, error, dismiss, submit }) {
  const title = state.kind === 'cancel' ? 'Anulezi rezervarea?' : state.kind === 'decline' ? 'Refuzi oferta?' : 'Te retragi de pe listă?';
  return <StudioDialog onDismiss={dismiss}>
    <div className="dialog-body simple">
      <h2 id="dialog-title">{title}</h2>
      {state.kind === 'cancel' && <p>La anularea cu cel puțin 24 de ore înainte, creditul folosit poate reveni în pachet. Pentru plățile punctuale, recepția confirmă eventualele restituiri.</p>}
      {error && <p className="inline-message error" role="alert">{error}</p>}
      <div className="actions">
        <button className="button secondary" type="button" onClick={dismiss}>Păstrează</button>
        <button className="button primary" type="button" disabled={busy} onClick={submit}>
          {state.kind === 'cancel' ? 'Confirmă anularea' : state.kind === 'decline' ? 'Refuză oferta' : 'Retrage înscrierea'}
        </button>
      </div>
    </div>
  </StudioDialog>;
}

export default function MemberBooking() {
  const [day, setDay] = useState(() => addDays(localDate(), 1));
  const week = weekStart(day);
  const [compact, setCompact] = useState(false);
  const [revision, setRevision] = useState(0);
  const [queueRevision, setQueueRevision] = useState(0);
  const [now, setNow] = useState(Date.now);
  const [dialog, setDialog] = useState(null);
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);
  const pendingActions = useRef(new Map());
  const mutation = useRef(null);
  const trigger = useRef(null);
  const catalog = useMemberQuery('/commercial-catalog', revision);
  const calendar = useMemberQuery(weekPath(week), revision);
  const own = useMemberQuery('/me/reservations', revision);
  const waitlist = useMemberQuery('/me/waitlist', queueRevision + revision);
  const subscriptions = useMemberQuery('/me/subscriptions', revision);
  const services = new Map((catalog.data?.services ?? []).map(service => [service.id, service]));
  const plans = new Map([...services.values()].flatMap(service => service.plans.map(plan => [plan.id, plan])));
  const subscriptionList = subscriptions.data?.subscriptions ?? [];
  const entries = waitlist.data?.entries ?? [];
  const reservations = new Map((own.data?.reservations ?? []).filter(row => !row.cancelledAt).map(row => [row.occurrenceId, row]));
  const activeEntries = new Map(entries.filter(row => ['WAITING', 'OFFERED'].includes(waitStatus(row, now)))
    .map(row => [row.occurrenceId, row]));
  const pending = new Set([...reservations].filter(([, row]) => row.paymentPending).map(([id]) => id));
  const classes = useWaitlistClasses(entries, calendar);
  const nextExpiry = Math.min(...entries.filter(entry => entry.status === 'OFFERED')
    .map(entry => Date.parse(entry.expiresAt)).filter(time => time > now));
  const reload = () => setRevision(value => value + 1);

  useEffect(() => () => mutation.current?.abort(), []);
  useEffect(() => {
    function refresh() {
      if (!document.hidden) {
        setNow(Date.now());
        setQueueRevision(value => value + 1);
      }
    }
    function refreshWorkspace() {
      if (!document.hidden) {
        setNow(Date.now());
        setRevision(value => value + 1);
      }
    }
    const interval = window.setInterval(refresh, 15000);
    window.addEventListener('focus', refreshWorkspace);
    document.addEventListener('visibilitychange', refreshWorkspace);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', refreshWorkspace);
      document.removeEventListener('visibilitychange', refreshWorkspace);
    };
  }, []);
  useEffect(() => {
    if (!Number.isFinite(nextExpiry)) return undefined;
    const timeout = window.setTimeout(() => {
      setNow(Date.now());
      setQueueRevision(value => value + 1);
      setRevision(value => value + 1);
    }, Math.max(0, nextExpiry - Date.now()) + 25);
    return () => window.clearTimeout(timeout);
  }, [nextExpiry]);

  function open(state) {
    trigger.current = document.activeElement;
    setActionError('');
    setNotice('');
    setDialog(state);
  }

  function dismiss() {
    if (busy) return;
    setDialog(null);
    trigger.current?.focus();
  }

  async function submit(body = {}) {
    if (mutation.current || !dialog) return;
    const { kind, row, offer, entry } = dialog;
    const paths = {
      book: '/classes/' + row?.id + '/reservations',
      join: '/classes/' + row?.id + '/waitlist',
      offer: '/waitlist/' + offer?.id + '/confirm',
      cancel: '/reservations/' + row?.id + '/cancel',
      withdraw: '/waitlist/' + entry?.id + '/withdraw',
      decline: '/waitlist/' + entry?.id + '/withdraw',
    };
    const path = paths[kind];
    const payload = JSON.stringify(body);
    const previous = pendingActions.current.get(path);
    const key = previous?.payload === payload ? previous.key : crypto.randomUUID();
    pendingActions.current.set(path, { key, payload });
    const controller = new AbortController();
    mutation.current = controller;
    setBusy(true);
    setActionError('');
    try {
      const result = await api(path, { method: 'POST', body, idempotencyKey: key, signal: controller.signal });
      pendingActions.current.delete(path);
      if (controller.signal.aborted) return;
      const messages = { cancel: 'Rezervarea a fost anulată.', join: 'Te-ai înscris pe lista de așteptare.',
        decline: 'Ai refuzat oferta.', withdraw: 'Te-ai retras de pe lista de așteptare.' };
      setNotice(messages[kind] ?? (result.paymentPending
        ? 'Cerere trimisă. Locul se confirmă după plata integrală.' : 'Rezervarea a fost confirmată.'));
      setDialog(null);
      reload();
      const section = ['join', 'decline', 'withdraw'].includes(kind) ? 'waitlist-title' : 'reservations-title';
      window.requestAnimationFrame(() => document.getElementById(section)?.focus());
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error.status && error.status < 500) pendingActions.current.delete(path);
      if (kind === 'book' && ['CLASS_FULL', 'WAITLIST_PRIORITY'].includes(error.code)) {
        setDialog({ kind: 'join', row: { ...row, bookingState: 'waitlist',
          availableSeats: error.code === 'CLASS_FULL' ? 0 : row.availableSeats } });
      }
      if (['OFFER_UNAVAILABLE', 'CLASS_FULL', 'CLASS_HAS_SPACE', 'WAITLIST_PRIORITY', 'INELIGIBLE'].includes(error.code)) reload();
      setActionError(modeMessage[error.code] ?? errorMessage(error));
    } finally {
      mutation.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <>
    <MemberIntro />
    {notice && <p className="inline-message success" role="status">{notice}</p>}
    <MemberAgenda week={week} day={day} onDay={setDay} onWeek={offset => setDay(addDays(day, offset))}
      onToday={() => setDay(localDate())} compact={compact} onCompact={setCompact} calendar={calendar} catalog={services}
      reservations={reservations} entries={activeEntries} onOpen={(kind, row) => open({ kind, row })} retry={reload} />
    <Reservations result={own} services={services} retry={reload}
      planFor={id => plans.get(subscriptionList.find(row => row.id === id)?.planId)?.name}
      onCancel={row => open({ kind: 'cancel', row })} />
    <Waitlist result={waitlist} classes={classes} services={services} pending={pending} now={now} retry={reload}
      onOffer={(offer, row) => open({ kind: 'offer', row: row ?? { id: offer.occurrenceId, startsAt: entryTime(offer) }, offer })}
      onWithdraw={(entry, offered) => open({ kind: offered ? 'decline' : 'withdraw', entry })} />
    <MemberPlans result={subscriptions} services={services} plans={plans} revision={revision} reload={reload} />
    <DigitalCard />
    <MemberUpdates services={services} subscriptions={subscriptionList} reservations={own.data?.reservations ?? []}
      planLabel={planId => plans.get(planId)?.name ?? 'Abonament'} revision={revision} retry={reload} />
    {dialog && (['book', 'join', 'offer'].includes(dialog.kind)
      ? <AccessSelector key={dialog.kind + dialog.row.id} dialog={dialog} service={services.get(dialog.row.serviceId)}
        plans={plans} saving={busy} error={actionError} dismiss={dismiss} submit={submit} />
      : <ConfirmDialog state={dialog} busy={busy} error={actionError} dismiss={dismiss} submit={() => submit()} />)}
  </>;
}
