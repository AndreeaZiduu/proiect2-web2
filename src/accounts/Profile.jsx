import React, { useEffect, useState } from 'react';
import { api } from '../studio/http.js';
import { AccountError, AccountNames, AuthField, PasswordFields, formValues,
  roleNames, useAccountAction } from './AccountForms.jsx';
import photo from '../../docs/design/assets/ama-pilates-studio.png';

export function ProfileHeading() {
  return <section className="manager-hero" aria-labelledby="title">
    <div className="manager-intro"><p className="studio-label">AMA Pilates Studio</p>
      <h1 id="title" tabIndex={-1}>Profil</h1>
    </div><figure><img src={photo} alt="" /></figure>
  </section>;
}

export default function Profile() {
  const [profile, setProfile] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [notice, setNotice] = useState('');
  const [revision, setRevision] = useState(0);
  const identity = useAccountAction(), credentials = useAccountAction(), member = useAccountAction();
  const reload = () => setRevision(value => value + 1);

  useEffect(() => {
    document.querySelector('#title')?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    api('/me/profile', { signal: controller.signal }).then(data => {
      setProfile(data);
      setLoadError(null);
    }).catch(error => { if (!controller.signal.aborted) setLoadError(error); });
    return () => controller.abort();
  }, [revision]);

  if (loadError && !profile) return <>
    <AccountError error={loadError} editorial />
    <button className="button secondary" onClick={reload}>Reîncearcă</button>
  </>;
  if (!profile) return <p className="inline-message" role="status">Se încarcă profilul…</p>;

  return <div className="account-editorial">
    {notice && <p className="inline-message success" role="status">{notice}</p>}
    <AccountError error={loadError} editorial />
    <div className="profiles-grid manager-page">
      <section className="pane" aria-labelledby="identity-title">
        <h2 id="identity-title">Datele contului</h2>
        <form className="editorial-form" aria-busy={identity.busy} onSubmit={event => {
          const values = formValues(event);
          setNotice('');
          void identity.run('/me/profile', values, () => { reload(); setNotice('Datele au fost salvate.'); });
        }}>
          <AccountNames profile={profile} />
          <div className="field field-wide"><label htmlFor="account-email">E-mail</label>
            <input id="account-email" type="email" value={profile.email} readOnly />
          </div>
          <div className="actions"><button className="button primary" disabled={identity.busy}>
            {identity.busy ? 'Se salvează…' : 'Salvează datele'}
          </button></div>
        </form>
        <AccountError error={identity.failure} editorial />
      </section>
      <section className="pane" aria-labelledby="password-title">
        <h2 id="password-title">Schimbă parola</h2>
        <p className="small muted">După salvare, toate sesiunile se închid.</p>
        <form className="editorial-form" aria-busy={credentials.busy} onSubmit={event => {
          const values = formValues(event);
          void credentials.run('/me/profile/password', values, () => window.location.assign('/login?parola=schimbata'));
        }}>
          <AuthField name="currentPassword" label="Parolă curentă" type="password" autoComplete="current-password" maxLength={1024} />
          <PasswordFields />
          <div className="actions"><button className="button primary" disabled={credentials.busy}>
            {credentials.busy ? 'Se schimbă…' : 'Schimbă parola'}
          </button></div>
        </form>
        <AccountError error={credentials.failure} editorial />
      </section>
      <section className="pane" aria-labelledby="account-roles-title">
        <h2 id="account-roles-title">Rolurile contului</h2>
        <p className="people-meta">{profile.roles.map(role => <span className={'badge' + (profile.activeRole === role ? ' warm' : '')} key={role}>
          {roleNames[role]}{profile.activeRole === role ? ' · activ' : ''}
        </span>)}{profile.roles.length === 0 && 'Nu ai roluri atribuite.'}</p>
        {profile.roles.some(role => role !== 'MEMBER') && !profile.roles.includes('MEMBER') && <>
          <p className="small muted">Poți activa rolul Membru pe același cont.</p>
          <button type="button" className="button secondary" disabled={member.busy} onClick={() => {
            void member.run('/me/profile/member', {}, () => {
              reload();
              setNotice('Rolul Membru este disponibil. Poți schimba rolul din meniul contului.');
              window.dispatchEvent(new Event('p35-roles-updated'));
            });
          }}>{member.busy ? 'Se activează…' : 'Activează rolul Membru'}</button>
        </>}
        <AccountError error={member.failure} editorial />
      </section>
    </div>
  </div>;
}
