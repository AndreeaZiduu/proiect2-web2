import React, { useEffect, useRef, useState } from 'react';
import { StudioDialog } from '../studio/Editorial.jsx';
import { api, formatDateTime } from '../studio/http.js';
import { AccountError, formValues, roleNames, useAccountAction } from '../accounts/AccountForms.jsx';

const invitationLabels = { PENDING: 'În așteptare', EXPIRED: 'Expirată', ACCEPTED: 'Acceptată', REVOKED: 'Revocată' };
const professional = Object.keys(roleNames).filter(role => role !== 'MEMBER');
const closing = ['disable', 'self', 'revoke-role', 'revoke'];

function FutureClasses({ member }) {
  return member.futureClasses > 0 && <p className="people-warning">
    Clase viitoare alocate acestui instructor: {member.futureClasses}. Alocările se păstrează până la realocarea din Orar.
    Rezervările existente se păstrează.
  </p>;
}

function StaffDialog({ item, close, saved }) {
  const action = useAccountAction();
  const { kind, member, invitation, role } = item;
  const fullName = member && [member.firstName, member.lastName].filter(Boolean).join(' ');
  const name = member && (fullName || member.email);
  const descriptors = {
    invite: ['Invită personal', 'Trimite invitația', '', '/staff/invitations'],
    self: ['Îți dezactivezi contul?', 'Confirmă dezactivarea contului meu',
      'Sesiunile tale se vor închide. Poți continua doar dacă rămâne un alt manager activ.',
      '/staff/' + member?.id + '/disable'],
    disable: ['Dezactivezi contul?', 'Dezactivează contul', 'Sesiunile acestui cont se vor închide.',
      '/staff/' + member?.id + '/disable'],
    enable: ['Reactivezi contul?', 'Reactivează contul',
      'Titularul poate folosi din nou rolurile atribuite după autentificare.', '/staff/' + member?.id + '/enable'],
    'revoke-role': ['Retragi rolul ' + roleNames[role] + '?', 'Retrage rolul ' + roleNames[role],
      'Accesul pentru acest rol va fi retras.', '/staff/' + member?.id + '/revoke-role'],
    reissue: ['Retrimiți invitația?', 'Retrimite invitația', 'Linkul anterior devine invalid. Noul link este valabil 48 de ore.',
      '/staff/invitations/' + invitation?.id + '/reissue'],
    revoke: ['Revoci invitația?', 'Revocă invitația', 'Linkul invitației nu va mai putea fi folosit.',
      '/staff/invitations/' + invitation?.id + '/revoke'],
  };
  if (kind === 'manage') return <StudioDialog onDismiss={close}>
    <div className="dialog-body simple">
      <h2 id="dialog-title">Gestionează {member.roles.includes('INSTRUCTOR') ? 'instructorul' : 'contul'}</h2>
      <p className="small muted account-address">{name}</p>
      <FutureClasses member={member} />
      <div className="confirm-actions">
        {member.roles.filter(current => professional.includes(current) && !(member.self && current === 'MANAGER'))
          .map(current => <button key={current} type="button" className="button danger"
            onClick={() => saved({ kind: 'revoke-role', member, role: current })}>Retrage rolul {roleNames[current]}</button>)}
        <button type="button" className="button danger" onClick={() => saved({ kind: member.self ? 'self' : 'disable', member })}>
          {member.self ? 'Dezactivează propriul cont' : 'Dezactivează contul'}
        </button>
      </div>
      {member.self && <p className="small muted">Propriul rol Manager nu poate fi retras.</p>}
    </div>
  </StudioDialog>;

  const [title, label, description, path] = descriptors[kind];
  return <StudioDialog descriptionId={invitation ? 'staff-invitation-recipient staff-invitation-warning' : undefined}
    onDismiss={() => { if (!action.busy) close(); }}>
    <div className="dialog-body simple">
      <h2 id="dialog-title">{title}</h2>
      {name && kind !== 'self' && <p className="small muted account-address">{name}</p>}
      {invitation && <p className="small muted account-address" id="staff-invitation-recipient">
        {invitation.email} · {roleNames[invitation.role]}
      </p>}
      {description && <p id={invitation ? 'staff-invitation-warning' : undefined}>{description}</p>}
      {member && (kind === 'self' || kind === 'disable' || kind === 'revoke-role' && role === 'INSTRUCTOR') && <FutureClasses member={member} />}
      {kind === 'self' && <p className="small muted">Propriul rol Manager nu poate fi retras.</p>}
      <form className="staff-form" onSubmit={event => {
        const values = formValues(event);
        const body = kind === 'invite' ? values : kind === 'self' ? { confirmSelf: true }
          : kind === 'revoke-role' ? { role } : {};
        void action.run(path, body, result => saved(null, result));
      }}>
        {kind === 'invite' && <>
          <label className="field-label">E-mail<input type="email" name="email" maxLength={254} required /></label>
          <label className="field-label">Rol profesional
            <select name="role" required defaultValue=""><option value="" disabled>Alege rolul</option>
              {professional.map(value => <option key={value} value={value}>{roleNames[value]}</option>)}
            </select>
          </label>
          <p className="small muted">Linkul este valabil 48 de ore. Rolul se atribuie după acceptare.</p>
        </>}
        <AccountError error={action.failure} editorial />
        <button className={'button ' + (closing.includes(kind) ? 'danger' : 'primary')} disabled={action.busy}>
          {action.busy ? 'Se procesează…' : label}
        </button>
        {kind !== 'invite' && <button className="button secondary" type="button" onClick={close} disabled={action.busy}>Renunță</button>}
      </form>
    </div>
  </StudioDialog>;
}

function manageAction(member) {
  if (!member.enabled) return 'enable';
  if (member.self && !member.roles.some(role => role !== 'MANAGER' && professional.includes(role))) return 'self';
  return 'manage';
}

export default function ManagerStaff({ afterSelfDisable }) {
  const [tab, setTab] = useState(window.location.hash === '#personal-invitatii' ? 'invitations' : 'staff');
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [revision, setRevision] = useState(0);
  const [dialog, setDialog] = useState(null);
  const [notice, setNotice] = useState(null);
  const invitationOpener = useRef(null);
  const reload = () => setRevision(value => value + 1);
  function open(item, opener) {
    invitationOpener.current = opener ?? null;
    setNotice(null);
    setDialog(item);
  }

  useEffect(() => {
    if (dialog) return;
    invitationOpener.current?.focus();
    invitationOpener.current = null;
  }, [dialog]);

  useEffect(() => {
    const changed = () => setTab(window.location.hash === '#personal-invitatii' ? 'invitations' : 'staff');
    window.addEventListener('hashchange', changed);
    return () => window.removeEventListener('hashchange', changed);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    api('/staff', { signal: controller.signal }).then(payload => {
      setData(payload);
      setLoadError(null);
    }).catch(error => { if (!controller.signal.aborted) setLoadError(error); });
    return () => controller.abort();
  }, [revision]);

  function saved(next, result) {
    if (next) return setDialog(next);
    if (dialog.kind === 'self') return afterSelfDisable();
    const messages = { invite: 'Invitația a fost emisă.', reissue: 'Invitația a fost reemisă.',
      revoke: 'Invitația a fost revocată.', 'revoke-role': 'Rolul a fost retras.',
      disable: 'Contul a fost dezactivat.', enable: 'Contul a fost reactivat.' };
    setNotice({ message: result?.deliveryAccepted === false
      ? 'Invitația a fost înregistrată. Brevo nu a confirmat trimiterea. Verifică rezultatul înainte să retrimiți.'
      : messages[dialog.kind], warning: result?.deliveryAccepted === false });
    if (dialog.kind === 'invite') window.location.hash = '#personal-invitatii';
    setDialog(null);
    reload();
  }

  return <div className="account-editorial">
    {notice && <p className={'inline-message ' + (notice.warning ? 'error' : 'success')} role="status">{notice.message}</p>}
    <div className="section-head">
      <nav className="people-tabs" aria-label="Administrarea personalului">
        <a className="button secondary" href="#personal" aria-current={tab === 'staff' ? 'location' : undefined}>Echipă</a>
        <a className="button secondary" href="#personal-invitatii" aria-current={tab === 'invitations' ? 'location' : undefined}>Invitații</a>
      </nav>
      <button className="button primary" type="button" onClick={() => open({ kind: 'invite' })}>Invită personal</button>
    </div>
    {loadError ? <>
      <AccountError error={loadError} editorial /><button className="button secondary" onClick={reload}>Reîncearcă</button>
    </> : !data && <p className="inline-message" role="status">Se încarcă personalul…</p>}
    {data && tab === 'staff' && <section className="pane" aria-labelledby="staff-list-title">
      <h2 id="staff-list-title">Conturi de personal</h2>
      <ul className="people-list">{data.staff.map(member => <li className="people-row" key={member.id}>
        <div>
          <h3>{[member.firstName, member.lastName].filter(Boolean).join(' ') || member.email}</h3>
          {(member.firstName || member.lastName) && <p className="small muted account-address">{member.email}</p>}
          <p className="people-meta">{member.roles.map(role => <span className={'badge' + (role === 'MANAGER' ? ' warm' : '')}
            key={role}>{roleNames[role]}</span>)}{member.self && <span className="small muted">Contul tău</span>}</p>
          {(!member.enabled || !member.roles.includes('INSTRUCTOR')) && <FutureClasses member={member} />}
        </div>
        <span className={'badge people-state' + (member.enabled ? ' olive' : ' warm')}>{member.enabled ? 'Activ' : 'Dezactivat'}</span>
        <div className="actions"><button className="button secondary" type="button"
          aria-label={(member.enabled ? 'Gestionează' : 'Reactivează') + ' contul ' + member.email}
          onClick={() => open({ member, kind: manageAction(member) })}>
          {member.enabled ? 'Gestionează' : 'Reactivează'}
        </button></div>
      </li>)}</ul>
    </section>}
    {data && tab === 'invitations' && <section className="pane" aria-labelledby="invites-list-title">
      <h2 id="invites-list-title">{data.invitations.length ? 'Invitații trimise' : 'Încă nu ai invitații'}</h2>
      {!data.invitations.length && <p>Invitațiile pe care le trimiți vor apărea aici.</p>}
      <ul className="people-list">{data.invitations.map(invitation => <li className="people-row" key={invitation.id}>
        <div><h3 className="account-address">{invitation.email}</h3>
          <p className="small muted">{roleNames[invitation.role]}{invitation.status === 'PENDING' &&
            ' · Expiră ' + formatDateTime(invitation.expiresAt)}</p>
        </div>
        <span className={'badge people-state' + (invitation.status === 'PENDING' ? ' warm' : '')}>{invitationLabels[invitation.status]}</span>
        <div className="actions">
          {['PENDING', 'EXPIRED'].includes(invitation.status) && <button className="button secondary" type="button"
            aria-label={'Retrimite invitația pentru ' + invitation.email + ', ' + roleNames[invitation.role]}
            onClick={event => open({ kind: 'reissue', invitation }, event.currentTarget)}>Retrimite</button>}
          {invitation.status === 'PENDING' && <button className="button danger" type="button"
            aria-label={'Revocă invitația pentru ' + invitation.email + ', ' + roleNames[invitation.role]}
            onClick={event => open({ kind: 'revoke', invitation }, event.currentTarget)}>Revocă</button>}
        </div>
      </li>)}</ul>
    </section>}
    {dialog && <StaffDialog key={dialog.kind} item={dialog} close={() => setDialog(null)} saved={saved} />}
  </div>;
}
