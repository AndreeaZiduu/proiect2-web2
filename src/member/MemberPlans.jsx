import React, { useEffect, useRef, useState } from 'react';
import { StudioDialog } from '../studio/Editorial.jsx';
import { addDays, api, errorMessage, formatDateTime, formatDay, localDate } from '../studio/http.js';
import { Badge, LoadState } from './MemberAgenda.jsx';
import { useMemberQuery } from './useMemberQuery.js';

const states = {
  ACTIVE: ['sage', '✓ Activ'], FROZEN: ['warm', 'Înghețat'], EXPIRED: ['', 'Expirat'],
  REPLACED: ['', 'Înlocuit'], NOT_STARTED: ['', 'Activare viitoare'],
};
const weekdays = ['Luni', 'Marți', 'Miercuri', 'Joi', 'Vineri', 'Sâmbătă', 'Duminică'];
const date = value => value ? formatDay(value, { day: 'numeric', month: 'long', year: 'numeric' }) : 'Dată indisponibilă';
const clock = value => [Math.floor(value / 60), value % 60].map(unit => String(unit).padStart(2, '0')).join(':');
const range = (start, end) => date(start) + ' – ' + date(addDays(end, -1));
const planFallback = row => row.planType === 'UNLIMITED' ? 'Unlimited' : row.planType === 'OFF_PEAK' ? 'Pachet off-peak' : row.planType === 'PACKAGE' ? 'Pachet de ședințe' : 'Abonament';

function AccessWindows({ windows }) {
  if (!windows?.length) return null;
  return <div className="small muted">
    <strong>Acces off-peak</strong>
    <ul className="plan-windows">{windows.map(({ weekday, startMinute, endMinute }, index) =>
      <li key={index}>{weekdays[weekday - 1]} · {clock(startMinute)}–{clock(endMinute)}</li>)}</ul>
  </div>;
}

function Plan({ row, planLabel, revision, retry, archived, onAction, services }) {
  const [expanded, setExpanded] = useState(!archived);
  const path = '/me/subscriptions/' + row.id;
  const credits = useMemberQuery(path + '/credits', revision);
  const terms = useMemberQuery(expanded || row.state === 'FROZEN' ? path + '/conversions' : null, revision);
  const history = terms.data?.subscriptions.find(item => item.id === row.id);
  const [tone, label] = states[row.state] ?? ['', 'Stare necunoscută'];
  const name = planLabel(row.planId, row);
  const isUnlimited = row.planType === 'UNLIMITED';
  const balance = credits.data?.remaining;
  const purchased = credits.data?.purchased;
  const labelBalance = balance === 1 ? '1 ședință rămasă' : balance + ' ședințe rămase';
  const frozen = history?.freezes.filter(item => !item.cancelled && !item.transferredToId) ?? [];
  const serviceName = services.get(row.serviceId)?.name;
  const caption = row.startDate && row.effectiveExpiry ? 'Valabilitate ' + range(row.startDate, row.effectiveExpiry) : 'Valabilitate indisponibilă';

  function details() {
    return <LoadState result={terms} retry={retry} fallback="Nu am putut încărca condițiile abonamentului.">
      <AccessWindows windows={history?.offPeakWindows} />
      {frozen.length > 0 && <div className="small muted"><strong>Perioade de înghețare</strong>
        <ul className="plan-windows">{frozen.map(item => <li key={item.id}>{range(item.startDate, item.endExclusive)}</li>)}</ul>
      </div>}
      {terms.data?.conversions.length > 0 && <p className="small muted"> Conversii în istoricul abonamentului: {terms.data.conversions.length}</p>}
      {row.state === 'ACTIVE' && history && <details className="plan-details">
        <summary>Gestionează abonamentul</summary>
        <div className="actions">
          {history.freezeEligible === true && <button className="button secondary" type="button" onClick={() => onAction('freeze', row)}>Îngheață abonamentul</button>}
          <button className="button secondary" type="button" onClick={() => onAction('convert', row)}>Simulează o conversie</button>
        </div>
      </details>}
    </LoadState>;
  }

  if (archived) return <article className="history-row">
    <div><strong>{name}</strong><p className="small muted">{caption}{balance != null && ' · ' + labelBalance}</p>
      {row.state === 'FROZEN' && details()}
      {row.state !== 'FROZEN' && <details className="plan-details" onToggle={event => setExpanded(event.currentTarget.open)}>
        <summary>Condiții și istoric</summary>{expanded && details()}
      </details>}
    </div><Badge tone={tone}>{label}</Badge>
  </article>;

  return <article className={'member-plan' + (isUnlimited ? ' unlimited' : '')}>
    <Badge tone={tone}>{label}</Badge><h3>{name}</h3>
    <p className="small muted">{caption}</p>
    {isUnlimited ? <p>Acces nelimitat{serviceName ? ' · ' + serviceName : ''}, pe durata abonamentului.</p>
      : <LoadState result={credits} retry={retry} fallback="Nu am putut încărca soldul.">
        {balance != null && purchased > 0 ? <>
          <p className="balance"><strong>{balance}</strong><span>din {purchased} ședințe rămase</span></p>
          <progress value={Math.max(0, balance)} max={purchased} aria-label="Ședințe rămase" />
        </> : <p className="small muted">Sold indisponibil.</p>}
      </LoadState>}
    {details()}
  </article>;
}

function SubscriptionDialog({ action, services, planLabel, dismiss, onSaved }) {
  const { kind, row } = action;
  const today = localDate();
  const freeze = kind === 'freeze';
  const [startDate, setStart] = useState(today);
  const [endExclusive, setEnd] = useState(() => addDays(today, 4));
  const service = services.get(row.serviceId);
  const targets = (service?.plans ?? []).filter(plan => plan.id !== row.planId &&
    (plan.type === 'UNLIMITED' || ['PACKAGE', 'OFF_PEAK'].includes(plan.type) && plan.sessionLimit > 1));
  const [targetPlanId, setTarget] = useState(targets[0]?.id ?? '');
  const [preview, setPreview] = useState(null);
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const request = useRef(null);
  const key = useRef(null);
  const path = '/subscriptions/' + row.id + (freeze ? '/freezes' : '/conversions');
  const freezes = useMemberQuery(freeze ? '/me' + path : null);
  const cancellations = preview?.reservationsToCancel ?? [];
  const transfers = preview?.reservationsToTransfer ?? [];

  useEffect(() => () => request.current?.abort(), []);

  function change(setter, value) {
    setter(value);
    setPreview(null);
    setConsent(false);
    setError('');
    key.current = null;
  }

  function close() {
    if (!request.current) dismiss();
  }

  async function submit(event) {
    event.preventDefault();
    if (request.current) return;
    const confirming = freeze && preview;
    if (confirming && cancellations.length && !consent) return;
    const body = freeze ? { startDate, endExclusive } : { targetPlanId };
    if (confirming) {
      body.previewVersion = preview.previewVersion;
      if (cancellations.length) body.acceptReservationCancellations = true;
      key.current ??= crypto.randomUUID();
    }
    const controller = new AbortController();
    request.current = controller;
    setError('');
    setBusy(true);
    try {
      const result = await api(confirming ? path : path + '/preview', { method: 'POST', body,
        idempotencyKey: confirming ? key.current : undefined, signal: controller.signal });
      if (!controller.signal.aborted) {
        if (confirming) onSaved();
        else setPreview(result);
      }
    } catch (failure) {
      if (!controller.signal.aborted) {
        if (failure.code === 'PREVIEW_STALE') change(setPreview, null);
        const messages = {
          MINIMUM_DURATION_NOT_MET: 'Alege cel puțin patru zile consecutive.',
          ANNUAL_LIMIT_EXCEEDED: 'Perioada depășește numărul de zile disponibile în acest an.',
          FREEZE_OVERLAP: 'Perioada se suprapune cu o înghețare existentă.',
          OUTSIDE_VALIDITY: 'Începutul perioadei trebuie să fie în intervalul de valabilitate.',
          PREVIEW_STALE: 'Situația rezervărilor s-a schimbat. Verifică din nou perioada.',
        };
        setError(messages[failure.code] ?? errorMessage(failure, freeze ? 'Perioada nu poate fi aplicată.' : 'Acest abonament nu poate fi convertit în planul ales.'));
      }
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <StudioDialog onDismiss={close}>
    <div className="dialog-body simple">
      <p className="small muted">{planLabel(row.planId, row)}</p>
      <h2 id="dialog-title">{freeze ? 'Îngheață abonamentul' : 'Simulează o conversie'}</h2>
      <form className="access-form" onSubmit={submit}>
        <fieldset className="access" disabled={busy}>
          <legend>{freeze ? 'Perioada de înghețare' : 'Abonamentul dorit'}</legend>
          {freeze ? <>
            <label className="field-label">Prima zi de înghețare<input type="date" value={startDate} min={today}
              required onChange={event => change(setStart, event.target.value)} /></label>
            <label className="field-label">Prima zi de reluare<input type="date" value={endExclusive}
              min={startDate ? addDays(startDate, 4) : undefined} required onChange={event => change(setEnd, event.target.value)} /></label>
            {freezes.data?.annualUsage.map(item => <p className="small muted" key={item.year}>
              {item.remainingDays} zile disponibile în {item.year}.</p>)}
          </> : targets.length ? <label className="field-label">Plan<select value={targetPlanId}
            onChange={event => change(setTarget, event.target.value)}>{targets.map(plan =>
              <option value={plan.id} key={plan.id}>{plan.name}</option>)}</select></label>
            : <p className="empty">Nu sunt disponibile alte planuri pentru acest serviciu.</p>}
          {preview && <div className="access-note" role="status">
            {freeze ? <p>Noua dată de expirare: {date(preview.effectiveExpiry)}.</p> : <>
              <p>{preview.financialAction === 'COLLECT' ? 'Diferență de plată: ' + preview.difference + ' ' + preview.currency
                : preview.financialAction === 'REFUND' ? 'Sumă propusă pentru restituire: ' + preview.difference.replace(/^-/, '') + ' ' + preview.currency
                  : 'Conversie fără diferență de plată.'}</p>
              <p>{preview.targetSessionLimit != null ? preview.targetSessionLimit + ' ședințe acordate' : preview.targetActiveDays + ' zile de acces acordate'}
                {preview.targetExpiry && ' · expiră la ' + date(preview.targetExpiry)}.</p>
              <AccessWindows windows={preview.targetOffPeakWindows} />
              <p>{preview.managerApprovalRequired ? 'Conversia necesită aprobare de la manager.' : 'Conversia se confirmă la recepție.'}</p>
            </>}
            {transfers.length > 0 && <p>Rezervări transferate: {transfers.map(item => formatDateTime(item.startsAt)).join(', ')}.</p>}
            {cancellations.length > 0 && <p>Rezervări care se anulează: {cancellations.map(item => formatDateTime(item.startsAt)).join(', ')}.</p>}
          </div>}
          {freeze && cancellations.length > 0 && <label className="choice">
            <input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} />
            <span>Accept anularea rezervărilor afișate.</span>
          </label>}
        </fieldset>
        {error && <p className="inline-message error" role="alert">{error}</p>}
        <button className="button primary" type="submit"
          disabled={busy || (!freeze && !targetPlanId) || (freeze && cancellations.length > 0 && !consent)}>
          {busy ? 'Se verifică…' : freeze ? preview ? 'Confirmă înghețarea' : 'Verifică perioada' : 'Calculează diferența'}
        </button>
      </form>
    </div>
  </StudioDialog>;
}

export default function MemberPlans({ result, services, plans, revision, reload }) {
  const [action, setAction] = useState(null);
  const [saved, setSaved] = useState(false);
  const all = result.data?.subscriptions ?? [];
  const active = all.filter(row => row.state === 'ACTIVE').sort((first, second) =>
    Number(second.planType === 'UNLIMITED') - Number(first.planType === 'UNLIMITED'));
  const archived = all.filter(row => row.state !== 'ACTIVE');
  const planLabel = (planId, row) => plans.get(planId)?.name ?? (row ? planFallback(row) : 'Abonament');
  const onAction = (kind, row) => { setSaved(false); setAction({ kind, row }); };
  const shared = { services, planLabel, revision, retry: reload, onAction };
  return <section className="member-section" id="abonamente" aria-labelledby="plans-title">
    <div className="section-head">
      <h2 id="plans-title" tabIndex={-1}>Abonamentele mele</h2>
      {result.data && <p className="muted small">{active.length === 1 ? '1 abonament activ' : active.length + ' abonamente active'}</p>}
    </div>
    {saved && <p className="inline-message success" role="status">Perioada de înghețare a fost confirmată.</p>}
    <LoadState result={result} retry={reload} fallback="Nu am putut încărca abonamentele.">
      <div className="plans">{active.length ? active.map(row => <Plan key={row.id} row={row} {...shared} />)
        : <p className="empty">Nu ai abonamente active.</p>}</div>
      <details className="history" open><summary>Istoricul abonamentelor</summary>
        {archived.length ? archived.map(row => <Plan key={row.id} archived row={row} {...shared} />)
          : <p className="empty">Nu ai abonamente în istoric.</p>}
      </details>
    </LoadState>
    {action && <SubscriptionDialog action={action} services={services} planLabel={planLabel}
      dismiss={() => setAction(null)} onSaved={() => { setAction(null); setSaved(true); reload(); }} />}
  </section>;
}
