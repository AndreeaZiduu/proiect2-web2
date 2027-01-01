import React, { useEffect, useRef, useState } from 'react';
import { api, errorMessage } from '../studio/http.js';

export function useManagerData(path, revision = 0) {
  const [result, setResult] = useState(null);
  useEffect(() => {
    if (!path) return undefined;
    const controller = new AbortController();
    api(path, { signal: controller.signal }).then(
      data => { if (!controller.signal.aborted) setResult({ path, revision, data }); },
      error => { if (!controller.signal.aborted) setResult({ path, revision, error }); },
    );
    return () => controller.abort();
  }, [path, revision]);
  return result?.path === path && result?.revision === revision ? result : { pending: Boolean(path) };
}

export function useManagerAction() {
  const request = useRef(null);
  const retry = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => () => request.current?.abort(), []);
  async function run(path, body, accept, method = 'POST', onError, { key: operationKey, validate } = {}) {
    if (request.current) return;
    const signature = JSON.stringify([path, method, body]);
    const key = operationKey ?? (retry.current?.signature === signature ? retry.current.key : crypto.randomUUID());
    retry.current = { signature, key };
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError('');
    try {
      const result = await api(path, { method, body, idempotencyKey: key, signal: controller.signal });
      if (validate && !validate(result, key)) throw new Error('AMBIGUOUS_ACTIVATION');
      retry.current = null;
      if (!controller.signal.aborted) accept(result);
    } catch (failure) {
      if (failure.status && failure.status < 500) retry.current = null;
      if (!controller.signal.aborted && !onError?.(failure)) setError(errorMessage(failure));
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return { busy, error, run };
}

function validActivation(result, body, key) {
  const { subscription, payment } = result ?? {};
  return Boolean(subscription?.id && payment?.id && subscription.planId === body.planId &&
    payment.subscriptionId === subscription.id && payment.operationKey === key && payment.kind === 'COLLECTION' &&
    payment.amount === body.payment.amount && payment.currency === body.payment.currency);
}

export function usePaidActivation(member, operations) {
  const action = useManagerAction();
  const id = member.id;
  function run(input, complete) {
    if (action.busy) return;
    const saved = operations.current.get(id);
    const operation = saved ?? { body: input, key: crypto.randomUUID() };
    operations.current.set(id, operation);
    void action.run('/members/' + id + '/subscriptions', operation.body, result => {
      operations.current.delete(id);
      complete(result);
    }, 'POST', failure => {
      // A refused retry cannot settle the outcome of an earlier ambiguous attempt.
      if (!saved && failure.status >= 400 && failure.status < 500 && failure.status !== 408) {
        operations.current.delete(id);
        return false;
      }
      return true;
    }, { key: operation.key, validate: (result, key) => validActivation(result, operation.body, key) });
  }
  return { ...action, run, pending: operations.current.get(id) };
}

export function ActivationRecovery({ activation, onComplete }) {
  return <>
    <p className="inline-message" role="status">{activation.busy ? 'Se verifică înregistrarea…'
      : 'Rezultatul încasării nu este confirmat. Reverifică aceeași înregistrare înainte de o nouă încasare.'}</p>
    <p className="small muted">După reîncărcarea paginii sau ieșirea din sesiune, verifică istoricul și chitanța.</p>
    <button className="button primary" type="button" disabled={activation.busy}
      onClick={() => activation.run(null, onComplete)}>Reverifică înregistrarea</button>
  </>;
}

export function Result({ result, retry, children }) {
  if (result.pending) return <p className="empty" role="status">Se încarcă…</p>;
  if (result.error) return <div className="inline-message error" role="alert">
    <p>{errorMessage(result.error)}</p>
    <button className="button secondary" type="button" onClick={retry}>Încearcă din nou</button>
  </div>;
  return children;
}

export function Field({ label, children }) {
  return <label className="field-label"><span>{label}</span>{children}</label>;
}

export function Feedback({ error, success }) {
  return error ? <p className="inline-message error" role="alert">{error}</p>
    : success ? <p className="inline-message success" role="status">{success}</p> : null;
}

export const price = (amount, currency) => amount == null ? '—' :
  new Intl.NumberFormat('ro-RO', { style: 'currency', currency: currency ?? 'RON' }).format(amount);

export function decimal(value) {
  const match = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(value);
  return match ? match[1].replace(/^0+(?=\d)/, '') + '.' + (match[2] ?? '').padEnd(2, '0') : value;
}
