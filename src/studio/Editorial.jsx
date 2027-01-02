import React, { useEffect, useRef } from 'react';
import { trapDialogTab } from './http.js';
import './editorial.css';

export function Brand() {
  return <>
    <span className="brand-ama" aria-hidden="true">ama</span>
    <span className="brand-pilates">PILATES</span>
  </>;
}

export function StudioHeader({ role, theme, busy, onLogout, onChangeRole, navigation, accountLinks, home = '#main' }) {
  const menu = useRef(null);

  function closeMenu() {
    menu.current.open = false;
  }

  return <header className="studio-header">
    <div className="frame header-inner">
      <a className="brand" href={home} aria-label="AMA Pilates"><Brand /></a>
      {navigation}
      <div className="account">
        {theme}
        <details className="account-menu" ref={menu} onKeyDown={event => {
          if (event.key === 'Escape' && menu.current.open) {
            closeMenu();
            menu.current.querySelector('summary').focus();
          }
        }}>
          <summary className="button secondary">{role} <span aria-hidden="true">⌄</span></summary>
          <div className="account-panel" onClick={event => {
            if (event.target.closest('a[href^="#"]')) closeMenu();
          }}>
            <a className="button" href="#profil">Profil</a>
            {accountLinks}
            {onChangeRole && <button className="button" type="button" disabled={busy}
              onClick={() => { closeMenu(); onChangeRole(); }}>Schimbă rolul</button>}
            <button className="button" type="button" disabled={busy} onClick={() => { closeMenu(); onLogout(); }}>Deconectare</button>
          </div>
        </details>
      </div>
    </div>
  </header>;
}

export function StudioDialog({ onDismiss, children, titleId = 'dialog-title', descriptionId }) {
  const dialog = useRef(null);

  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => { if (element.open) element.close(); };
  }, []);

  return <dialog ref={dialog} aria-labelledby={titleId} aria-describedby={descriptionId} onKeyDown={event => trapDialogTab(event, dialog.current)} onCancel={event => { event.preventDefault(); onDismiss(); }}>
    <div className="dialog-shell">
      <div className="dialog-close">
        <button type="button" className="button icon secondary" aria-label="Închide dialogul" onClick={onDismiss}>×</button>
      </div>
      {children}
    </div>
  </dialog>;
}
