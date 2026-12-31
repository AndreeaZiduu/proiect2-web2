import React, { useState } from 'react';
import { Feedback, Field, useManagerAction as useAction } from '../manager/ManagerData.jsx';

export function MemberLookup({ onMember }) {
  const [email, setEmail] = useState('');
  const [missing, setMissing] = useState(false);
  const lookup = useAction();

  return <form className="reception-stack" onSubmit={event => {
    event.preventDefault();
    setMissing(false);
    onMember(null);
    void lookup.run('/reception/members/lookup', { email: email.trim() }, ({ member }) => {
      onMember(member);
      setMissing(!member);
    });
  }}>
    <Field label="E-mailul exact al membrului">
      <input type="email" autoComplete="off" maxLength={254} required disabled={lookup.busy}
        value={email} onChange={event => {
          setEmail(event.target.value);
          setMissing(false);
          onMember(null);
        }} />
    </Field>
    <button className="button primary" type="submit" disabled={lookup.busy}>
      {lookup.busy ? 'Se caută…' : 'Caută membrul'}
    </button>
    <Feedback error={lookup.error || (missing ? 'Nu am găsit un membru activ la această adresă.' : '')} />
  </form>;
}

export function ReceiptLink({ entryId }) {
  if (!entryId) return null;
  return <a className="button secondary" href={'/api/financial-entries/' + encodeURIComponent(entryId) + '/document.pdf'}
    download>Descarcă chitanța PDF</a>;
}

export function plansFrom(catalog) {
  return (catalog.data?.services ?? []).flatMap(service => service.plans.map(plan => ({
    ...plan, serviceId: service.id, serviceName: service.name,
  })));
}
