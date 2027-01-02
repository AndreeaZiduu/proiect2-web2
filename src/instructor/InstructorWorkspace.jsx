import React, { useEffect, useRef, useState } from 'react';
import { StudioHeader } from '../studio/Editorial.jsx';
import Profile, { ProfileHeading } from '../accounts/Profile.jsx';
import InstructorClasses from './InstructorClasses.jsx';
import InstructorPay from './InstructorPay.jsx';
import './instructor.css';

const pages = {
  clase: {
    label: 'Clasele mele',
    title: 'Clasele mele',
    description: 'Consultă programul și închide prezențele după terminarea clasei.',
    icon: 'M3 5h18v16H3z M7 3v4m10-4v4M3 10h18m-13 5h2m4 0h2',
  },
  remuneratie: {
    label: 'Remunerație',
    title: 'Remunerația mea',
    description: 'Consultă sumele calculate pentru clasele tale.',
    icon: 'M4 5h16v14H4z M4 10h16M8 15h4',
  },
};

function currentPage() {
  if (window.location.hash === '#profil') return 'profil';
  return window.location.hash === '#remuneratie' ? 'remuneratie' : 'clase';
}

export default function InstructorWorkspace({ theme, busy, error, onLogout, onChangeRole }) {
  const [page, setPage] = useState(currentPage);
  const main = useRef(null);
  const title = useRef(null);

  useEffect(() => {
    function navigate() {
      setPage(currentPage());
    }
    window.addEventListener('hashchange', navigate);
    return () => window.removeEventListener('hashchange', navigate);
  }, []);

  useEffect(() => {
    title.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [page]);

  const navigation = <nav className="studio-nav" aria-label="Navigare principală">
    {Object.entries(pages).map(([id, { label, icon }]) => <a key={id} href={'#' + id}
      aria-current={page === id ? 'location' : undefined}>
      <svg className="nav-icon" viewBox="0 0 24 24" aria-hidden="true"><path d={icon} /></svg>{label}
    </a>)}
  </nav>;
  return <div className={'editorial-studio instructor' + (page === 'profil' ? ' manager-editorial' : '')}>
    <a className="skip-link" href="#main" onClick={event => {
      event.preventDefault();
      main.current.focus({ preventScroll: true });
      main.current.scrollIntoView({ block: 'start' });
    }}>Sari la conținut</a>
    <StudioHeader role="Instructor" theme={theme} busy={busy} home="#clase" navigation={navigation}
      onLogout={onLogout} onChangeRole={onChangeRole} />
    <main id="main" ref={main} tabIndex={-1} className="frame instructor-main">
      {error && <p className="inline-message error" role="alert">{error}</p>}
      {page === 'profil' ? <><ProfileHeading /><Profile /></> : <><div className="instructor-heading">
        <h1 id="title" ref={title} tabIndex={-1}>{pages[page].title}</h1>
        <p className="muted">{pages[page].description}</p>
      </div>
      {page === 'clase' ? <InstructorClasses /> : <InstructorPay />}</>}
    </main>
  </div>;
}
