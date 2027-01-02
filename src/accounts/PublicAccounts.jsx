import React, { useEffect, useRef, useState } from 'react';
import { api } from '../studio/http.js';
import { AccountError, AccountNames, AuthField, AuthPanel, PasswordFields, formValues,
  roleNames, useAccountAction } from './AccountForms.jsx';

const back = <nav className="login-links" aria-label="Acces la cont">
  <a className="quiet-button" href="/login">Înapoi la autentificare</a>
</nav>;

function ActionLink({ href, children }) {
  return <div className="account-actions"><a className="secondary-button" href={href}>{children}</a></div>;
}

function PublicForm({ path, next, label, progress = 'Se trimite…', extra, children }) {
  const action = useAccountAction();
  return <>
    <form className="login-form" aria-busy={action.busy} onSubmit={event => {
      const values = formValues(event);
      void action.run(path, { ...values, ...extra }, next);
    }}>
      {children}
      <button className="primary-button" disabled={action.busy}>{action.busy ? progress : label}</button>
    </form>
    <AccountError error={action.failure} />
  </>;
}

function EmailField({ demo }) {
  return <>
    <AuthField name="email" label="E-mail" type="email" autoComplete="email" maxLength={254}
      placeholder="nume@exemplu.ro" aria-describedby={demo ? 'demo-note' : undefined} />
    {demo && <p className="demo-note" id="demo-note">Mod demonstrativ. Poți folosi doar o adresă de test autorizată.</p>}
  </>;
}

function Register() {
  const [demo, setDemo] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    api('/account-options', { signal: controller.signal }).then(result => setDemo(result.demoMode)).catch(() => {});
    return () => controller.abort();
  }, []);
  return <AuthPanel title="Înregistrare" intro="Înscrie-te ca membru AMA Pilates.">
    <PublicForm path="/register" label="Creează contul" next={() => window.location.assign('/verify-email')}>
      <div className="names"><AccountNames auth /></div>
      <EmailField demo={demo} />
      <PasswordFields register />
    </PublicForm>
    <nav className="login-links" aria-label="Acces la cont"><span>Ai deja cont?</span>
      <a className="quiet-button" href="/login">Autentifică-te</a>
    </nav>
  </AuthPanel>;
}

function LinkUnavailable({ target, title = 'Link indisponibil', text = 'Linkul a expirat sau a fost deja folosit.' }) {
  return <AuthPanel title={title}>
    <p className="feedback feedback--error" role="alert">{text}</p>
    {target && <ActionLink href={target}>Cere un link nou</ActionLink>}
    {back}
  </AuthPanel>;
}

function readToken() {
  return new URLSearchParams(window.location.hash.slice(1)).get('token');
}

function finishToken(token, path, done) {
  // A response for an older link must leave the new fragment in place.
  if (readToken() !== token) return;
  window.history.replaceState(null, '', path);
  done();
}

function VerifyEmail({ token, resend }) {
  const [stage, setStage] = useState(token ? 'confirm' : resend ? 'resend' : 'waiting');
  const action = useAccountAction();
  if (stage === 'verified') return <AuthPanel title="Adresă confirmată">
    <p className="feedback feedback--success" role="status">Acum te poți autentifica.</p>
    <ActionLink href="/login">Autentifică-te</ActionLink>
  </AuthPanel>;
  if (stage === 'confirm') {
    if (action.failure?.code === 'LINK_UNAVAILABLE') return <LinkUnavailable target="/verify-email?stare=retrimitere" />;
    return <AuthPanel title="Confirmă adresa" intro="Confirmă adresa pentru a te putea autentifica.">
      <div className="account-actions"><button className="primary-button" type="button" disabled={action.busy}
        onClick={() => action.run('/verify-email', { token }, () => {
          finishToken(token, '/verify-email', () => setStage('verified'));
        })}>{action.busy ? 'Se confirmă…' : 'Confirmă adresa'}</button></div>
      <AccountError error={action.failure} />{back}
    </AuthPanel>;
  }
  if (stage === 'resend') return <AuthPanel title="Retrimite linkul">
    <PublicForm path="/resend-verification" label="Retrimite linkul" next={() => setStage('waiting')}><EmailField /></PublicForm>
    {back}
  </AuthPanel>;
  return <AuthPanel title="Verifică e-mailul" intro="Dacă adresa poate fi înregistrată, vei primi un link de confirmare. Verifică și dosarul Spam.">
    <ActionLink href="/verify-email?stare=retrimitere">Retrimite linkul</ActionLink>{back}
  </AuthPanel>;
}

function ForgotPassword() {
  const [submitted, setSubmitted] = useState(false);
  if (submitted) return <AuthPanel title="Verifică e-mailul" intro="Dacă adresa este eligibilă, vei primi un link pentru resetarea parolei. Verifică și dosarul Spam.">
    <ActionLink href="/login">Înapoi la autentificare</ActionLink>
  </AuthPanel>;
  return <AuthPanel title="Recuperează parola" intro="Introdu adresa de e-mail a contului.">
    <PublicForm path="/forgot-password" label="Trimite linkul" next={() => setSubmitted(true)}><EmailField /></PublicForm>
    {back}
  </AuthPanel>;
}

function ResetPassword({ token }) {
  const [complete, setComplete] = useState(false);
  const action = useAccountAction();
  if (complete) return <AuthPanel title="Parolă resetată">
    <p className="feedback feedback--success" role="status">Toate sesiunile au fost închise. Autentifică-te cu parola nouă.</p>
    <ActionLink href="/login">Autentifică-te</ActionLink>
  </AuthPanel>;
  if (!token || action.failure?.code === 'LINK_UNAVAILABLE') return <LinkUnavailable target="/forgot-password" />;
  return <AuthPanel title="Alege o parolă nouă">
    <form className="login-form" aria-busy={action.busy} onSubmit={event => {
      const body = formValues(event);
      void action.run('/reset-password', { ...body, token }, () => {
        finishToken(token, '/reset-password', () => setComplete(true));
      });
    }}>
      <PasswordFields />
      <button className="primary-button" disabled={action.busy}>{action.busy ? 'Se resetează…' : 'Resetează parola'}</button>
    </form>
    <AccountError error={action.failure} />{back}
  </AuthPanel>;
}

function Invitation({ token, session, renderLogin, switchAccount, busy }) {
  const creationForm = useRef(null);
  const draftNames = useRef(null);
  const [invitation, setInvitation] = useState(null);
  const [failure, setFailure] = useState(null);
  const [acceptedRole, setAcceptedRole] = useState(null);
  const [showLogin, setShowLogin] = useState(false);
  const [retry, setRetry] = useState(0);
  const action = useAccountAction();
  useEffect(() => {
    if (session === undefined || !token || acceptedRole) return;
    const controller = new AbortController();
    api('/staff/invitations/inspect', { method: 'POST', body: { token }, signal: controller.signal })
      .then(result => { setInvitation(result); setFailure(null); })
      .catch(error => { if (!controller.signal.aborted) { setInvitation(null); setFailure(error); } });
    return () => controller.abort();
  }, [token, session, retry, acceptedRole]);

  if (acceptedRole) return <AuthPanel title="Invitație acceptată">
    <p className="feedback feedback--success" role="status">Rolul {acceptedRole} este disponibil pentru contul tău.</p>
    <ActionLink href="/login">{session ? 'Continuă în aplicație' : 'Continuă la autentificare'}</ActionLink>
  </AuthPanel>;
  if (!token || [failure, action.failure].some(error => error?.code === 'LINK_UNAVAILABLE')) {
    return <LinkUnavailable title="Invitație indisponibilă" text="Invitația a expirat, a fost retrasă sau a fost deja acceptată. Cere managerului o invitație nouă dacă ai nevoie." />;
  }
  if (failure) return <AuthPanel title="Acceptă invitația">
    <AccountError error={failure} /><div className="account-actions"><button className="secondary-button" type="button"
      onClick={() => { setFailure(null); setRetry(value => value + 1); }}>Reîncearcă</button></div>{back}
  </AuthPanel>;
  if (!invitation) return <AuthPanel title="Acceptă invitația"><p className="screen-intro" role="status">Se verifică invitația…</p></AuthPanel>;

  const role = roleNames[invitation.role];
  const { mode } = invitation;
  const needsLogin = mode === 'LOGIN' || (mode === 'NEW' && showLogin && !session);
  if (needsLogin && showLogin) return renderLogin(mode === 'NEW' ? () => setShowLogin(false) : undefined);
  if (needsLogin) return <AuthPanel title="Acceptă invitația" intro="Autentifică-te cu adresa la care ai primit invitația.">
    <div className="account-actions"><button className="primary-button" type="button" onClick={() => setShowLogin(true)}>
      Autentifică-te pentru a continua
    </button></div>
  </AuthPanel>;
  if (mode === 'WRONG_ACCOUNT') return <AuthPanel title="Cont diferit">
    <p className="feedback feedback--error" role="alert">Pentru a accepta invitația, autentifică-te cu adresa la care ai primit-o.</p>
    <div className="account-actions"><button className="secondary-button" type="button" disabled={busy}
      onClick={() => { setShowLogin(true); switchAccount(); }}>Schimbă contul</button></div>
  </AuthPanel>;

  const fresh = mode === 'NEW';
  return <AuthPanel title={fresh ? 'Invitație pentru personal' : 'Acceptă invitația'} intro={fresh
    ? 'Ai fost invitat să te alături studioului cu rolul ' + role + '.' : 'Ești autentificat cu contul invitat.'}>
    <form className="login-form" ref={creationForm} aria-busy={action.busy} onSubmit={event => {
      const details = formValues(event);
      void action.run('/staff/invitations/accept', { ...details, token }, () => {
        finishToken(token, '/accept-invitation', () => setAcceptedRole(role));
      });
    }}>
      {fresh && <><div className="names"><AccountNames profile={draftNames.current} /></div><PasswordFields /></>}
      <button className="primary-button" disabled={action.busy}>{action.busy ? 'Se acceptă…' : fresh
        ? 'Creează contul și acceptă' : 'Acceptă rolul ' + role}</button>
    </form>
    <AccountError error={action.failure} />
    <nav className="login-links" aria-label="Acces la cont">
      {fresh ? <button className="quiet-button" type="button" disabled={action.busy} onClick={() => {
        const fields = new FormData(creationForm.current);
        draftNames.current = { firstName: fields.get('firstName'), lastName: fields.get('lastName') };
        setShowLogin(true);
      }}>Ai deja cont? Autentifică-te</button>
        : <button className="quiet-button" type="button" disabled={busy} onClick={() => { setShowLogin(true); switchAccount(); }}>Schimbă contul</button>}
    </nav>
  </AuthPanel>;
}

export default function PublicAccounts({ path, ...props }) {
  const [token, setToken] = useState(readToken);
  useEffect(() => {
    const update = () => setToken(readToken());
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);

  if (path === '/register') return <Register />;
  if (path === '/verify-email') return <VerifyEmail key={token} token={token}
    resend={new URLSearchParams(window.location.search).get('stare') === 'retrimitere'} />;
  if (path === '/forgot-password') return <ForgotPassword />;
  if (path === '/reset-password') return <ResetPassword key={token} token={token} />;
  return <Invitation key={token} token={token} {...props} />;
}
