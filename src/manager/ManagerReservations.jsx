import React, { useState } from 'react';
import { Feedback, Field, Result, price, useManagerAction, useManagerData } from './ManagerData.jsx';
import { displayDate, MemberLookup } from './ManagerMembers.jsx';

function BookMember({ row, onSaved }) {
  const [member, setMember] = useState(null);
  const [mode, setMode] = useState('automatic');
  const [specific, setSpecific] = useState('');
  const [sessionPlan, setSessionPlan] = useState('');
  const [notice, setNotice] = useState('');
  const action = useManagerAction();
  const catalog = useManagerData('/commercial-catalog');
  const offPeak = useManagerData(mode === 'single' ? '/settings/off-peak' : null);
  const [revision, setRevision] = useState(0);
  const grants = useManagerData(member && mode === 'manual' ? '/members/' + member.id + '/subscriptions' : null, revision);
  const options = catalog.data?.services.find(service => service.id === row.serviceId)?.plans ?? [];
  const punctual = options.filter(plan => plan.sessionLimit === 1 && ['PACKAGE', 'OFF_PEAK'].includes(plan.type));
  const bookable = punctual.filter(plan => plan.type === 'PACKAGE' ||
    offPeak.data?.plans.some(item => item.planId === plan.id && item.windows.length));
  const usable = (grants.data?.subscriptions ?? []).filter(grant =>
    grant.serviceId === row.serviceId && ['ACTIVE', 'FROZEN', 'NOT_STARTED'].includes(grant.state));

  return <details>
    <summary className="button secondary">Rezervă pentru membru</summary>
    <MemberLookup onMember={match => { setMember(match); setSpecific(''); setNotice(''); }} />
    {member && <form className="access-form" onSubmit={event => {
      event.preventDefault();
      const access = mode === 'manual' ? { selectedId: specific } : mode === 'single' ? { singleSessionPlanId: sessionPlan } : {};
      void action.run('/classes/' + row.id + '/reservations', { memberId: member.id, ...access }, result => {
        setNotice(result.paymentPending ? 'Cerere în așteptarea plății integrale.' : 'Rezervarea a fost confirmată.');
        onSaved();
      });
    }}>
      <p className="small muted">{member.email}</p>
      <Field label="Modalitate de acces"><select value={mode} onChange={event => setMode(event.target.value)}>
        <option value="automatic">Alege automat abonamentul</option>
        <option value="manual">Alege manual abonamentul</option>
        {punctual.length > 0 && <option value="single">Ședință punctuală</option>}
      </select></Field>
      {mode === 'manual' && <Result result={grants} retry={() => setRevision(value => value + 1)}>
        <Field label="Abonament"><select value={specific} onChange={event => setSpecific(event.target.value)} required>
          <option value="">Alege abonamentul</option>
          {usable.map(grant => <option value={grant.id} key={grant.id}>
            {options.find(item => item.id === grant.planId)?.name ?? 'Abonament'} · expiră la {displayDate(grant.effectiveExpiry)}
          </option>)}
        </select></Field>
        <p className="small muted">Eligibilitatea și soldul se verifică la rezervare.</p>
      </Result>}
      {mode === 'single' && <Field label="Ofertă punctuală"><select value={sessionPlan}
        onChange={event => setSessionPlan(event.target.value)} required>
        <option value="">Alege oferta</option>
        {bookable.map(plan => <option key={plan.id} value={plan.id}>{plan.name} · {price(plan.price, plan.currency)}</option>)}
      </select></Field>}
      {mode === 'single' && <p className="small muted">Locul se confirmă după încasarea integrală. Accesul off-peak se verifică la rezervare.</p>}
      <Feedback error={action.error} success={notice} />
      <button className="button primary" disabled={action.busy || mode === 'manual' && !specific || mode === 'single' && !sessionPlan}>
        {mode === 'single' ? 'Trimite cererea' : 'Confirmă rezervarea'}
      </button>
    </form>}
  </details>;
}

export function CancelReservation({ label, id, onSaved }) {
  const action = useManagerAction();
  const [open, setOpen] = useState(false);
  return open ? <div className="access-form">
    <p className="small muted">Confirmi anularea {label}? Creditul se restituie când anularea are loc cu cel puțin 24 de ore înainte.</p>
    <Feedback error={action.error} />
    <div className="actions">
      <button type="button" className="button secondary" disabled={action.busy} onClick={() => setOpen(false)}>Păstrează</button>
      <button type="button" className="button danger" disabled={action.busy} onClick={() => {
        void action.run('/reservations/' + id + '/cancel', {}, onSaved);
      }}>Confirmă anularea rezervării</button>
    </div>
  </div> : <button type="button" className="button secondary" onClick={() => setOpen(true)}>
    {label === 'cererii' ? 'Anulează cererea' : 'Anulează rezervarea'}
  </button>;
}

export default BookMember;
