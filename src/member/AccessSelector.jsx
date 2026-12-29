import React, { useState } from 'react';
import { StudioDialog } from '../studio/Editorial.jsx';
import { Availability, Badge, classImage, dayLabel, LoadState } from './MemberAgenda.jsx';
import { useMemberQuery } from './useMemberQuery.js';
import { classClock, localDate } from '../studio/http.js';

const priceFormat = new Intl.NumberFormat('ro-RO', { maximumFractionDigits: 2 });
const money = (amount, currency) => priceFormat.format(Number(amount)) + (currency === 'RON' ? ' lei' : ' ' + currency);

function Choice({ name, value, checked, onChange, children, caption, disabled }) {
  return <label className="choice">
    <input type="radio" name={name} value={value} checked={checked} onChange={onChange} disabled={disabled} />
    <span><strong>{children}</strong>{caption && <small>{caption}</small>}</span>
  </label>;
}

function AccessForm({ options, kind, offer, plans, saving, error, onSubmit }) {
  const [mode, setMode] = useState(() => offer ? 'original' : options.automaticSubscriptionId ? 'auto' : 'single');
  const [selectedId, setSelectedId] = useState(options.automaticSubscriptionId ?? '');
  const [planId, setPlanId] = useState(options.singleSessions[0]?.planId ?? '');
  const isOriginal = mode === 'original';
  const isSingle = mode === 'single' || (isOriginal && !!offer.singleSessionPlanId);
  const selectedOffer = options.singleSessions.find(plan => plan.planId === planId);
  const available = mode === 'auto' ? !!options.automaticSubscriptionId : mode === 'manual' ? !!selectedId
    : isOriginal ? true : !!selectedOffer;
  const title = kind === 'join' ? 'Înscrie-te pe listă' : isSingle ? 'Trimite cererea' : offer ? 'Confirmă oferta' : 'Rezervă clasa';

  function submit(event) {
    event.preventDefault();
    if (!available || saving) return;
    if (mode === 'manual') onSubmit({ selectedId });
    else if (mode === 'single') onSubmit({ singleSessionPlanId: planId });
    else if (mode === 'auto' && offer) onSubmit({ selectedId: options.automaticSubscriptionId });
    else onSubmit({});
  }

  return <form className="access-form" onSubmit={submit}>
    <fieldset className="access" disabled={saving}>
      <legend>Modalitate de acces</legend>
      {offer && <Choice name="access" value="original" checked={isOriginal} onChange={() => setMode('original')}>
        Păstrează opțiunea înscrierii
      </Choice>}
      <Choice name="access" value="auto" checked={mode === 'auto'} onChange={() => setMode('auto')}
        disabled={!options.automaticSubscriptionId} caption="Alegem un abonament eligibil pentru clasă.">
        Alege automat abonamentul
      </Choice>
      <Choice name="access" value="manual" checked={mode === 'manual'} onChange={() => setMode('manual')}
        disabled={!options.subscriptions.length}>Alege manual abonamentul</Choice>
      {mode === 'manual' && <div className="eligible" id="eligible-plans">
        {options.subscriptions.map(plan => <Choice name="subscription" key={plan.id} value={plan.id}
          checked={selectedId === plan.id} onChange={() => setSelectedId(plan.id)}
          caption={plan.remaining === null ? 'Acces nelimitat' : plan.remaining + ' ședințe rămase'}>
          {plans.get(plan.planId)?.name ?? 'Abonament'}
        </Choice>)}
      </div>}
      <Choice name="access" value="single" checked={mode === 'single'} onChange={() => setMode('single')}
        disabled={!options.singleSessions.length} caption={selectedOffer && money(selectedOffer.price, selectedOffer.currency)}>
        Ședință punctuală
      </Choice>
      {mode === 'single' && options.singleSessions.length > 1 && <div className="eligible">
        {options.singleSessions.map(plan => <Choice name="session" key={plan.planId} value={plan.planId}
          checked={planId === plan.planId} onChange={() => setPlanId(plan.planId)} caption={money(plan.price, plan.currency)}>
          {plans.get(plan.planId)?.name ?? 'Ședință punctuală'}
        </Choice>)}
      </div>}
      {isSingle && <p className="access-note">Rezervarea se confirmă după plata integrală la recepție.</p>}
    </fieldset>
    {error && <p className="inline-message error" role="alert">{error}</p>}
    <button type="submit" className="button primary" disabled={!available || saving}>
      {saving ? 'Se trimite…' : title}<span aria-hidden="true">→</span>
    </button>
  </form>;
}

export default function AccessSelector({ dialog, service, plans, saving, error, dismiss, submit }) {
  const { row, kind, offer } = dialog;
  const [revision, setRevision] = useState(0);
  const resource = useMemberQuery('/me/classes/' + row.id + '/booking-options', revision);
  return <StudioDialog onDismiss={dismiss}>
    <img className="dialog-photo" src={classImage(service)} alt="" />
    <div className="dialog-body">
      <p className="small muted">{dayLabel(localDate(new Date(row.startsAt)))} · <strong>{classClock(row.startsAt)}</strong>
        {row.durationMinutes && ' · ' + row.durationMinutes + ' min'}</p>
      <h2 id="dialog-title">{service?.name ?? 'Clasă Pilates'}</h2>
      <div className="class-meta">{offer ? <Badge tone="sage">Loc oferit</Badge> : <Availability row={row} />}</div>
      <LoadState result={resource} retry={() => setRevision(value => value + 1)} fallback="Nu am putut verifica opțiunile de acces.">
        {resource.data && <AccessForm key={revision} options={resource.data} kind={kind} offer={offer}
          plans={plans} saving={saving} error={error} onSubmit={submit} />}
      </LoadState>
    </div>
  </StudioDialog>;
}
