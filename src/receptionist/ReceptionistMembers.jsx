import React, { useState } from 'react';
import { addDays, formatDateTime, formatDay, localDate } from '../studio/http.js';
import { StudioDialog } from '../studio/Editorial.jsx';
import { ActivationRecovery, Feedback, Field, Result, price, useManagerAction as useAction,
  useManagerData as useData, usePaidActivation } from '../manager/ManagerData.jsx';
import { MemberLookup, plansFrom, ReceiptLink } from './ReceptionistData.jsx';

const sourceName = { NOR: 'Oferta NOR', ACADEMIC: 'Produse academice' };
const validityUnits = { DAY: ['zi', 'zile'], WEEK: ['săptămână', 'săptămâni'], MONTH: ['lună', 'luni'] };
const availabilityName = {
  BOOKING_REQUIRED: 'Prin rezervare',
  OFF_PEAK_NOT_CONFIGURED: 'Ferestre off-peak neconfigurate',
  INCOMPLETE_PLAN: 'Ofertă incompletă',
};
const states = {
  ACTIVE: 'Activ', FROZEN: 'Înghețat', NOT_STARTED: 'Neînceput',
  EXPIRED: 'Expirat', REPLACED: 'Înlocuit',
};
const date = value => value ? formatDay(value, { day: 'numeric', month: 'long', year: 'numeric' }) : 'Indisponibilă';

export function ReceptionistCatalog({ catalog, reload }) {
  const plans = plansFrom(catalog);
  return <Result result={catalog} retry={reload}>
    <div className="reception-columns">
      {Object.entries(sourceName).map(([source, label]) => {
        const offers = plans.filter(plan => plan.source === source);
        return <section className="reception-panel" key={source}>
          <h2>{label}</h2>
          {offers.length ? offers.map(plan => <article className="reception-inset" key={plan.id}>
            <div className="section-head">
              <h3>{plan.name}</h3>
              <span className={'badge ' + (plan.canActivate ? 'sage' : 'warm')}>{plan.canActivate
                ? 'Disponibil' : availabilityName[plan.unavailableReason] ?? 'Indisponibil'}</span>
            </div>
            <p className="small muted">{plan.serviceName}
              {plan.validityValue && validityUnits[plan.validityUnit] ?
                ' · Valabilitate ' + plan.validityValue + ' ' + validityUnits[plan.validityUnit][plan.validityValue === 1 ? 0 : 1] : ''}
            </p>
            {plan.price != null && <p className="time">{price(plan.price, plan.currency)}</p>}
            {plan.unavailableReason === 'BOOKING_REQUIRED' ? <a className="button secondary" href="#orar">Alege clasa din orar</a>
              : plan.canActivate && <a className="button secondary" href="#membri">Identifică membrul pentru activare</a>}
          </article>) : <p className="empty" role="status">Nicio ofertă disponibilă.</p>}
        </section>;
      })}
    </div>
  </Result>;
}

function Subscription({ member, row, plan, revision, reload, openOperation }) {
  const [historyOpen, setHistoryOpen] = useState(false);
  const base = '/members/' + member.id + '/subscriptions/' + row.id;
  const credits = useData(row.planType === 'UNLIMITED' ? null : base + '/credits', revision);
  const freezes = useData(row.state === 'ACTIVE' || row.state === 'FROZEN' || historyOpen ? base + '/freezes' : null, revision);
  const conversions = useData(historyOpen ? base + '/conversions' : null, revision);

  return <article className="reception-inset">
    <div className="section-head">
      <h3>{plan?.name ?? (row.planType === 'UNLIMITED' ? 'Abonament nelimitat' : 'Abonament')}</h3>
      <span className={'badge ' + (row.state === 'ACTIVE' ? 'sage' : 'warm')}>{states[row.state] ?? 'Stare indisponibilă'}</span>
    </div>
    <p className="small muted">Expiră la {date(row.effectiveExpiry)}</p>
    {row.planType === 'UNLIMITED' ? <p>Acces nelimitat în perioada de valabilitate.</p> :
      <Result result={credits} retry={reload}>
        <p>{credits.data?.remaining != null ? credits.data.remaining + ' ședințe rămase' : 'Sold indisponibil.'}</p>
      </Result>}
    {row.planType === 'OFF_PEAK' && <p className="small muted">Acces în ferestrele off-peak contractate.</p>}
    {row.state === 'ACTIVE' && <div className="actions">
      {freezes.data?.freezeEligible && <button className="button secondary" type="button"
        onClick={() => openOperation({ kind: 'freeze', row, annualUsage: freezes.data.annualUsage })}>Îngheață abonamentul</button>}
      {row.initialSessionLimit !== 1 && row.planType && <button className="button secondary" type="button"
        onClick={() => openOperation({ kind: 'conversion', row })}>Simulează o conversie</button>}
    </div>}
    <details onToggle={event => setHistoryOpen(event.currentTarget.open)}>
      <summary>Istoric abonamente și înghețări</summary>
      {historyOpen && <>
        <Result result={freezes} retry={reload}>
          {freezes.data?.freezes.length ? freezes.data.freezes.map(item => <p key={item.id} className="small muted">
            {date(item.startDate)} – {date(addDays(item.endExclusive, -1))}
            {item.transferredToId ? ' · Transferată' : item.cancellationReason ? ' · Anulată' : ''}
          </p>) : <p className="small muted">Fără înghețări înregistrate.</p>}
        </Result>
        <Result result={conversions} retry={reload}>
          {(conversions.data?.conversions ?? []).map(item => <p key={item.id} className="small muted">
            Conversie {date(item.effectiveDate)} · {price(item.settlement, item.currency)}
          </p>)}
        </Result>
      </>}
    </details>
  </article>;
}

function SubscriptionDialog({ operation, member, plans, close, completed, activationOperations }) {
  const { kind, row } = operation;
  const activate = kind === 'activate';
  const freeze = kind === 'freeze';
  const title = activate ? 'Activează un abonament' : freeze ? 'Îngheață abonamentul' : 'Simulează o conversie';
  const [planId, setPlanId] = useState('');
  const [preview, setPreview] = useState(null);
  const [savedInput, setSavedInput] = useState(null);
  const [choices, setChoices] = useState([]);
  const [feedback, setFeedback] = useState('');
  const action = useAction();
  const activation = usePaidActivation(member, activationOperations);
  const busy = action.busy || activation.busy;
  const completeActivation = result => completed('Abonament activat după încasarea integrală.', result.payment.id);
  const today = localDate();
  const targets = plans.filter(item => item.canActivate && (!row ||
    (item.serviceId === row.serviceId && item.id !== row.planId)));
  const plan = targets.find(item => item.id === planId);
  const path = '/subscriptions/' + row?.id + (freeze ? '/freezes' : '/conversions');
  const cancellations = preview?.reservationsToCancel ?? [];
  const blocked = preview?.managerApprovalRequired || preview?.financialAction === 'REFUND';

  function handleFailure(error) {
    if (error.code === 'PREVIEW_STALE') {
      setPreview(null);
      setFeedback('Situația s-a schimbat. Refă simularea înainte de confirmare.');
      return true;
    }
    if (error.code === 'RESERVATION_SELECTION_REQUIRED') {
      setChoices(error.details.reservations);
      setFeedback('Alege rezervările care se transferă.');
      return true;
    }
    return false;
  }

  function submit(event) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    setFeedback('');
    if (activate) {
      if (!plan || !values.has('paid')) return;
      activation.run({ planId, payment: { amount: plan.price, currency: plan.currency } }, completeActivation);
      return;
    }
    if (preview) {
      if (blocked || !values.has('accepted') || (cancellations.length && !values.has('acceptCancellations')) ||
          (preview.financialAction === 'COLLECT' && !values.has('paid'))) return;
      const body = { ...savedInput, previewVersion: preview.previewVersion,
        ...(cancellations.length ? { acceptReservationCancellations: true } : {}),
        ...(!freeze ? { acceptedDifference: preview.difference,
          ...(preview.financialAction === 'COLLECT' ? { paymentReceived: true } : {}) } : {}),
      };
      void action.run(path, body, () => completed(freeze ? 'Înghețarea a fost înregistrată.' : 'Conversia a fost confirmată.'),
        'POST', handleFailure);
      return;
    }
    const input = freeze ? { startDate: values.get('startDate'), endExclusive: values.get('endExclusive') }
      : { targetPlanId: planId, ...(choices.length ? { selectedReservationIds:
        choices.filter(item => item.required || values.getAll('transfer').includes(item.reservationId)).map(item => item.reservationId) } : {}) };
    setSavedInput(input);
    void action.run(path + '/preview', input, setPreview, 'POST', handleFailure);
  }

  return <StudioDialog onDismiss={() => { if (!busy) close(); }}>
    <div className="dialog-body reception-stack">
      <h2 id="dialog-title">{title}</h2>
      <p className="small muted">Membru identificat · <strong>{member.email}</strong></p>
      {activate && activation.pending ? <ActivationRecovery activation={activation} onComplete={completeActivation} />
        : <form className="access-form" onSubmit={submit}>
        <fieldset className="access" disabled={busy} onChange={event => {
          if (['plan', 'startDate', 'endExclusive', 'transfer'].includes(event.target.name)) {
            setPreview(null);
            setFeedback('');
          }
        }}>
          <legend>{freeze ? 'Perioada de înghețare' : 'Oferta comercială'}</legend>
          {freeze ? <>
            <Field label="Prima zi de înghețare"><input type="date" name="startDate" min={today} defaultValue={today} required /></Field>
            <Field label="Prima zi de reluare"><input type="date" name="endExclusive" min={addDays(today, 4)}
              defaultValue={addDays(today, 4)} required /></Field>
            {(operation.annualUsage ?? []).map(item => <p key={item.year} className="small muted">
              {item.remainingDays} zile disponibile în {item.year}.
            </p>)}
          </> : <Field label="Plan"><select required name="plan" value={planId} onChange={event => {
            setPlanId(event.target.value);
            setChoices([]);
          }}>
            <option value="">{targets.length ? 'Alege planul' : 'Nu există oferte eligibile'}</option>
            {targets.map(item => <option key={item.id} value={item.id}>{item.name} · {item.serviceName}</option>)}
          </select></Field>}
          {activate && plan && <p>Sumă integrală · <strong>{price(plan.price, plan.currency)}</strong></p>}
          {choices.length > 0 && <div className="reception-stack">
            <p>Alege rezervările care se transferă.</p>
            {choices.map(item => <label className="choice" key={item.reservationId}>
              <input type="checkbox" name="transfer" value={item.reservationId}
                defaultChecked={item.required} disabled={item.required || !item.eligible} />
              {formatDateTime(item.startsAt)} {item.required && '· Obligatorie'}
            </label>)}
          </div>}
          {preview && <div className="inline-message" role="status">
            <p>Noua expirare: {date(freeze ? preview.effectiveExpiry : preview.targetExpiry)}.</p>
            {!freeze && <p>Diferență de plată: {price(preview.difference, preview.currency)}.</p>}
            {(preview.reservationsToTransfer ?? []).map(item => <p key={item.reservationId}>
              Se transferă clasa din {formatDateTime(item.startsAt)}.</p>)}
            {cancellations.map(item => <p key={item.reservationId}>
              Se anulează clasa din {formatDateTime(item.startsAt)}.
              {freeze && (item.creditRestored ? ' Credit restituit.' : ' Credit reținut.')}
            </p>)}
            {preview.freezesToCancel?.length > 0 && <>
              <p>Înghețări programate care se anulează</p>
              <ul>{preview.freezesToCancel.map(item => <li key={item.id}>
                {date(item.startDate)} – {date(addDays(item.endExclusive, -1))}
              </li>)}</ul>
            </>}
            {blocked && <p>Conversia necesită confirmarea managerului.</p>}
          </div>}
          {preview && !blocked && <label className="choice">
            <input type="checkbox" name="accepted" required /> Membrul a acceptat condițiile afișate.
          </label>}
          {preview && !blocked && cancellations.length > 0 && <label className="choice">
            <input type="checkbox" name="acceptCancellations" required /> Membrul a acceptat anularea rezervărilor afișate.
          </label>}
          {!blocked && ((activate && plan) || preview?.financialAction === 'COLLECT') && <label className="choice">
            <input type="checkbox" name="paid" required /> Am încasat integral suma indicată.
          </label>}
        </fieldset>
        <Feedback error={action.error || activation.error || feedback} />
        {!blocked && <button className="button primary" disabled={busy || (!freeze && !plan)}>
          {busy ? 'Se verifică…' : activate ? 'Confirmă plata integrală și activarea'
            : preview ? 'Confirmă operațiunea' : freeze ? 'Simulează înghețarea' : 'Calculează diferența'}
        </button>}
      </form>}
    </div>
  </StudioDialog>;
}

function FinancialRecord({ result, reload }) {
  const data = result.data;
  const debts = [...(data?.memberDebts ?? []).map(row => ({ ...row, label: 'De încasat de la membru' })),
    ...(data?.studioDebts ?? []).map(row => ({ ...row, label: 'De restituit de studio' }))];
  const receipts = data?.movements.filter(row => row.kind === 'COLLECTION').toReversed() ?? [];
  return <section className="reception-inset">
    <h3>Încasări și documente</h3>
    <Result result={result} retry={reload}>
      {debts.length ? debts.map(row => <div className="reception-line" key={row.label + row.id}>
        <div><strong>{row.label} · {price(row.remaining, row.currency)}</strong>
          <p className="small muted">{row.dueDate ? 'Scadență ' + date(row.dueDate) : 'Fără scadență aprobată'}</p></div>
        <span className="badge warm">{row.status === 'SETTLED' ? 'Decontată' :
          row.status === 'OVERDUE' ? 'Restantă' : 'În așteptare'}</span>
      </div>) : <p className="small muted">Nicio obligație financiară înregistrată.</p>}
      {receipts.length ? receipts.map(row => <div className="reception-line" key={row.id}>
        <div><strong>{price(row.amount, row.currency)} · Încasare confirmată</strong>
          <p className="small muted">{formatDateTime(row.occurredAt)}</p></div>
        <ReceiptLink entryId={row.id} />
      </div>) : <p className="small muted">Nicio chitanță disponibilă.</p>}
    </Result>
  </section>;
}

export function ReceptionistMembers({ catalog, reloadCatalog, activationOperations }) {
  const [member, setMember] = useState(null);
  const [operation, setOperation] = useState(null);
  const [notice, setNotice] = useState(null);
  const [revision, setRevision] = useState(0);
  const base = member && '/members/' + member.id;
  const subscriptions = useData(base ? base + '/subscriptions' : null, revision);
  const financial = useData(base ? base + '/receivables' : null, revision);
  const plans = plansFrom(catalog);
  const reload = () => setRevision(value => value + 1);

  return <section className="reception-columns" aria-label="Membri">
    <section className="reception-panel">
      <h2>Identifică membrul</h2>
      <MemberLookup onMember={match => { setMember(match); setOperation(null); setNotice(null); }} />
    </section>
    <section className="reception-panel reception-detail" aria-labelledby="reception-member">
      <h2 id="reception-member">Fișa membrului</h2>
      {!member ? <p className="empty">Identifică un membru pentru a consulta fișa.</p> : <>
        <div className="section-head"><span className="badge sage">Membru identificat</span><strong>{member.email}</strong></div>
        <section className="reception-stack">
          <div className="section-head"><h3>Abonamente</h3>
            <button type="button" className="button primary" disabled={!activationOperations.current.has(member.id) && (catalog.pending || !plans.some(plan => plan.canActivate))}
              onClick={() => setOperation({ kind: 'activate' })}>Activează cu încasare</button>
          </div>
          <Result result={catalog} retry={reloadCatalog} />
          <Result result={subscriptions} retry={reload}>
            {subscriptions.data?.subscriptions.length ? subscriptions.data.subscriptions.map(row =>
              <Subscription key={row.id} member={member} row={row} plan={plans.find(plan => plan.id === row.planId)}
                revision={revision} reload={reload} openOperation={setOperation} />) :
              <p className="empty">Membrul nu are abonamente înregistrate.</p>}
          </Result>
        </section>
        <FinancialRecord result={financial} reload={reload} />
        {notice && <div className="reception-stack"><Feedback success={notice.message} /><ReceiptLink entryId={notice.entryId} /></div>}
      </>}
    </section>
    {operation && member && <SubscriptionDialog activationOperations={activationOperations} operation={operation} member={member} plans={plans}
      close={() => setOperation(null)} completed={(message, entryId) => {
        setOperation(null);
        setNotice({ message, entryId });
        reload();
      }} />}
  </section>;
}
