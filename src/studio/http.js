/* global document */
export class ApiError extends Error {
  constructor(status, code, details) {
    super(code || 'REQUEST_FAILED');
    this.name = 'ApiError';
    this.status = status;
    this.code = code || 'REQUEST_FAILED';
    this.details = details;
  }
}

export async function api(path, { method = 'GET', body, idempotencyKey, signal } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (!['GET', 'HEAD'].includes(method)) {
    const csrf = await fetch('/api/csrf', { credentials: 'same-origin', signal });
    if (!csrf.ok) throw new ApiError(csrf.status, 'CSRF_UNAVAILABLE');
    headers['X-CSRF-Token'] = (await csrf.json()).token;
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
  }
  const response = await fetch('/api' + path, {
    method, credentials: 'same-origin', headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal,
  });
  const result = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(response.status, result?.code || result?.error, result);
  return result;
}

const messages = {
  ACCESS_DENIED: 'Rolul activ nu are acces la această operațiune.',
  CLASS_FULL: 'Clasa s-a ocupat. Te poți înscrie pe lista de așteptare.',
  CLASS_HAS_SPACE: 'Clasa are încă locuri. Reîncarcă orarul înainte să te înscrii.',
  CLASS_UNAVAILABLE: 'Clasa nu mai este disponibilă.',
  INELIGIBLE: 'Niciun drept selectat nu este eligibil pentru această clasă.',
  OFFER_UNAVAILABLE: 'Oferta nu mai este activă. Reîncarcă lista de așteptare.',
  RESERVATION_CONFLICT: 'Ai deja o rezervare suprapusă cu această clasă.',
  SCHEDULE_CONFLICT: 'Sala sau instructorul este ocupat în acest interval.',
  CLASS_STARTED: 'Clasa a început și nu mai poate fi modificată.',
  INSTRUCTOR_UNAVAILABLE: 'Instructorul selectat nu mai este disponibil.',
  CAPACITY_BELOW_RESERVATIONS: 'Capacitatea nu poate fi mai mică decât rezervările și ofertele active.',
  CSRF_UNAVAILABLE: 'Nu am putut valida cererea. Reîncarcă pagina și încearcă din nou.',
  REQUEST_FAILED: 'Nu am putut finaliza cererea. Încearcă din nou.',
};

export function errorMessage(error, fallback = 'Nu am putut finaliza cererea. Încearcă din nou.') {
  if (error?.name === 'AbortError') return '';
  if (Object.hasOwn(messages, error?.code)) return messages[error.code];
  if (error?.status === 409) return 'Datele s-au schimbat între timp. Reîncarcă și încearcă din nou.';
  if (error?.status === 401) return 'Sesiunea a expirat. Autentifică-te din nou.';
  if (error?.status >= 500) return 'Serverul nu a putut finaliza cererea. Starea financiară nu este confirmată.';
  return fallback;
}

export function trapDialogTab(event, dialog) {
  if (event.key !== 'Tab' || !dialog) return;
  const controls = [...dialog.querySelectorAll(
    'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
  )].filter(control => !control.hidden && control.getAttribute('aria-hidden') !== 'true');
  if (!controls.length) { event.preventDefault(); return; }
  const first = controls[0];
  const last = controls.at(-1);
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

export function localDate(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  const value = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${value.year}-${value.month}-${value.day}`;
}

export function addDays(date, amount) {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + amount);
  return value.toISOString().slice(0, 10);
}

export function weekStart(date = localDate()) {
  const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
  return addDays(date, -((weekday + 6) % 7));
}

export function formatDay(date, options = { weekday: 'short', day: 'numeric', month: 'short' }) {
  return new Intl.DateTimeFormat('ro-RO', { ...options, timeZone: 'UTC' })
    .format(new Date(`${date}T12:00:00Z`));
}

export function formatDateTime(instant) {
  return new Intl.DateTimeFormat('ro-RO', {
    timeZone: 'Europe/Bucharest', weekday: 'long', day: 'numeric', month: 'long',
    hour: '2-digit', minute: '2-digit',
  }).format(new Date(instant));
}

export function classClock(instant) {
  return new Intl.DateTimeFormat('ro-RO', {
    timeZone: 'Europe/Bucharest', hour: '2-digit', minute: '2-digit',
  }).format(new Date(instant));
}
