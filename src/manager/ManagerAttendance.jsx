import React, { useState } from 'react';
import { classClock } from '../studio/http.js';
import { Feedback, Field, Result, price, useManagerAction, useManagerData } from './ManagerData.jsx';
import BookMember, { CancelReservation } from './ManagerReservations.jsx';

function AttendanceEdit({ person, status, reload }) {
  const action = useManagerAction();
  const [success, setSuccess] = useState('');
  return <details>
    <summary>Corectează prezența</summary>
    <form className="access-form" onSubmit={event => {
      event.preventDefault();
      const values = new FormData(event.currentTarget);
      void action.run('/reservations/' + person.id + '/attendance',
        { status: values.get('status'), reason: values.get('reason') }, () => {
          setSuccess('Prezența a fost corectată.');
          reload();
        });
    }}>
      <Field label="Prezență"><select name="status" defaultValue={status ?? 'PRESENT'}>
        <option value="PRESENT">Prezent</option><option value="NO_SHOW">Neprezentat</option>
      </select></Field>
      <Field label="Justificare"><input name="reason" required /></Field>
      <button className="button secondary" disabled={action.busy}>Salvează corecția</button>
      <Feedback error={action.error} success={success} />
    </form>
  </details>;
}

export default function ManagerAttendance({ row, roster, loading, failure, onReload }) {
  const [revision, setRevision] = useState(0);
  const [notice, setNotice] = useState('');
  const [closing, setClosing] = useState(false);
  const path = '/classes/' + row.id;
  const attendance = useManagerData(row.cancelledAt ? null : path + '/attendance', revision);
  const pending = useManagerData(row.cancelledAt ? null : path + '/payment-requests', revision);
  const action = useManagerAction();
  const closed = attendance.data?.closedAt;
  const ended = Date.parse(row.endsAt) <= Date.now();
  const isFuture = !row.cancelledAt && Date.parse(row.startsAt) > Date.now();
  const states = new Map((attendance.data?.reservations ?? []).map(person => [person.reservationId, person.status]));
  const reload = () => setRevision(value => value + 1);
  function reloadBooking(message) {
    setNotice(message);
    reload();
    onReload();
  }
  function confirm(path, body, message, reloadRoster = false) {
    void action.run(path, body, () => {
      setNotice(message);
      setClosing(false);
      reload();
      if (reloadRoster) onReload();
    });
  }
  return <>
    <section aria-labelledby="participants-title">
      <h3 id="participants-title">Participanți confirmați ({roster.length})</h3>
      {loading ? <p role="status">Se încarcă participanții…</p> : failure ? <Feedback error={failure} />
        : roster.length ? <Result result={attendance} retry={reload}>
          <ul className="roster">{roster.map(person => {
            const status = states.get(person.id);
            return <li key={person.id}><strong>{person.memberEmail}</strong>
              <p className="small muted">{status === 'PRESENT' ? 'Prezent' : status === 'NO_SHOW' ? 'Neprezentat' : 'Prezență neconfirmată'}</p>
              {isFuture && <CancelReservation label="rezervării" id={person.id}
                onSaved={() => reloadBooking('Rezervarea a fost anulată.')} />}
              {closed && !row.cancelledAt && <AttendanceEdit person={person} status={status} reload={reload} />}
            </li>;
          })}</ul>
        </Result> : <p className="small muted">Nu sunt rezervări confirmate pentru această clasă.</p>}
    </section>
    {isFuture && <BookMember row={row} onSaved={() => { reload(); onReload(); }} />}
    {!row.cancelledAt && <>
      {pending.data?.requests.length > 0 && <section>
        <h3>Cereri în așteptarea plății</h3>
        <ul className="roster">{pending.data.requests.map(item => <li key={item.id}>
          <p>{'Ședință punctuală'} · {price(item.singleSession?.price, item.singleSession?.currency)}</p>
          <details><summary>Înregistrează încasarea</summary>
            <p className="small muted">Confirmă după încasarea integrală a ședinței.</p>
            <button type="button" className="button secondary" disabled={action.busy} onClick={() =>
              confirm('/reservations/' + item.id + '/single-session/collections', {}, 'Încasarea a fost înregistrată.', true)}>
              Confirmă încasarea integrală
            </button>
          </details>
          <CancelReservation label="cererii" id={item.id} onSaved={() => reloadBooking('Cererea a fost anulată.')} />
        </li>)}</ul>
      </section>}
      {pending.error && <Result result={pending} retry={reload} />}
      {closed ? <p className="small muted">Prezențe închise la {classClock(closed)}.</p>
        : ended && attendance.data && (closing ? <div className="actions">
          <p className="small">Rezervările fără o prezență dovedită vor fi marcate drept neprezentări.</p>
          <button type="button" className="button primary" disabled={action.busy} onClick={() =>
            confirm(path + '/attendance/close', {}, 'Prezențele au fost închise.')}>Confirmă închiderea prezențelor</button>
          <button type="button" className="button" onClick={() => setClosing(false)}>Renunță</button>
        </div> : <button type="button" className="button secondary" onClick={() => setClosing(true)}>Închide prezențele</button>)}
      {!closed && !ended && <details>
        <summary>Înregistrează o prezență cu QR</summary>
        <form className="access-form" onSubmit={event => {
          event.preventDefault();
          const form = event.currentTarget;
          const token = new FormData(form).get('token').trim();
          if (token) {
            confirm(path + '/check-ins', { token }, 'Prezența a fost înregistrată.');
            form.reset();
          }
        }}>
          <Field label="Codul citit la scanare"><input name="token" autoComplete="off" required /></Field>
          <button className="button secondary" disabled={action.busy}>Înregistrează prezența</button>
        </form>
      </details>}
    </>}
    <Feedback error={action.error} success={notice} />
  </>;
}
