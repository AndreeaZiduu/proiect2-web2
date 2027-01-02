import React, { useEffect, useRef, useState } from 'react';
import { StudioHeader } from '../studio/Editorial.jsx';
import Profile, { ProfileHeading } from '../accounts/Profile.jsx';
import { useManagerData as useData } from '../manager/ManagerData.jsx';
import ReceptionistSchedule from './ReceptionistSchedule.jsx';
import { ReceptionistCatalog, ReceptionistMembers } from './ReceptionistMembers.jsx';
import './receptionist.css';

const pages = {
  orar: ['Orar', 'Orarul recepției', 'Rezervări, participanți și check-in pentru clasele studioului.',
    'M3 5h18v16H3z M7 3v4m10-4v4M3 10h18m-13 5h2m4 0h2'],
  membri: ['Membri', 'Membri', 'Identifică membrul înainte de a consulta fișa sau de a înregistra o operațiune.',
    'M6 20v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z'],
  catalog: ['Catalog', 'Catalog comercial', 'Consultă ofertele NOR și produsele academice disponibile.',
    'M4 5h16v14H4z M4 10h16M8 14h2'],
};

function pageFromHash() {
  const hash = window.location.hash.slice(1);
  if (hash === 'profil') return 'profil';
  return Object.hasOwn(pages, hash) ? hash : 'orar';
}

export default function ReceptionistWorkspace({ theme, busy, error, onLogout, onChangeRole }) {
  const [page, setPage] = useState(pageFromHash);
  const [revision, setRevision] = useState(0);
  const activationOperations = useRef(new Map());
  const main = useRef(null);
  const title = useRef(null);
  const catalog = useData('/commercial-catalog', revision);
  const reload = () => setRevision(value => value + 1);

  useEffect(() => {
    const navigate = () => setPage(pageFromHash());
    window.addEventListener('hashchange', navigate);
    return () => window.removeEventListener('hashchange', navigate);
  }, []);

  useEffect(() => {
    title.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [page]);

  const navigation = <nav className="studio-nav reception-nav" aria-label="Navigare principală">
    {Object.entries(pages).map(([id, [label, , , icon]]) => <a key={id} href={'#' + id}
      aria-current={page === id ? 'location' : undefined}>
      <svg className="nav-icon" viewBox="0 0 24 24" aria-hidden="true"><path d={icon} /></svg>{label}
    </a>)}
  </nav>;
  return <div className={'editorial-studio receptionist' + (page === 'profil' ? ' manager-editorial' : '')}>
    <a className="skip-link" href="#main" onClick={event => {
      event.preventDefault();
      main.current.focus({ preventScroll: true });
      main.current.scrollIntoView({ block: 'start' });
    }}>Sari la conținut</a>
    <StudioHeader role="Recepție" theme={theme} busy={busy} home="#orar" navigation={navigation}
      onLogout={onLogout} onChangeRole={onChangeRole} />
    <main id="main" ref={main} tabIndex={-1} className="frame reception-main">
      {error && <p className="inline-message error" role="alert">{error}</p>}
      {page === 'profil' ? <><ProfileHeading /><Profile /></> : <><div className="reception-heading">
        <h1 id="title" ref={title} tabIndex={-1}>{pages[page][1]}</h1>
        <p className="muted">{pages[page][2]}</p>
      </div>
      {page === 'orar' && <ReceptionistSchedule catalog={catalog} />}
      {page === 'membri' && <ReceptionistMembers activationOperations={activationOperations} catalog={catalog} reloadCatalog={reload} />}
      {page === 'catalog' && <ReceptionistCatalog catalog={catalog} reload={reload} />}</>}
    </main>
  </div>;
}
