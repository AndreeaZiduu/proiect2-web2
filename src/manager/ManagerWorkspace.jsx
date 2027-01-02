import React, { useEffect, useRef, useState } from 'react';
import { StudioHeader } from '../studio/Editorial.jsx';
import photo from '../../docs/design/assets/ama-pilates-studio.png';
import ManagerMembers from './ManagerMembers.jsx';
import ManagerFinance from './ManagerFinance.jsx';
import ManagerStudio from './ManagerStudio.jsx';
import ManagerStaff from './ManagerStaff.jsx';
import Profile from '../accounts/Profile.jsx';
import ManagerSchedule from './ManagerSchedule.jsx';
import './editorial-manager.css';

const pages = {
  orar: ['Orar', 'Orarul studioului', 'Planifică orele, sălile și instructorii într-un singur calendar.', 'M3 5h18v16H3z M7 3v4m10-4v4M3 10h18m-13 5h2m4 0h2'],
  membri: ['Membri', 'Membrii studioului', 'Consultă abonamentele, soldurile și expirările.', 'M6 20v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8z'],
  finante: ['Finanțe', 'Finanțele studioului', 'Urmărește încasările, obligațiile și decontările.', 'M4 5h16v14H4z M4 10h16M8 15h4'],
  studio: ['Studio', 'Administrarea studioului', 'Consultă catalogul, instructorii, rapoartele și politicile.', 'M4 21V8l8-5 8 5v13H4zM10 21v-6h4v6'],
};

const studioAnchors = ['catalog', 'instructori', 'rapoarte', 'setari'];
function currentPage() {
  const hash = window.location.hash.slice(1);
  if (['personal', 'personal-invitatii'].includes(hash)) return 'personal';
  if (hash === 'profil') return 'profil';
  return Object.hasOwn(pages, hash) ? hash : studioAnchors.includes(hash) ? 'studio' : 'orar';
}

export default function ManagerWorkspace({ theme, busy, error, onLogout, onChangeRole }) {
  const [page, setPage] = useState(currentPage);
  const [member, setMember] = useState(null);
  const activationOperations = useRef(new Map());
  const main = useRef(null);
  const [, title, description] = page === 'personal' ? ['', 'Personal', 'Gestionează rolurile și accesul echipei.']
    : page === 'profil' ? ['', 'Profil'] : pages[page];
  useEffect(() => {
    const navigate = () => {
      const next = currentPage();
      setPage(next);
      if (window.location.hash === '#' + next || next === 'personal') window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', navigate);
    return () => window.removeEventListener('hashchange', navigate);
  }, []);
  useEffect(() => {
    if (page === 'personal' && window.location.hash === '#personal') document.querySelector('#title')?.focus({ preventScroll: true });
  }, [page]);
  const navigation = <nav className="studio-nav" aria-label="Navigare principală">
    {Object.entries(pages).map(([id, [label, , , icon]]) => <a key={id} href={'#' + id}
      aria-current={page === id || (id === 'studio' && page === 'personal') ? 'location' : undefined}>
      <svg className="nav-icon" viewBox="0 0 24 24" aria-hidden="true"><path d={icon} /></svg>{label}
    </a>)}
  </nav>;
  return <div className="editorial-studio manager manager-editorial">
    <a className="skip-link" href="#main" onClick={event => {
      event.preventDefault();
      main.current.focus({ preventScroll: true });
      main.current.scrollIntoView({ block: 'start' });
    }}>Sari la conținut</a>
    <StudioHeader role="Manager" theme={theme} busy={busy} home="#orar" navigation={navigation}
      onLogout={onLogout} onChangeRole={onChangeRole} />
    <main id="main" ref={main} tabIndex={-1} className="frame manager-main">
      {error && <p className="inline-message error" role="alert">{error}</p>}
      <section className="manager-hero" aria-labelledby="title">
        <div className="manager-intro"><p className="studio-label">AMA Pilates Studio</p>
          <h1 id="title" tabIndex={-1}>{title}</h1>{description && <p className="muted">{description}</p>}
        </div><figure><img src={photo} alt="" /></figure>
      </section>
      {page === 'orar' && <ManagerSchedule />}
      {page === 'membri' && <ManagerMembers activationOperations={activationOperations} member={member} onMember={setMember} />}
      {page === 'finante' && <ManagerFinance member={member} onMember={setMember} />}
      {page === 'studio' && <ManagerStudio />}
      {page === 'personal' && <ManagerStaff afterSelfDisable={() => window.location.assign('/login')} />}
      {page === 'profil' && <Profile />}
    </main>
  </div>;
}
