/* global document, window */
(() => {
  const group = {
    name: 'Pilates Reformer de grup', kind: 'group', price: 75,
    image: '../assets/member-editorial-reformer-group.png',
  };
  const solo = {
    name: 'Pilates Reformer 1:1', kind: 'solo', price: 140,
    image: '../assets/ama-pilates-studio.png',
  };
  const select = (query) => document.querySelector(query);
  const format = (options) => new Intl.DateTimeFormat('ro-RO', { timeZone: 'UTC', ...options });
  const dateObject = (value) => new Date(value + 'T12:00:00Z');
  const shortDate = format({ day: 'numeric', month: 'long' });
  const dayFormat = format({ weekday: 'long', day: 'numeric', month: 'long' });
  const monthShort = format({ month: 'short' });
  const weekFormat = format({ day: 'numeric', month: 'long', year: 'numeric' });
  const localClock = format({ timeZone: 'Europe/Bucharest', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const dayNames = ['Luni', 'Marți', 'Miercuri', 'Joi', 'Vineri', 'Sâmbătă', 'Duminică'];
  const dayShort = ['Lu', 'Ma', 'Mi', 'Jo', 'Vi', 'Sâ', 'Du'];

  function plus(date, days) {
    const next = dateObject(date);
    next.setUTCDate(next.getUTCDate() + days);
    return next.toISOString().slice(0, 10);
  }

  function weekOf(date) {
    return plus(date, -((dateObject(date).getUTCDay() + 6) % 7));
  }

  function dayLabel(date) {
    const label = dayFormat.format(dateObject(date));
    return label[0].toLocaleUpperCase('ro-RO') + label.slice(1);
  }

  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Bucharest' }).format(new Date());
  let day = plus(today, 1);
  let week = weekOf(day);
  let compact = false;
  const makeClass = (id, offset, time, type, duration, capacity) =>
    ({ id, date: plus(today, offset), time, type, duration, capacity });
  const classes = new Map([
    makeClass('today', 0, '18:30', group, 50, 2),
    makeClass('morning', 1, '08:30', group, 50, 2),
    makeClass('solo', 1, '12:00', solo, 55, 1),
    makeClass('full', 1, '18:15', group, 50, 0),
    makeClass('reserved', 2, '18:15', group, 50, 1),
    makeClass('offer', 3, '09:00', group, 50, 0),
    makeClass('payment', 3, '17:30', solo, 55, 1),
    makeClass('waiting', 4, '10:00', group, 50, 0),
    makeClass('next', 7, '10:30', group, 50, 3),
    makeClass('completed', -3, '10:00', group, 50, 0),
    makeClass('cancelled', -1, '17:15', group, 50, 2),
  ].map((row) => [row.id, row]));

  const plans = [
    { id: 'unlimited', name: 'Reformer Unlimited', status: 'active', from: -8, until: 22 },
    { id: 'pack', name: 'Reformer de grup · 10 ședințe', status: 'active', total: 10, balance: 6, from: -14, until: 30 },
    { id: 'frozen', name: 'Reformer de grup · 8 ședințe', status: 'frozen', total: 8, balance: 3, from: -20, until: 4, frozenFrom: -1, frozenUntil: 4 },
    { id: 'expired', name: 'Reformer de grup · 4 ședințe', status: 'expired', total: 4, balance: 0, from: -65, until: -35 },
  ];
  const bookings = [
    { id: 'reserved', status: 'confirmed', access: 'pack' },
    { id: 'payment', status: 'pending', access: 'single' },
    { id: 'completed', status: 'completed', access: 'unlimited' },
    { id: 'cancelled', status: 'cancelled', access: 'pack' },
  ];
  const entries = [
    { id: 'offer', status: 'offered', expires: Date.now() + 30 * 60 * 1000 },
    { id: 'waiting', status: 'waiting' },
  ];
  const states = {
    confirmed: ['✓ Confirmată', 'sage'], completed: ['✓ Participată', 'sage'],
    pending: ['◷ În așteptarea plății', 'warm'], cancelled: ['× Anulată', 'rose'],
    offered: ['✧ Loc oferit', 'sage'], waiting: ['◷ În așteptare', 'warm'],
    withdrawn: ['× Retrasă', 'rose'], declined: ['× Refuzată', 'rose'], expiredOffer: ['Oferta a expirat', 'warm'],
    active: ['✓ Activ', 'sage'], frozen: ['Înghețat', 'warm'], expired: ['Expirat', ''],
  };

  const dialog = select('#booking-dialog');
  const dialogContent = select('#dialog-content');
  const notice = select('#notice');
  let noticeTimeout;

  function badge(text, variant = '') {
    return `<span class="badge ${variant}">${text}</span>`;
  }

  function stateBadge(status) {
    return badge(...states[status]);
  }

  function activeBooking(id) {
    return bookings.find((item) => item.id === id && ['confirmed', 'pending'].includes(item.status));
  }

  function activeEntry(id) {
    return entries.find((item) => item.id === id && ['waiting', 'offered'].includes(item.status));
  }

  function remaining(row) {
    return row.capacity - Number(activeBooking(row.id)?.status === 'confirmed' && row.capacity > 0);
  }

  function started(row) {
    return row.date < today || (row.date === today && row.time <= localClock.format(new Date()));
  }

  function availability(row) {
    if (started(row)) return badge('Clasă încheiată');
    const booking = activeBooking(row.id);
    const entry = activeEntry(row.id);
    if (booking) return stateBadge(booking.status);
    if (entry) return stateBadge(entry.status);
    const count = remaining(row);
    if (!count) return badge('Complet ocupată', 'warm');
    return badge(count === 1 ? '1 loc liber' : `${count} locuri libere`, 'sage');
  }

  function catalogAction(row) {
    if (activeBooking(row.id)) return { target: 'rezervari', label: 'Vezi rezervarea' };
    const entry = activeEntry(row.id);
    if (entry) return { target: 'asteptare', label: entry.status === 'offered' ? 'Vezi oferta' : 'Vezi înscrierea' };
    if (started(row)) return { label: 'Clasă încheiată' };
    return remaining(row) ? { action: 'book', label: 'Rezervă clasa' } : { action: 'join', label: 'Înscrie-te pe listă' };
  }

  function classCard(row) {
    const time = `<time class="time" datetime="${row.date}T${row.time}">${row.time}</time>`;
    const { action, label, target } = catalogAction(row);
    const control = action
      ? `<button class="button ${action === 'book' ? 'primary' : 'secondary'}" type="button" data-action="${action}" data-id="${row.id}" aria-haspopup="dialog">${label}<span aria-hidden="true">→</span></button>`
      : target ? `<a class="button secondary" href="#${target}">${label}<span aria-hidden="true">→</span></a>`
        : `<button class="button" type="button" disabled>${label}</button>`;
    return `<article class="class-card">
      <div class="class-media"><img class="class-photo ${row.type.kind}" src="${row.type.image}" alt="">${time}</div>
      <span class="list-time">${time}</span>
      <div class="class-info"><div><h3>${row.type.name}</h3>
        <div class="class-meta"><span class="small muted">${row.duration} min</span>${availability(row)}</div></div>
        ${control}
      </div>
    </article>`;
  }

  function renderSchedule() {
    select('#week-range').textContent = weekFormat.formatRange(dateObject(week), dateObject(plus(week, 6)));
    select('#days').innerHTML = dayNames.map((name, index) => {
      const date = plus(week, index);
      return `<button class="day" type="button" aria-label="${dayLabel(date)}" aria-pressed="${date === day}"
        ${date === today ? 'aria-current="date"' : ''} data-date="${date}"><span class="day-wide">${name}</span>
        <span class="day-narrow" aria-hidden="true">${dayShort[index]}</span><b>${dateObject(date).getUTCDate()}</b></button>`;
    }).join('');
    select('#date-label').textContent = dayLabel(day);
    const rows = [...classes.values()].filter((row) => row.date === day);
    const slots = rows.filter((row) => !started(row) && !activeBooking(row.id) && !activeEntry(row.id) && remaining(row) > 0).length;
    select('#class-count').textContent = rows.length
      ? `${rows.length === 1 ? '1 clasă' : `${rows.length} clase`} · ${slots} cu locuri libere` : 'Nicio clasă';
    select('#classes').innerHTML = rows.length ? rows.map(classCard).join('')
      : '<p class="empty">Nu sunt clase programate în această zi. Alege o altă zi din calendar.</p>';
    select('#classes').classList.toggle('compact', compact);
  }

  function announce(message) {
    window.clearTimeout(noticeTimeout);
    notice.textContent = message;
    noticeTimeout = window.setTimeout(() => { notice.textContent = ''; }, 4500);
  }

  function ticket(item) {
    const row = classes.get(item.id);
    const { date, time, duration, type } = row;
    const when = dateObject(date);
    const access = item.access === 'single' ? 'Ședință punctuală' : plans.find((plan) => plan.id === item.access).name;
    return `<article class="ticket">
      <time class="ticket-date" datetime="${date}" aria-label="${dayLabel(date)}"><b>${when.getUTCDate()}</b><span>${monthShort.format(when)}</span></time>
      <div class="ticket-copy"><strong>${type.name}</strong><p class="small muted">${time} · ${duration} min</p>
        <p class="small muted">${access}${item.status === 'pending' ? ` · ${type.price} lei` : ''}</p>
        ${stateBadge(item.status)}
        ${item.status === 'pending' ? '<p class="small muted">Achită integral la recepție pentru a confirma locul.</p>' : ''}
        ${['confirmed', 'pending'].includes(item.status)
          ? `<button class="button" type="button" data-action="cancel" data-id="${item.id}">Anulează rezervarea</button>` : ''}
      </div>
    </article>`;
  }

  function renderBookings() {
    const groups = [
      ['Rezervări viitoare', 'confirmed', 'Rezervările confirmate vor apărea aici.'],
      ['În așteptarea plății', 'pending', 'Nu ai cereri în așteptarea plății.'],
      ['Istoric', 'completed', 'Nu ai participări în istoricul demonstrativ.'],
      ['Rezervări anulate', 'cancelled', 'Nu ai rezervări anulate.'],
    ];
    select('#reservation-groups').innerHTML = groups.map(([title, status, empty]) => `<section class="ticket-group">
      <h3>${title}</h3>${bookings.filter((item) => item.status === status).map(ticket).join('') || `<p class="empty">${empty}</p>`}
    </section>`).join('');
  }

  function refreshOffers() {
    const now = Date.now();
    entries.filter((item) => item.status === 'offered' && item.expires <= now).forEach((item) => { item.status = 'expiredOffer'; });
  }

  function renderWaitlist() {
    refreshOffers();
    select('#waitlist').innerHTML = entries.map((item) => {
      const row = classes.get(item.id);
      const offered = item.status === 'offered';
      const waiting = item.status === 'waiting';
      const payment = activeBooking(item.id)?.status === 'pending';
      const deadline = item.expires ? new Date(item.expires) : null;
      const dateAndTime = deadline ? new Intl.DateTimeFormat('ro-RO', { dateStyle: 'long', timeZone: 'Europe/Bucharest' }).format(deadline) + ', ora ' + localClock.format(deadline) : '';
      return `<article class="wait-entry ${offered ? 'featured' : ''}">
        ${stateBadge(item.status)}<h3>${row.type.name}</h3><p class="small muted">${dayLabel(row.date)} · ${row.time} · ${row.duration} min</p>
        ${offered ? `<p class="deadline">${payment ? 'Achită integral până la' : 'Confirmă până la'} <time datetime="${deadline.toISOString()}">${dateAndTime}</time>.</p>` : ''}
        ${offered || waiting ? `<div class="actions">
          ${offered && !payment ? `<button class="button primary" type="button" data-action="offer" data-id="${item.id}">Confirmă oferta</button>` : ''}
          <button class="button secondary" type="button" data-action="${offered ? 'decline' : 'withdraw'}" data-id="${item.id}">${offered ? 'Refuză oferta' : 'Retrage înscrierea'}</button>
        </div>` : ''}
      </article>`;
    }).join('') || '<p class="empty">Nu ai înscrieri pe lista de așteptare.</p>';
  }

  function validity(plan) {
    return `Valabilitate ${shortDate.formatRange(dateObject(plus(today, plan.from)), dateObject(plus(today, plan.until - 1)))}`;
  }

  function renderPlans() {
    const active = plans.filter((item) => item.status === 'active');
    select('#active-plan-count').textContent = `${active.length} abonamente active`;
    select('#plans').innerHTML = active.map((plan) => `<article class="member-plan ${plan.total ? '' : 'unlimited'}">
      ${stateBadge(plan.status)}<h3>${plan.name}</h3>
      <p class="small muted">${validity(plan)}</p>
      ${plan.total ? `<p class="balance"><strong>${plan.balance}</strong><span>din ${plan.total} ședințe rămase</span></p>
        <progress value="${plan.balance}" max="${plan.total}" aria-label="Ședințe rămase"></progress>`
        : '<p>Acces nelimitat la clasele Reformer de grup, pe durata abonamentului.</p>'}
    </article>`).join('');
    select('#plan-history').innerHTML = plans.filter((plan) => plan.status !== 'active').map((plan) => `<article class="history-row">
      <div><strong>${plan.name}</strong><p class="small muted">${validity(plan)} · ${plan.balance} ședințe rămase</p>
      ${plan.status === 'frozen' ? `<p class="small muted">Înghețare ${shortDate.formatRange(dateObject(plus(today, plan.frozenFrom)), dateObject(plus(today, plan.frozenUntil - 1)))}</p>` : ''}</div>
      ${stateBadge(plan.status)}
    </article>`).join('');
  }

  function renderAll() {
    renderSchedule();
    renderBookings();
    renderWaitlist();
    renderPlans();
  }

  function eligiblePlans(row) {
    if (row.type !== group) return [];
    return plans.filter((plan) => plan.status === 'active' && (!plan.total || plan.balance > 0)
      && row.date >= plus(today, plan.from) && row.date < plus(today, plan.until));
  }

  function option(name, value, title, caption = '', checked = false) {
    return `<label class="choice"><input type="radio" name="${name}" value="${value}" ${checked ? 'checked' : ''}>
      <span><strong>${title}</strong>${caption ? `<small>${caption}</small>` : ''}</span></label>`;
  }

  function openBooking(id, flow) {
    const row = classes.get(id);
    const eligible = eligiblePlans(row);
    const title = flow === 'offer' ? 'Confirmă oferta' : flow === 'join' ? 'Înscrie-te pe listă' : 'Rezervă clasa';
    dialogContent.innerHTML = `<img class="dialog-photo" src="${row.type.image}" alt="">
      <form class="dialog-body" id="booking-form" data-id="${id}" data-flow="${flow}">
        <p class="small muted">${dayLabel(row.date)} · <strong>${row.time}</strong> · ${row.duration} min</p>
        <h2 id="dialog-title">${row.type.name}</h2>
        <div class="class-meta">${availability(row)}</div>
        <fieldset class="access"><legend>Modalitate de acces</legend>
          ${option('access', 'auto', 'Alege automat abonamentul', 'Alegem un abonament eligibil pentru clasă.', eligible.length > 0)}
          ${option('access', 'manual', 'Alege manual abonamentul')}
          <div class="eligible" id="eligible-plans" hidden>
            ${eligible.map((plan, index) => option('plan', plan.id, plan.name, plan.total ? `${plan.balance} ședințe rămase` : 'Acces nelimitat', index === 0)).join('') || '<p class="small muted">Nu ai un abonament eligibil pentru această clasă.</p>'}
          </div>
          ${option('access', 'single', 'Ședință punctuală', `${row.type.price} lei`, eligible.length === 0)}
          <p class="access-note" id="payment-note" hidden>Rezervarea se confirmă după plata integrală la recepție.</p>
        </fieldset>
        <p class="form-error" role="alert"></p>
        <button type="submit" class="button primary"><span class="submit-label">${title}</span><span aria-hidden="true">→</span></button>
      </form>`;
    const form = select('#booking-form');
    function updateAccess() {
      const mode = form.elements.access.value;
      select('#eligible-plans').hidden = mode !== 'manual';
      select('#payment-note').hidden = mode !== 'single';
      form.querySelector('.submit-label').textContent = mode === 'single' && flow !== 'join' ? 'Trimite cererea' : title;
      form.querySelector('.form-error').textContent = '';
    }
    form.addEventListener('change', updateAccess);
    updateAccess();
    dialog.showModal();
  }

  function confirmAction(action, id) {
    const row = classes.get(id);
    const title = { cancel: 'Anulezi rezervarea?', decline: 'Refuzi oferta?', withdraw: 'Te retragi de pe listă?' }[action];
    dialogContent.innerHTML = `<div class="dialog-body simple"><h2 id="dialog-title">${title}</h2>
      <p>${row.type.name} · ${dayLabel(row.date)}, ${row.time}</p>
      ${action === 'cancel' ? '<p class="small muted">La anularea cu cel puțin 24 de ore înainte, o ședință consumată revine în pachet.</p>' : ''}
      <form method="dialog" class="actions"><button class="button secondary">Păstrează</button>
        <button class="button primary" type="button" data-action="confirm-${action}" data-id="${id}">Confirmă</button>
      </form>
    </div>`;
    dialog.showModal();
  }

  document.addEventListener('submit', (event) => {
    const form = event.target;
    if (form.id !== 'booking-form') return;
    event.preventDefault();
    const { flow, id } = form.dataset;
    const row = classes.get(id);
    const entry = activeEntry(id);
    const mode = form.elements.access.value;
    const availablePlans = eligiblePlans(row);
    const access = mode === 'single' ? 'single' : mode === 'auto' ? availablePlans[0]?.id
      : availablePlans.find((plan) => plan.id === form.elements.plan?.value)?.id;
    const error = form.querySelector('.form-error');
    if (!access) {
      error.textContent = 'Alege un abonament eligibil sau o ședință punctuală.';
      return;
    }
    if (flow === 'offer' && (!entry || entry.expires <= Date.now())) {
      error.textContent = 'Oferta a expirat. Închide dialogul și verifică lista de așteptare.';
      renderWaitlist();
      return;
    }
    dialog.close();
    if (flow === 'join') {
      entries.unshift({ id, status: 'waiting' });
      announce('Te-ai înscris pe lista de așteptare.');
    } else {
      bookings.unshift({ id, access, status: access === 'single' ? 'pending' : 'confirmed' });
      const plan = plans.find((item) => item.id === access);
      if (plan?.total) plan.balance -= 1;
      if (flow === 'offer' && access !== 'single') entries.splice(entries.indexOf(entry), 1);
      announce(access === 'single' ? 'Cerere trimisă. Achită integral la recepție pentru a confirma locul.' : 'Rezervarea a fost confirmată.');
    }
    renderAll();
    select(flow === 'join' ? '#waitlist-title' : '#reservations-title').focus();
  });

  document.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.hasAttribute('data-today')) {
      day = today;
      week = weekOf(today);
      renderSchedule();
    }
    if (button.dataset.week) {
      week = plus(week, Number(button.dataset.week));
      day = [...classes.values()].find((row) => row.date >= week && row.date <= plus(week, 6))?.date || week;
      renderSchedule();
    }
    if (button.dataset.date) {
      day = button.dataset.date;
      renderSchedule();
      select('#days [aria-pressed="true"]').focus();
    }
    if (button.dataset.view) {
      compact = button.dataset.view === 'list';
      document.querySelectorAll('[data-view]').forEach((item) => item.setAttribute('aria-pressed', String(item === button)));
      select('#classes').classList.toggle('compact', compact);
    }
    const { action, id } = button.dataset;
    if (['book', 'join', 'offer'].includes(action)) openBooking(id, action);
    if (['cancel', 'decline', 'withdraw'].includes(action)) confirmAction(action, id);
    if (action === 'confirm-cancel') {
      const booking = activeBooking(id);
      const row = classes.get(id);
      const plan = plans.find((item) => item.id === booking.access);
      const elapsed = new Date(`${row.date}T${row.time}:00`) - new Date();
      if (plan?.total && booking.status === 'confirmed' && elapsed >= 86400000) plan.balance += 1;
      booking.status = 'cancelled';
      dialog.close();
      renderAll();
      select('#reservations-title').focus();
      announce('Rezervarea a fost anulată.');
    }
    if (action === 'confirm-decline' || action === 'confirm-withdraw') {
      const entry = activeEntry(id);
      if (entry) entry.status = action === 'confirm-decline' ? 'declined' : 'withdrawn';
      const booking = activeBooking(id);
      if (booking?.status === 'pending') booking.status = 'cancelled';
      dialog.close();
      renderAll();
      select('#waitlist-title').focus();
      announce(action === 'confirm-decline' ? 'Ai refuzat oferta.' : 'Te-ai retras de pe listă.');
    }
  });

  const qrButton = select('#generate-qr');
  const countdown = select('#qr-countdown');
  let qrTimer;
  let qrEnds;
  function tickQr() {
    const seconds = Math.max(0, Math.ceil((qrEnds - Date.now()) / 1000));
    countdown.textContent = seconds ? `Valabil încă ${seconds} s` : 'Codul a expirat.';
    if (!seconds) {
      window.clearInterval(qrTimer);
      select('#qr-image').hidden = true;
      select('#qr-placeholder').hidden = false;
      announce('Codul demonstrativ a expirat. Poți genera altul.');
    }
  }

  qrButton.addEventListener('click', () => {
    window.clearInterval(qrTimer);
    qrEnds = Date.now() + 60000;
    qrButton.textContent = 'Regenerează codul QR';
    countdown.hidden = false;
    select('#qr-image').hidden = false;
    select('#qr-placeholder').hidden = true;
    tickQr();
    qrTimer = window.setInterval(tickQr, 250);
    announce('Cod demonstrativ generat, valabil 60 de secunde.');
  });

  function selectNavigation() {
    const active = ['#rezervari', '#asteptare', '#abonamente'].includes(window.location.hash) ? window.location.hash : '#program';
    document.querySelectorAll('.studio-nav a').forEach((link) => {
      if (link.hash === active) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    });
  }

  select('.account-panel a').addEventListener('click', () => { select('.account-menu').open = false; });
  window.addEventListener('hashchange', selectNavigation);
  selectNavigation();
  renderAll();
})();
