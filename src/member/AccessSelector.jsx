import React from 'react';

export default function AccessSelector({ subscriptions, credits, catalog, mode, selectedId, singlePlanId, onChange }) {
  const active = subscriptions.filter(subscription => subscription.state === 'ACTIVE');
  const oneOffPlans = (catalog?.services ?? []).flatMap(service => service.plans ?? [])
    .filter(plan => plan.sessionLimit === 1 && plan.unavailableReason === 'BOOKING_REQUIRED');
  const names = new Map((catalog?.services ?? []).flatMap(service => (service.plans ?? [])
    .map(plan => [plan.id, `${service.name} · ${plan.name}`])));
  return <fieldset className="access-selector">
    <legend>Abonament folosit</legend>
    <label className="access-choice"><input type="radio" name="access-mode" checked={mode === 'automatic'}
      onChange={() => onChange({ mode: 'automatic', selectedId: '', singlePlanId: '' })} />
      <span><strong>Alege automat</strong><small>Serverul aplică politica de consum a studioului.</small></span></label>
    <label className="access-choice"><input type="radio" name="access-mode" checked={mode === 'subscription'}
      onChange={() => onChange({ mode: 'subscription', selectedId: selectedId || active[0]?.id || '', singlePlanId: '' })} />
      <span><strong>Alege un abonament</strong><small>Eligibilitatea se verifică la rezervare.</small></span></label>
    {mode === 'subscription' && <select aria-label="Abonamentul folosit" required value={selectedId}
      onChange={event => onChange({ mode, selectedId: event.target.value, singlePlanId: '' })}>
      <option value="">Alege abonamentul</option>
      {active.map(subscription => {
        const credit = credits[subscription.id];
        const balance = credit ? credit.remaining === null ? 'sold nelimitat' : `${credit.remaining} ședințe rămase` : 'sold în curs de încărcare';
        return <option key={subscription.id} value={subscription.id}>
          {names.get(subscription.planId) || (subscription.planType === 'UNLIMITED' ? 'Abonament nelimitat' : 'Pachet')} · {balance}
        </option>;
      })}
    </select>}
    {oneOffPlans.length > 0 && <>
      <label className="access-choice"><input type="radio" name="access-mode" checked={mode === 'single'}
        onChange={() => onChange({ mode: 'single', selectedId: '', singlePlanId: singlePlanId || oneOffPlans[0]?.id || '' })} />
        <span><strong>Ședință punctuală</strong><small>Plata se înregistrează la studio; rezervarea fixează oferta.</small></span></label>
      {mode === 'single' && <select aria-label="Oferta pentru ședința punctuală" required value={singlePlanId}
        onChange={event => onChange({ mode, selectedId: '', singlePlanId: event.target.value })}>
        <option value="">Alege oferta</option>
        {oneOffPlans.map(plan => <option key={plan.id} value={plan.id}>{names.get(plan.id) || 'Ședință punctuală'} · {plan.price} {plan.currency}</option>)}
      </select>}
    </>}
    <p className="form-note">Soldul și eligibilitatea sunt confirmate de server după operațiune.</p>
  </fieldset>;
}
