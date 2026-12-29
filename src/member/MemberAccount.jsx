import React, { useEffect, useRef, useState } from 'react';
import { Brand } from '../studio/Editorial.jsx';
import { api, errorMessage, formatDateTime, formatDay } from '../studio/http.js';
import { LoadState } from './MemberAgenda.jsx';
import { useMemberQuery } from './useMemberQuery.js';

export function DigitalCard() {
  const request = useRef(null);
  const [card, setCard] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [seconds, setSeconds] = useState(0);

  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (!card?.qrDataUrl) return undefined;
    function update() {
      const remaining = Math.max(0, Math.ceil((Date.parse(card.expiresAt) - Date.now()) / 1000));
      setSeconds(remaining);
      if (remaining === 0) setCard(current => current === card ? { expiresAt: card.expiresAt } : current);
    }
    const interval = window.setInterval(update, 250);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', update);
    };
  }, [card]);

  async function generate() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError('');
    try {
      const { expiresAt, qrDataUrl } = await api('/me/qr-card', { signal: controller.signal });
      if (!controller.signal.aborted) {
        setSeconds(Math.max(0, Math.ceil((Date.parse(expiresAt) - Date.now()) / 1000)));
        setCard({ expiresAt, qrDataUrl });
      }
    } catch (failure) {
      if (!controller.signal.aborted) setError(errorMessage(failure, 'Codul nu a putut fi generat.'));
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <section className="digital-card member-section" id="card" aria-labelledby="qr-title">
    <div className="digital-copy">
      <p className="studio-label">AMA Pilates Studio</p>
      <h2 id="qr-title" tabIndex={-1}>Cardul meu digital</h2>
      <p>Arată codul la recepție când ajungi la clasă. Codul este valabil 60 de secunde și îl poți genera din nou.</p>
      <button className="button primary" type="button" disabled={busy} onClick={generate}>
        {busy ? 'Se generează…' : card ? 'Generează un cod nou' : 'Generează codul QR'}
      </button>
      {error && <p className="inline-message error" role="alert">{error}</p>}
    </div>
    <div className="qr-display">
      {card && seconds > 0 ? <>
        <img src={card.qrDataUrl} alt="Cod QR pentru recepție" />
        <p className="small muted" role="timer">Valabil încă {seconds} secunde</p>
      </> : <>
        <div className="brand" aria-hidden="true"><Brand /></div>
        {card && <p className="small muted" role="status">Codul a expirat.</p>}
      </>}
    </div>
  </section>;
}

export function MemberUpdates({ services, subscriptions, reservations, planLabel, revision, retry }) {
  const changes = useMemberQuery('/me/reservation-notices', revision);
  const expiry = useMemberQuery('/me/expiry-reminders', revision);
  const [page, setPage] = useState(1);
  const documents = useMemberQuery('/me/financial-documents?page=' + page, revision);
  return <section className="member-section" aria-label="Notificări și documente">
    <details className="history" id="notificari"><summary>Notificările mele</summary>
      <LoadState result={changes} retry={retry} fallback="Nu am putut încărca modificările rezervărilor.">
        {(changes.data?.notices ?? []).map(item => {
          const reservation = reservations.find(row => row.id === item.reservationId);
          return <article className="history-row" key={item.revisionId + item.reservationId}>
            <div><strong>{services.get(reservation?.serviceId)?.name ?? 'Clasă'} reprogramată</strong>
              <p className="small muted">Noua dată: {formatDateTime(item.startsAt)} · {item.durationMinutes} min</p></div>
          </article>;
        })}
      </LoadState>
      <LoadState result={expiry} retry={retry} fallback="Nu am putut încărca reminderele de expirare.">
        {(expiry.data?.reminders ?? []).map(item => <article className="history-row" key={item.id}>
          <div><strong>{planLabel(subscriptions.find(row => row.id === item.subscriptionId)?.planId)} · expirare</strong>
            <p className="small muted">Expiră la {formatDay(item.effectiveExpiry, { day: 'numeric', month: 'long', year: 'numeric' })}</p></div>
        </article>)}
      </LoadState>
      {changes.data?.notices.length === 0 && expiry.data?.reminders.length === 0 &&
        <p className="empty">Nu ai notificări noi despre program sau expirări.</p>}
    </details>
    <details className="history" id="documente"><summary>Documentele mele</summary>
      <LoadState result={documents} retry={retry} fallback="Nu am putut încărca documentele financiare.">
        {documents.data?.documents.length === 0 && <p className="empty">Nu ai documente pentru încasări în această pagină.</p>}
        {documents.data?.documents.map(row => <article className="history-row" key={row.id}>
          <div><strong>{row.operation}</strong><p className="small muted">
            {formatDateTime(row.occurredAt)} · {row.amount} {row.currency}</p></div>
          <a className="button secondary" href={'/api/financial-entries/' + row.id + '/document.pdf'} download
            aria-label={'Descarcă PDF · ' + row.operation + ' · ' + formatDateTime(row.occurredAt)}>Descarcă PDF</a>
        </article>)}
      </LoadState>
      {(page > 1 || documents.data?.hasMore) && <div className="actions">
        <button className="button secondary" type="button" disabled={page === 1} onClick={() => setPage(current => current - 1)}>Pagina anterioară</button>
        <span className="small muted" aria-live="polite">Pagina {page}</span>
        <button className="button secondary" type="button" disabled={!documents.data?.hasMore} onClick={() => setPage(current => current + 1)}>Pagina următoare</button>
      </div>}
    </details>
  </section>;
}
