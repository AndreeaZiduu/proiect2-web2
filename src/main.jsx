import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import './login.css';

const fallbackError = 'A apărut o eroare. Încearcă din nou.';

function Login() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [invalid, setInvalid] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);

  async function submit(event) {
    event.preventDefault();
    if (busy) return;

    const form = event.currentTarget;
    const { email, password } = Object.fromEntries(new FormData(form));
    setBusy(true);
    setError('');
    setInvalid(false);
    setAuthenticated(false);
    try {
      const csrf = await fetch('/api/csrf');
      if (!csrf.ok) throw new Error();
      const { token } = await csrf.json();
      const response = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': token },
        body: JSON.stringify({ email: email.trim(), password }),
      });
      const result = await response.json();
      if (response.ok && result.authenticated === true) {
        form.reset();
        setAuthenticated(true);
      } else {
        setError(result.error || fallbackError);
        setInvalid(response.status === 400 || response.status === 401);
      }
    } catch {
      setError(fallbackError);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main>
      <section className="panel" aria-labelledby="title">
        <p className="brand">P35</p>
        <h1 id="title">Autentificare</h1>
        <form onSubmit={submit} aria-busy={busy}>
          <div className="field">
            <label htmlFor="email">Adresă de e-mail</label>
            <input id="email" name="email" type="email" autoComplete="username"
              maxLength={254} required disabled={busy}
              aria-invalid={invalid} aria-describedby={invalid ? 'error' : undefined} />
          </div>
          <div className="field">
            <label htmlFor="password">Parolă</label>
            <input id="password" name="password" type="password" autoComplete="current-password"
              maxLength={1024} required disabled={busy}
              aria-invalid={invalid} aria-describedby={invalid ? 'error' : undefined} />
          </div>
          {error && <p id="error" className="feedback" role="alert">{error}</p>}
          {authenticated && <p className="feedback" role="status">Te-ai autentificat.</p>}
          <button type="submit" disabled={busy}>
            {busy ? 'Se verifică datele…' : 'Intră în cont'}
          </button>
        </form>
      </section>
    </main>
  );
}

createRoot(document.querySelector('#root')).render(<Login />);
