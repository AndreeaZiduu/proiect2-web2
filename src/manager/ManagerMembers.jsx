import React, { useState } from 'react';
import { StudioDialog } from '../studio/Editorial.jsx';
import { addDays, formatDateTime, formatDay, localDate } from '../studio/http.js';
import { ActivationRecovery, Feedback, Field, Result, price, useManagerAction, useManagerData, usePaidActivation } from './ManagerData.jsx';

export const displayDate = value => value ? formatDay(value, { day: 'numeric', month: 'long', year: 'numeric' }) : '—';

export function MemberLookup({ onMember }) {
  const action = useManagerAction();
  const [missing, setMissing] = useState(false);
  return <form className="lookup" onSubmit={event => {
    event.preventDefault();
    const email = new FormData(event.currentTarget).get('email');
    setMissing(false);
    void action.run('/members/lookup', { email }, result => {
      setMissing(!result.member);
      onMember(result.member);
    });
  }}>
    <Field label="E-mailul membrului"><input name="email" type="email" required maxLength={254} autoComplete="off" /></Field>
    <button className="button primary" disabled={action.busy}>{action.busy ? 'Se caută…' : 'Caută membrul'}</button>
    <Feedback error={action.error} />
    {missing && <p className="small muted" role="status">Nu există un membru activ cu această adresă.</p>}
  </form>;
}

const stateLabel = {
  ACTIVE: ['sage', '✓ Activ'], FROZEN: ['warm', 'Înghețat'], EXPIRED: ['', 'Expirat'],
  REPLACED: ['', 'Înlocuit'], NOT_STARTED: ['', 'Activare viitoare'],
};

function SubscriptionCard({ row, member, plan, revision, onAction, reload }) {
  const [open, setOpen] = useState(false);
  const base = '/members/' + member.id + '/subscriptions/' + row.id;
  const credits = useManagerData(row.planType === 'UNLIMITED' ? null : base + '/credits', revision);
  const freezes = useManagerData(['ACTIVE', 'FROZEN'].includes(row.state) || open ? base + '/freezes' : null, revision);
  const chain = useManagerData(open ? base + '/conversions' : null, revision);
  const [tone, label] = stateLabel[row.state] ?? ['', 'Stare indisponibilă'];
  const balance = credits.data?.remaining;
  const purchased = credits.data?.purchased;
  const ownTerms = chain.data?.subscriptions.find(item => item.id === row.id);
  return <article className={'member-plan' + (row.planType === 'UNLIMITED' ? ' unlimited' : '')}>
    <span className={'badge ' + tone}>{label}</span>
    <h3>{plan?.name ?? (row.planType === 'UNLIMITED' ? 'Unlimited' : 'Abonament')}</h3>
    <p className="small muted">Valabilitate {displayDate(row.startDate)} – {displayDate(row.effectiveExpiry && addDays(row.effectiveExpiry, -1))}</p>
    {row.planType === 'UNLIMITED' ? <p>Acces nelimitat în perioada de valabilitate.</p> :
      <Result result={credits} retry={reload}>{balance != null && purchased > 0 ? <>
        <p className="balance"><strong>{balance}</strong><span>din {purchased} ședințe rămase</span></p>
        <progress value={Math.max(0, balance)} max={purchased} aria-label="Ședințe rămase" />
      </> : <p className="small muted">Sold indisponibil.</p>}</Result>}
    {row.planType === 'OFF_PEAK' && <p className="small muted">Acces în ferestrele off-peak contractate.</p>}
    {row.state === 'FROZEN' && <Result result={freezes} retry={reload}>
      {freezes.data?.freezes.filter(item => !item.transferredToId && !item.cancellationReason).map(item =>
        <p key={item.id} className="small muted">Înghețat între {displayDate(item.startDate)} și {displayDate(addDays(item.endExclusive, -1))}</p>)}
    </Result>}
    <details className="plan-details" onToggle={event => setOpen(event.currentTarget.open)}>
      <summary>Condiții și istoric</summary>
      {open && <div>
        <Result result={chain} retry={reload}>
          {ownTerms?.offPeakWindows?.length > 0 && <p className="small muted">
            {ownTerms.offPeakWindows.map(window => ['L', 'Ma', 'Mi', 'J', 'V', 'S', 'D'][window.weekday - 1] + ' ' +
              [window.startMinute, window.endMinute].map(value =>
                [Math.floor(value / 60), value % 60].map(unit => String(unit).padStart(2, '0')).join(':')).join('–')).join(' · ')}</p>}
          {chain.data?.conversions.map(conversion => <p className="small muted" key={conversion.id}>
            Conversie {displayDate(conversion.effectiveDate)} · {price(conversion.settlement, conversion.currency)}</p>)}
        </Result>
        {row.state !== 'FROZEN' && <Result result={freezes} retry={reload}>
          {freezes.data?.freezes.map(item => <p key={item.id} className="small muted">
            {displayDate(item.startDate)} – {displayDate(addDays(item.endExclusive, -1))}
            {item.transferredToId ? ' · Transferată' : item.cancellationReason ? ' · Anulată' : ''}
          </p>)}
        </Result>}
      </div>}
    </details>
    {row.state === 'ACTIVE' && <div className="actions">
      {freezes.data?.freezeEligible && <button className="button secondary" type="button" onClick={() => onAction('freeze', row)}>Simulează o înghețare</button>}
      {row.initialSessionLimit !== 1 && row.planType && <button className="button secondary" type="button"
        onClick={() => onAction('conversion', row)}>Simulează o conversie</button>}
    </div>}
  </article>;
}

function SubscriptionAction({ operation, member, plans, dismiss, completed, activationOperations }) {
  const { kind, row } = operation;
  const today = localDate();
  const targets = plans.filter(item => item.canActivate && (!row || (item.serviceId === row.serviceId && item.id !== row.planId)));
  const [planId, setPlanId] = useState(targets[0]?.id ?? '');
  const [preview, setPreview] = useState(null);
  const [input, setInput] = useState(null);
  const [choices, setChoices] = useState([]);
  const [acknowledged, setAcknowledged] = useState(false);
  const [paid, setPaid] = useState(false);
  const [cancellationsAccepted, setCancellationsAccepted] = useState(false);
  const action = useManagerAction();
  const activation = usePaidActivation(member, activationOperations);
  const busy = action.busy || activation.busy;
  const plan = targets.find(item => item.id === planId);
  const activate = kind === 'activate';
  const freeze = kind === 'freeze';
  const path = '/subscriptions/' + row?.id + (freeze ? '/freezes' : '/conversions');
  const cancellations = preview?.reservationsToCancel ?? preview?.effects?.reservationsToCancel ?? [];
  const title = activate ? 'Activare după încasare' : freeze ? 'Simulează o înghețare' : 'Simulează o conversie';

  function reset() {
    setPreview(null);
    setAcknowledged(false);
    setPaid(false);
    setCancellationsAccepted(false);
  }
  function submit(event) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    if (activate) {
      if (!plan || !paid) return;
      const reference = values.get('evidence').trim();
      activation.run({ planId,
        payment: { amount: plan.price, currency: plan.currency, ...(reference ? { evidence: reference } : {}) } }, completed);
      return;
    }
    const retroactive = freeze && values.get('startDate') < today;
    const endpoint = retroactive ? '/financial-reconciliations' : path;
    if (preview) {
      if (!acknowledged || cancellations.length && !cancellationsAccepted || preview.financialAction === 'COLLECT' && !paid) return;
      const body = { ...input, previewVersion: preview.previewVersion,
        ...(retroactive ? { action: 'APPROVE_RETROACTIVE' } : {}),
        ...(!freeze ? { acceptedDifference: preview.difference, ...(paid ? { paymentReceived: true } : {}) } : {}),
        ...(cancellations.length ? { acceptReservationCancellations: true } : {}) };
      void action.run(endpoint, body, completed, 'POST', failure => {
        if (failure.code === 'PREVIEW_STALE') reset();
        return false;
      });
      return;
    }
    const body = freeze ? {
      startDate: values.get('startDate'), endExclusive: values.get('endExclusive'),
      ...(values.get('reason').trim() ? { reason: values.get('reason').trim() } : {}),
      ...(values.has('short') ? { overrideMinimumDuration: true } : {}),
      ...(values.has('annual') ? { overrideAnnualLimit: true } : {}),
      ...(retroactive ? { subscriptionId: row.id, action: 'PREVIEW_RETROACTIVE' } : {}),
    } : { targetPlanId: planId, ...(choices.length ? { selectedReservationIds: values.getAll('transfer') } : {}) };
    setInput(body);
    void action.run(retroactive ? endpoint : path + '/preview', body, setPreview, 'POST', failure => {
      if (failure.code === 'RESERVATION_SELECTION_REQUIRED') {
        setChoices(failure.details.reservations);
        return true;
      }
      return false;
    });
  }

  return <StudioDialog onDismiss={() => { if (!busy) dismiss(); }}>
    <div className="dialog-body simple">
      <h2 id="dialog-title">{title}</h2>
      {activate && activation.pending ? <ActivationRecovery activation={activation} onComplete={completed} />
        : <form className="access-form" onSubmit={submit}>
        <fieldset className="access" disabled={busy} onChange={event => {
          if (['plan', 'startDate', 'endExclusive', 'reason', 'short', 'annual', 'transfer'].includes(event.target.name)) reset();
        }}>
          <legend>{freeze ? 'Perioada de înghețare' : 'Oferta comercială'}</legend>
          {freeze ? <>
            <Field label="Prima zi de înghețare"><input type="date" name="startDate" defaultValue={today} required /></Field>
            <Field label="Prima zi de reluare"><input type="date" name="endExclusive" defaultValue={addDays(today, 4)} required /></Field>
            <Field label="Justificare pentru derogare sau perioadă retroactivă"><input name="reason" /></Field>
            <label className="choice"><input type="checkbox" name="short" /> Autorizează o perioadă sub 4 zile</label>
            <label className="choice"><input type="checkbox" name="annual" /> Autorizează depășirea plafonului anual</label>
          </> : <Field label="Plan"><select name="plan" value={planId} onChange={event => { setPlanId(event.target.value); setChoices([]); }} required>
            {!targets.length && <option value="">Nu există oferte eligibile</option>}
            {targets.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select></Field>}
          {activate && plan && <>
            <p>Suma de încasat integral: <strong>{price(plan.price, plan.currency)}</strong></p>
            <Field label="Referința încasării (opțional)"><input name="evidence" /></Field>
          </>}
          {!freeze && choices.length > 0 && <div>
            <p>Alege rezervările care se transferă.</p>
            {choices.map(item => <label className="choice" key={item.reservationId}>
              <input type="checkbox" name="transfer" value={item.reservationId} checked={item.required ? true : undefined}
                disabled={!item.eligible} onChange={item.required ? () => {} : undefined} /> {formatDateTime(item.startsAt)}
            </label>)}
          </div>}
          {preview && <div className="access-note" role="status">
            {freeze ? <p>Expirarea recalculată: {displayDate(preview.effectiveExpiry ?? preview.corrected?.subscriptions.at(-1)?.effectiveExpiryDate)}.</p>
              : <p>Expirarea după conversie: {displayDate(preview.targetExpiry)}.</p>}
            {(preview.difference ?? preview.effects?.economicDifference) != null &&
              <p>Diferență: {price(preview.difference ?? preview.effects.economicDifference, preview.currency ?? row.currency)}.</p>}
            {preview.effects?.dueDate && <p>Scadența restituirii: {displayDate(preview.effects.dueDate)}.</p>}
            {(preview.reservationsToTransfer ?? []).map(item => <p key={item.reservationId}>Se transferă clasa din {formatDateTime(item.startsAt)}.</p>)}
            {cancellations.map(item => <p key={item.reservationId}>Se anulează clasa din {formatDateTime(item.startsAt)}.</p>)}
          </div>}
          {preview && <label className="choice"><input type="checkbox" checked={acknowledged}
            onChange={event => setAcknowledged(event.target.checked)} required /> Confirm condițiile și acordul membrului</label>}
          {cancellations.length > 0 && <label className="choice"><input type="checkbox" checked={cancellationsAccepted}
            onChange={event => setCancellationsAccepted(event.target.checked)} required /> Accept anularea rezervărilor afișate</label>}
          {(activate || preview?.financialAction === 'COLLECT') && <label className="choice">
            <input type="checkbox" checked={paid} required onChange={event => setPaid(event.target.checked)} /> Confirm încasarea integrală
          </label>}
        </fieldset>
        <Feedback error={action.error || activation.error} />
        <button className="button primary" disabled={busy || (!freeze && !plan)}>
          {busy ? 'Se verifică…' : activate ? 'Activează abonamentul' : preview ? 'Confirmă operațiunea' : 'Calculează simularea'}
        </button>
      </form>}
    </div>
  </StudioDialog>;
}

function Expirations({ plans }) {
  const [days, setDays] = useState('30');
  const [revision, setRevision] = useState(0);
  const report = useManagerData('/reports/expiring-subscriptions?days=' + days, revision);
  return <section className="pane content-card area-section">
    <div className="section-head"><h3>Expirări și remindere</h3><Field label="Orizont">
      <select value={days} onChange={event => setDays(event.target.value)}>
        <option value="7">7 zile</option><option value="30">30 de zile</option><option value="60">60 de zile</option>
      </select>
    </Field></div>
    <Result result={report} retry={() => setRevision(value => value + 1)}>
      {report.data?.subscriptions.length ? report.data.subscriptions.map(item =>
        <div className="data-row" key={item.subscriptionId}>
          <div><strong>{plans.get(item.planId)?.name ?? 'Abonament'}</strong>
            <p className="small muted">Expiră la {displayDate(item.effectiveExpiry)}</p></div>
          <span className="badge warm">Expiră în curând</span>
        </div>) : <p className="small muted">Nicio expirare în perioada selectată.</p>}
    </Result>
    <p className="small muted">Remindere interne automate la 7, 3 și 1 zi înainte de expirare.</p>
  </section>;
}

export default function ManagerMembers({ member, onMember, activationOperations }) {
  const [revision, setRevision] = useState(0);
  const [operation, setOperation] = useState(null);
  const [notice, setNotice] = useState('');
  const subscriptions = useManagerData(member ? '/members/' + member.id + '/subscriptions' : null, revision);
  const catalog = useManagerData('/commercial-catalog', revision);
  const plans = (catalog.data?.services ?? []).flatMap(service => service.plans.map(item => ({ ...item, serviceId: service.id })));
  const byId = new Map(plans.map(item => [item.id, item]));
  const rows = subscriptions.data?.subscriptions ?? [];
  const active = rows.filter(row => row.state === 'ACTIVE').sort((a, b) => Number(b.planType === 'UNLIMITED') - Number(a.planType === 'UNLIMITED'));
  const historical = rows.filter(row => row.state !== 'ACTIVE');
  const reload = () => setRevision(value => value + 1);
  const onAction = (kind, row) => { setNotice(''); setOperation({ kind, row }); };
  return <section className="manager-page" id="membri" aria-labelledby="members-title">
    <h2 id="members-title">Fișa membrului</h2>
    <div className="pane profile-summary">
      <MemberLookup onMember={onMember} />
      {member && <div className="data-row"><div><h3>{member.email}</h3>
        <p className="small muted">{active.length} {active.length === 1 ? 'abonament activ' : 'abonamente active'}</p></div>
        <button className="button secondary" type="button" onClick={() => onAction('activate')} disabled={!catalog.data && !activationOperations.current.has(member.id)}>Activare după încasare</button>
      </div>}
    </div>
    <Feedback success={notice} />
    {catalog.error && <Result result={catalog} retry={reload} />}
    {member && <Result result={subscriptions} retry={reload}>
      {[['Abonamente active', active], ['Abonamente înghețate și expirate', historical]].map(([label, items]) =>
        <section key={label} className="active-plans"><h3>{label}</h3>
          <div className="plans">{items.length ? items.map(row => <SubscriptionCard key={row.id} row={row}
            member={member} plan={byId.get(row.planId)} revision={revision} onAction={onAction} reload={reload} />)
            : <p className="empty">Niciun abonament în această secțiune.</p>}</div>
        </section>)}
    </Result>}
    <Expirations plans={byId} />
    {operation && <SubscriptionAction activationOperations={activationOperations} operation={operation} member={member} plans={plans}
      dismiss={() => setOperation(null)} completed={() => { setOperation(null); reload(); setNotice('Operațiunea a fost înregistrată.'); }} />}
  </section>;
}
