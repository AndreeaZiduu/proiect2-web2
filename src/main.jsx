import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import InstructorWorkspace from './instructor/InstructorWorkspace.jsx';
import ReceptionistWorkspace from './receptionist/ReceptionistWorkspace.jsx';
import ManagerWorkspace from './manager/ManagerWorkspace.jsx';
import MemberBooking from './member/MemberBooking.jsx';
import MemberNavigation from './member/MemberNavigation.jsx';
import { Brand, StudioHeader } from './studio/Editorial.jsx';
import './login.css';
import PublicAccounts from './accounts/PublicAccounts.jsx';
import Profile, { ProfileHeading } from './accounts/Profile.jsx';
import { AuthPanel } from './accounts/AccountForms.jsx';
import './studio/studio.css';
import './accounts/accounts.css';

const themeKey = 'ama-pilates-theme';
const systemTheme = window.matchMedia('(prefers-color-scheme: dark)');

function preferredTheme() {
  try {
    const saved = localStorage.getItem(themeKey);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch { /* Use the system preference when storage is disabled. */ }
  return systemTheme.matches ? 'dark' : 'light';
}

function ThemeToggle({ iconOnly = false }) {
  const [theme, setTheme] = useState(preferredTheme);
  const dark = theme === 'dark';
  const label = dark ? 'Dark' : 'Light';
  useEffect(() => {
    const sync = () => setTheme(preferredTheme());
    systemTheme.addEventListener('change', sync);
    window.addEventListener('storage', sync);
    return () => {
      systemTheme.removeEventListener('change', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  function toggle() {
    const next = dark ? 'light' : 'dark';
    setTheme(next);
    try { localStorage.setItem(themeKey, next); } catch { /* Keep this tab usable. */ }
  }
  useLayoutEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  return (
    <button className="theme-toggle" type="button" onClick={toggle}
      aria-label={`Schimbă tema. Tema actuală: ${label}.`} aria-pressed={dark}>
      <span className="theme-icons" aria-hidden="true">
        <svg className="theme-icon theme-icon--sun" viewBox="0 0 24 24"><circle cx="12" cy="12" r="3.5"></circle><path d="M12 2.5v2M12 19.5v2M4.6 4.6 6 6M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4"></path></svg>
        <svg className="theme-icon theme-icon--moon" viewBox="0 0 24 24"><path d="M20.2 15.4A8.5 8.5 0 0 1 8.6 3.8 8.5 8.5 0 1 0 20.2 15.4Z"></path></svg>
      </span>
      <span className={iconOnly ? 'sr-only' : undefined}>{label}</span>
    </button>
  );
}

const roles = {
  MEMBER: { label: 'Membru', icon: <svg viewBox="0 0 24 24"><circle cx="12" cy="7.5" r="3.5"></circle><path d="M4.5 20v-1.6a7.5 7.5 0 0 1 15 0V20z"></path></svg> },
  INSTRUCTOR: { label: 'Instructor', icon: <svg viewBox="0 0 24 24"><path d="M12 20c-4.8-2.1-7.5-5.3-7.5-9.2 0-2.1 1.4-3.5 3.2-3.5 2 0 3.2 1.7 4.3 4.4 1.1-2.7 2.3-4.4 4.3-4.4 1.8 0 3.2 1.4 3.2 3.5 0 3.9-2.7 7.1-7.5 9.2z"></path><path d="M12 11.7c-1.5-3-3.2-4.6-5.6-5.2M12 11.7c1.5-3 3.2-4.6 5.6-5.2"></path></svg> },
  RECEPTIONIST: { label: 'Recepție', icon: <svg viewBox="0 0 24 24"><rect x="4" y="6" width="16" height="14" rx="2"></rect><path d="M8 3.5v5M16 3.5v5M4 10h16M8 14h2M14 14h2M8 17h2"></path></svg> },
  MANAGER: { label: 'Manager', icon: <svg viewBox="0 0 24 24"><path d="M4 20h16M6.5 17v-6M12 17V6M17.5 17V9"></path><path d="M4.5 8.5 9 5l4 2.5L19.5 3"></path></svg> },
};

function RoleIcon({ role }) {
  return <span className="role-icon" aria-hidden="true">{roles[role].icon}</span>;
}

function Login({ submit, busy, error, invitation = false, onBack }) {
  const [visible, setVisible] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const invalid = Boolean(error && (!invitation || attempted));
  function login(event) {
    event.preventDefault();
    const { email, password } = Object.fromEntries(new FormData(event.currentTarget));
    setVisible(false);
    setAttempted(true);
    submit('login', { email: email.trim(), password });
  }
  const title = 'Bine ai revenit!';
  const intro = 'Conectează-te la contul tău AMA Pilates.';
  const form = <>
    <form className="login-form" onSubmit={login} aria-busy={busy}>
      <div className="field">
        <label htmlFor="email">E-mail</label>
        <input id="email" name="email" type="email" autoComplete="username" required maxLength={254}
          placeholder="nume@exemplu.ro" disabled={busy} aria-invalid={invalid} aria-describedby={invalid ? 'error' : undefined} />
      </div>
      <div className="field">
        <label htmlFor="password">Parolă</label>
        <div className="password-wrap">
          <input id="password" name="password" type={visible ? 'text' : 'password'} required maxLength={1024}
            autoComplete="current-password" placeholder="Introdu parola" disabled={busy}
            aria-invalid={invalid} aria-describedby={invalid ? 'error' : undefined} />
          <button type="button" className="text-button" disabled={busy} aria-controls="password"
            aria-label={visible ? 'Ascunde parola' : 'Afișează parola'} onClick={() => setVisible(!visible)}>
            {visible ? 'Ascunde' : 'Arată'}
          </button>
        </div>
      </div>
      <button className="primary-button" disabled={busy}>{busy ? 'Se conectează…' : 'Autentificare'}</button>
    </form>
    {invalid && <p className="feedback feedback--error" role="alert" id="error">{error}</p>}
  </>;
  if (invitation) return <AuthPanel title={title} intro={intro}>
    {form}
    {onBack && <nav className="login-links" aria-label="Acces la cont">
      <button className="quiet-button" type="button" onClick={onBack} disabled={busy}>Înapoi la crearea contului</button>
    </nav>}
  </AuthPanel>;
  return (
    <section className="panel" aria-labelledby="title">
      <h1 tabIndex={-1} className="screen-title" id="title">{title}</h1>
      <p className="screen-intro">{intro}</p>
      {form}
      <nav className="login-links" aria-label="Ajutor pentru cont">
        <a className="quiet-button" href="/forgot-password">Ai uitat parola?</a>
      </nav>
      <div className="divider">sau</div>
      <a className="secondary-button" href="/register">Creează un cont nou</a>
    </section>
  );
}

function RolePanel({ session, submit, error, busy, choosing, setChoosing }) {
  const { activeRole, roles: assigned } = session;
  const active = activeRole && !choosing;
  const isStudio = active && ['MANAGER', 'MEMBER'].includes(activeRole);
  const logout = <button className={active ? 'secondary-button' : 'quiet-button'}
    disabled={busy} onClick={() => submit('logout')}>Deconectare</button>;
  return (
    <section aria-labelledby="title" aria-busy={busy} className={isStudio ? 'studio-shell' : active ? 'panel active-panel' : 'panel'}>
      {active ? <>
        <header className={isStudio ? 'studio-account-bar' : 'active-role-heading'}>
          {isStudio && <RoleIcon role={activeRole} />}
          <div><h1 tabIndex={-1} className="screen-title" id="title">{roles[activeRole].label}</h1>
            {!isStudio && <p className="screen-intro">Te-ai autentificat cu rolul de {roles[activeRole].label.toLowerCase()}.</p>}</div>
          <div className="studio-account-actions">
            {assigned.length > 1 && <button className={isStudio ? 'studio-button studio-button--quiet' : 'primary-button'} disabled={busy}
              onClick={() => setChoosing(true)}>Schimbă rolul</button>}
            {isStudio ? <button className="studio-button studio-button--quiet" disabled={busy} onClick={() => submit('logout')}>Deconectare</button> : logout}
          </div>
        </header>
      </> : <>
        <h1 tabIndex={-1} className="screen-title" id="title">{assigned.length ? 'Alege rolul de acces' : 'Acces la cont'}</h1>
        {assigned.length ? <>
          <p className="screen-intro">Selectează modul în care vrei să folosești platforma.</p>
          <div className="role-grid" role="group" aria-label="Roluri atribuite acestui cont">
            {assigned.map(role => (
              <button className="role-card" key={role} aria-pressed={activeRole === role} disabled={busy}
                onClick={() => activeRole === role ? setChoosing(false) : submit('me/active-role', { role })}>
                <RoleIcon role={role} />
                <span className="role-name">{roles[role].label}</span>
                <span className="role-arrow" aria-hidden="true">→</span>
              </button>
            ))}
          </div>
        </> : <p className="feedback feedback--error" role="alert">Nu există roluri disponibile pentru acest cont.</p>}
        <div className="role-footer">
          {assigned.length > 0 && <p className="screen-footnote">Apar numai rolurile deja atribuite contului tău.</p>}
          <a className="quiet-button" href="#profil" onClick={() => setChoosing(false)}>Profil</a>{logout}
        </div>
      </>}
      {busy && <p className="screen-role-status" role="status">Se verifică sesiunea…</p>}
      {error && <p className="feedback feedback--error" role="alert">{error}</p>}
    </section>
  );
}

const connectionError = 'Nu am putut verifica sesiunea. Încearcă din nou.';
const publicPaths = ['/register', '/verify-email', '/forgot-password', '/reset-password', '/accept-invitation'];

function App() {
  const [session, setSession] = useState(undefined);
  const [choosing, setChoosing] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [profilePage, setProfilePage] = useState(() => window.location.hash === '#profil');
  const [passwordChanged, setPasswordChanged] = useState(() => new URLSearchParams(window.location.search).get('parola') === 'schimbata');
  const publicPath = publicPaths.includes(window.location.pathname) ? window.location.pathname : null;
  // A late GET must never overwrite a newer role selection or logout.
  const request = useRef(0);
  const writing = useRef(false);
  const channel = useRef(null);

  async function refresh(afterWrite = false) {
    if (writing.current && !afterWrite) return;
    const current = ++request.current;
    try {
      const result = await fetch('/api/me/roles');
      if (!result.ok && result.status !== 401) throw new Error();
      const next = result.ok ? await result.json() : null;
      if (current !== request.current) return;
      setSession(next);
      if (!next?.activeRole) setChoosing(false);
      setError('');
    } catch {
      if (current !== request.current) return;
      setSession(undefined);
      setError(connectionError);
    }
  }

  useEffect(() => {
    const sync = () => { if (!document.hidden) refresh(); };
    if ('BroadcastChannel' in window) {
      channel.current = new BroadcastChannel('ama-session');
      channel.current.onmessage = sync;
    }
    refresh();
    const updateProfilePage = () => setProfilePage(window.location.hash === '#profil');
    const syncRoles = () => { channel.current?.postMessage('refresh'); void refresh(); };
    window.addEventListener('focus', sync);
    window.addEventListener('hashchange', updateProfilePage);
    window.addEventListener('p35-roles-updated', syncRoles);
    document.addEventListener('visibilitychange', sync);
    return () => {
      channel.current?.close();
      window.removeEventListener('focus', sync);
      window.removeEventListener('hashchange', updateProfilePage);
      window.removeEventListener('p35-roles-updated', syncRoles);
      document.removeEventListener('visibilitychange', sync);
    };
  }, []);

  async function submit(action, body) {
    if (writing.current) return;
    writing.current = true;
    request.current++;
    setBusy(true);
    setError('');
    try {
      const csrf = await fetch('/api/csrf');
      if (!csrf.ok) throw new Error();
      const { token } = await csrf.json();
      const result = await fetch('/api/' + action, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': token },
        body: JSON.stringify(body),
      });
      if (!result.ok && action === 'login') {
        setError((await result.json()).error || connectionError);
        return;
      }
      setChoosing(false);
      channel.current?.postMessage('refresh');
      await refresh(true);
      if (!result.ok && result.status !== 401) setError((await result.json()).error || connectionError);
    } catch {
      setError(connectionError);
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }

  const selecting = session && (choosing || !session.activeRole);
  const memberWorkspace = session?.activeRole === 'MEMBER' && !selecting;
  const screen = publicPath ?? (session === undefined ? 'Încărcare' : !session ? 'Conectare'
    : selecting ? 'Roluri' : roles[session.activeRole].label);
  useEffect(() => {
    if (!publicPath) document.title = screen + ' · AMA Pilates';
    document.querySelector('#title')?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [screen]);
  useEffect(() => {
    if (!memberWorkspace || profilePage) return;
    const destination = window.location.hash.slice(1);
    if (['card', 'notificari', 'documente'].includes(destination)) document.getElementById(destination)?.scrollIntoView();
  }, [memberWorkspace, profilePage]);
  if (publicPath) return <>
    <a className="skip-link" href="#main" onClick={event => {
      event.preventDefault();
      document.querySelector('#title')?.focus();
    }}>Sari la conținut</a>
    <main id="main" className={'screen account-flow' + (publicPath === '/register' ? ' screen--register' : '')}>
      <ThemeToggle />
      <div className="screen-inner">
        <header className="brand" aria-label="ama Pilates"><Brand /></header>
        <PublicAccounts path={publicPath} session={session} busy={busy} switchAccount={() => submit('logout')}
          renderLogin={onBack => <Login invitation {...{ submit, busy, error, onBack }} />} />
      </div>
    </main>
  </>;
  if (session && !session.activeRole && !choosing && profilePage) return <div className="editorial-studio manager-editorial">
    <StudioHeader role="Cont" theme={<ThemeToggle iconOnly />} busy={busy} home="#roluri"
      onLogout={() => submit('logout')} />
    <main id="main" className="frame"><ProfileHeading /><Profile /></main>
  </div>;
  if (session?.activeRole === 'MANAGER' && !selecting) return <ManagerWorkspace theme={<ThemeToggle iconOnly />}
    busy={busy} error={error} onLogout={() => submit('logout')}
    onChangeRole={session.roles.length > 1 ? () => setChoosing(true) : undefined} />;
  if (session?.activeRole === 'INSTRUCTOR' && !selecting) return <InstructorWorkspace theme={<ThemeToggle iconOnly />}
    busy={busy} error={error} onLogout={() => submit('logout')}
    onChangeRole={session.roles.length > 1 ? () => setChoosing(true) : undefined} />;
  if (session?.activeRole === 'RECEPTIONIST' && !selecting) return <ReceptionistWorkspace theme={<ThemeToggle iconOnly />}
    busy={busy} error={error} onLogout={() => submit('logout')}
    onChangeRole={session.roles.length > 1 ? () => setChoosing(true) : undefined} />;
  if (memberWorkspace) return <div className={'editorial-studio' + (profilePage ? ' manager-editorial' : '')}>
    <a className="skip-link" href="#main">Sari la conținut</a>
    <StudioHeader role="Membru" theme={<ThemeToggle iconOnly />} busy={busy} home="#program" navigation={<MemberNavigation />}
      accountLinks={<><a className="button" href="#card">Cardul meu digital</a>
        <a className="button" href="#notificari">Notificările mele</a><a className="button" href="#documente">Documentele mele</a></>}
      onLogout={() => submit('logout')}
      onChangeRole={session.roles.length > 1 ? () => setChoosing(true) : undefined} />
    <main id="main" className="frame">
      {busy && <p className="inline-message" role="status">Se verifică sesiunea…</p>}
      {error && <p className="inline-message error" role="alert">{error}</p>}
      {profilePage ? <><ProfileHeading /><Profile /></> : <MemberBooking />}
    </main>
  </div>;
  return <>
    <a className="skip-link" href="#main">Sari la conținut</a>
    <main id="main" className={`screen account-flow ${selecting ? 'screen--roles' : session && ['MANAGER', 'MEMBER'].includes(session.activeRole) ? 'screen--studio' : 'screen--login'}`}>
      <ThemeToggle />
      <div className="screen-inner">
        <header className="brand" aria-label="ama Pilates"><Brand /></header>
        {session === undefined ? <section className="panel">
          {error ? <>
            <p className="feedback feedback--error" role="alert">{error}</p>
            <button className="secondary-button" onClick={() => { setError(''); refresh(); }}>Reîncearcă</button>
          </> : <p className="screen-intro" role="status">Se verifică sesiunea…</p>}
        </section> : session
          ? <RolePanel {...{ session, submit, busy, error, choosing, setChoosing }} />
          : passwordChanged ? <AuthPanel title="Parolă schimbată">
            <p className="feedback feedback--success" role="status">Toate sesiunile au fost închise. Autentifică-te cu parola nouă.</p>
            <div className="account-actions"><button className="secondary-button" type="button" onClick={() => {
              window.history.replaceState(null, '', '/login');
              setPasswordChanged(false);
            }}>Autentifică-te</button></div>
          </AuthPanel> : <Login {...{ submit, busy, error }} />}
      </div>
    </main>
  </>;
}

createRoot(document.querySelector('#root')).render(<App />);
