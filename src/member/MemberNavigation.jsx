import React, { useEffect, useState } from 'react';

const destinations = [
  ['program', 'Program', 'Program', 'M3 5h18v16H3z M7 3v4m10-4v4M3 10h18m-13 5h2m4 0h2'],
  ['rezervari', 'Rezervările mele', 'Rezervări', 'M4 5h16v4a3 3 0 0 0 0 6v4H4v-4a3 3 0 0 0 0-6V5Zm10 3v2m0 4v2'],
  ['asteptare', 'Lista de așteptare', 'Așteptare', 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17ZM12 7v5l3 2'],
  ['abonamente', 'Abonamentele mele', 'Abonamente', 'M3 5h18v14H3z M3 10h18M7 15h4'],
];

export default function MemberNavigation() {
  const [section, setSection] = useState(window.location.hash.slice(1));
  useEffect(() => {
    const update = () => setSection(window.location.hash.slice(1));
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);
  const current = destinations.some(([id]) => id === section) ? section : 'program';
  return <nav className="studio-nav" aria-label="Navigare principală">
    {destinations.map(([id, name, short, path]) => <a key={id} href={'#' + id}
      aria-current={current === id ? 'location' : undefined}>
      <svg className="nav-icon" viewBox="0 0 24 24" aria-hidden="true"><path d={path} /></svg>
      <span className="nav-wide">{name}</span><span className="nav-narrow">{short}</span>
    </a>)}
  </nav>;
}
