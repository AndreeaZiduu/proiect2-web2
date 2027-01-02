import React, { useEffect, useRef, useState } from 'react';
import { api } from '../studio/http.js';

export const roleNames = { MEMBER: 'Membru', INSTRUCTOR: 'Instructor', RECEPTIONIST: 'Recepționist', MANAGER: 'Manager' };

export function accountError(error) {
  return error?.details?.error || (error?.status === 401
    ? 'Autentifică-te pentru a continua.'
    : 'Nu am putut finaliza cererea. Încearcă din nou.');
}

export function useAccountAction() {
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState(null);

  async function run(path, body, done) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setFailure(null);
    try {
      const result = await api(path, { method: 'POST', body });
      done?.(result);
    } catch (error) {
      setFailure(error);
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  return { busy, failure, run };
}

export function AccountError({ error, editorial = false }) {
  return error && <p className={editorial ? 'inline-message error' : 'feedback feedback--error'} role="alert">
    {accountError(error)}
  </p>;
}

export function AuthPanel({ title, intro, children }) {
  const heading = useRef(null);
  useEffect(() => {
    document.title = title + ' · AMA Pilates';
    heading.current.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [title]);
  return <section className="panel" aria-labelledby="title">
    <h1 className="screen-title" id="title" ref={heading} tabIndex={-1}>{title}</h1>
    {intro && <p className="screen-intro">{intro}</p>}
    {children}
  </section>;
}

export function AuthField({ label, name, reveal = false, ...props }) {
  const [visible, setVisible] = useState(false);
  const input = <input id={name} name={name} required {...props} type={visible ? 'text' : props.type} />;
  return <div className="field">
    <label htmlFor={name}>{label}</label>
    {reveal ? <div className="password-wrap">
      {input}
      <button className="text-button" type="button" aria-controls={name} disabled={props.disabled}
        aria-label={visible ? 'Ascunde parola' : 'Afișează parola'} onClick={() => setVisible(value => !value)}>
        {visible ? 'Ascunde' : 'Arată'}
      </button>
    </div> : input}
  </div>;
}

export function AccountNames({ auth = false, profile }) {
  return <>
    <AuthField name="lastName" label="Nume" autoComplete="family-name" maxLength={100}
      defaultValue={profile?.lastName ?? ''} placeholder={auth ? 'Nume' : undefined} />
    <AuthField name="firstName" label="Prenume" autoComplete="given-name" maxLength={100}
      defaultValue={profile?.firstName ?? ''} placeholder={auth ? 'Prenume' : undefined} />
  </>;
}

export function PasswordFields({ register = false }) {
  return <>
    <AuthField name="password" label={register ? 'Parolă (minimum 12 caractere)' : 'Parolă nouă'} type="password"
      autoComplete="new-password" minLength={12} maxLength={1024} reveal={register} placeholder={register ? 'Alege o parolă' : undefined} />
    <AuthField name="confirmation" label="Confirmă parola" type="password"
      autoComplete="new-password" minLength={12} maxLength={1024} placeholder={register ? 'Repetă parola' : undefined} />
  </>;
}

export function formValues(event) {
  event.preventDefault();
  return Object.fromEntries(new FormData(event.currentTarget));
}
