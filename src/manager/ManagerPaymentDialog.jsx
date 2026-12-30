import React, { useEffect, useRef, useState } from 'react';
import { StudioDialog } from '../studio/Editorial.jsx';
import { classClock, formatDay, localDate } from '../studio/http.js';
import { Feedback, Field, Result, useManagerAction, useManagerData } from './ManagerData.jsx';

export default function ManagerPaymentDialog({ row, service, room, onClose, onCollected }) {
  const [revision, setRevision] = useState(0);
  const [email, setEmail] = useState('');
  const [member, setMember] = useState(undefined);
  const [message, setMessage] = useState('');
  const emailField = useRef(null);
  const lookup = useManagerAction();
  const collection = useManagerAction();
  const pending = useManagerData('/classes/' + row.id + '/payment-requests', revision);
  const requests = pending.data?.requests;
  const matches = requests?.filter(request => request.memberId === member?.id) ?? [];
  const selected = matches.length === 1 && matches[0].requestVersion ? matches[0] : null;
  const status = member === undefined || !requests ? '' : matches.length === 0
    ? 'Nu am găsit o cerere pentru acest e-mail la clasa selectată.'
    : matches.length > 1 ? 'Există mai multe cereri pentru acest membru la această clasă. Verifică cererile înainte de încasare.'
      : !selected ? 'Cererea nu mai poate fi verificată. Redeschide dialogul și caută din nou.' : '';
  const locked = lookup.busy || collection.busy;
  const refresh = () => setRevision(value => value + 1);
  const classDate = formatDay(localDate(new Date(row.startsAt)), { day: 'numeric', month: 'long' });
  const session = selected?.singleSession;
  const amount = session && new Intl.NumberFormat('ro-RO', {
    style: 'currency', currency: session.currency, currencyDisplay: 'narrowSymbol',
  }).format(session.price);

  useEffect(() => { emailField.current.focus(); }, []);

  function identify(event) {
    event.preventDefault();
    setMember(undefined);
    setMessage('');
    void lookup.run('/members/lookup', { email: email.trim() }, result => setMember(result.member));
  }

  function collect() {
    if (!selected || locked) return;
    void collection.run('/reservations/' + selected.id + '/single-session/collections', {
      memberId: selected.memberId, requestVersion: selected.requestVersion,
    }, onCollected, 'POST', error => {
      if (!['PAYMENT_REQUEST_STALE', 'KEY_CONFLICT'].includes(error.code)) return false;
      setMember(undefined);
      setMessage('Cererea a fost modificată sau procesată. Lista se actualizează. Identifică din nou cererea înainte de încasare.');
      refresh();
      return true;
    });
  }

  return <StudioDialog onDismiss={() => { if (!collection.busy) onClose(); }}>
    <div className="manager-dialog-summary payment-heading">
      <p className="studio-label">Cerere de plată</p>
      <h2 id="dialog-title">Înregistrează încasarea</h2>
      <p className="small muted">{service} · {classDate}, {classClock(row.startsAt)} · {room}</p>
    </div>
    <div className="dialog-body payment-body">
      <Result result={pending} retry={refresh}>
        {requests && <p className="small muted">{requests.length === 1 ? '1 cerere' : requests.length + ' cereri'} pentru această clasă. Identifică membrul după e-mailul exact.</p>}
      </Result>
      <form className="payment-lookup" onSubmit={identify}>
        <Field label="E-mailul membrului"><input ref={emailField} type="email" placeholder="nume@exemplu.ro"
          autoComplete="off" maxLength={254} required disabled={locked} value={email} onChange={event => {
            setEmail(event.target.value);
            setMember(undefined);
            setMessage('');
          }} /></Field>
        <button type="submit" className="button secondary" disabled={locked || !requests?.length}>
          {lookup.busy ? 'Se caută…' : 'Caută membrul'}
        </button>
      </form>
      {selected && <div className="payment-verified">
        <span className="badge sage">Cerere identificată</span>
        <div className="payment-summary">
          <div><p className="small muted">Membru</p><strong>{member.email}</strong></div>
          <div><p className="small muted">Total de încasat</p>
            <strong className="payment-amount">{amount}</strong></div>
        </div>
        <p className="small muted">Ședință punctuală · Confirmă după ce ai încasat suma integrală.</p>
      </div>}
      {(status || message) && <p className="inline-message" role="status">{status || message}</p>}
      <Feedback error={collection.error || (member === undefined && lookup.error)} />
      <button type="button" className="button primary payment-verify" disabled={!selected || locked} onClick={collect}>
        {collection.busy ? 'Se înregistrează…' : 'Confirmă încasarea integrală'}
      </button>
    </div>
  </StudioDialog>;
}
