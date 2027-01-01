/* global document, window */
(() => {
  const find = id => document.getElementById(id);
  const links = [...document.querySelectorAll('.reception-nav a')];
  const cards = [...document.querySelectorAll('[data-class]')];
  const dialog = find('dialog');
  const form = find('dialog-form');
  const body = find('dialog-content');
  const submit = find('dialog-submit');
  const demoEmail = 'membru@example.test';
  const pages = {
    orar: ['Orarul recepției', 'Rezervări, participanți și check-in pentru clasele studioului.'],
    membri: ['Membri', 'Identifică membrul înainte de a consulta fișa sau de a înregistra o operațiune.'],
    catalog: ['Catalog comercial', 'Consultă ofertele NOR și produsele academice disponibile.'],
  };
  const classes = {
    active: ['Reformer Pilates grup', 'Check-in disponibil', 'sage', '17:00–17:50'],
    future: ['Reformer Pilates grup', 'Programată', 'warm', '18:00–18:50'],
    cancelled: ['Reformer Pilates individual', 'Anulată', 'rose', '19:00–19:50'],
  };
  const actions = {
    qr: ['Check-in prin QR', 'Înregistrează check-in'],
    book: ['Rezervă pentru membru', 'Identifică membrul'],
    cancel: ['Anulează în numele membrului', 'Identifică membrul'],
    collect: ['Înregistrează încasarea punctuală', 'Identifică membrul'],
    activate: ['Activează un abonament', 'Confirmă plata integrală și activarea'],
    freeze: ['Îngheață abonamentul', 'Simulează înghețarea'],
    conversion: ['Simulează o conversie', 'Calculează diferența'],
    receipt: ['Chitanță demonstrativă', 'Închide'],
  };
  const lookup = '<label class="field-label">E-mailul exact al membrului<input type="email" name="email" autocomplete="off" placeholder="membru@example.test" required></label>';
  let selected = 'active';
  let action;
  let stage;
  let checkedIn = false;
  let futureBooking = true;
  let pending = true;
  let trigger;

  function message(node, text, tone = '') {
    node.textContent = text;
    node.className = 'inline-message ' + tone;
    node.hidden = !text;
  }

  function showPage(focus = false) {
    const hash = window.location.hash.slice(1);
    const page = Object.hasOwn(pages, hash) ? hash : 'orar';
    for (const id of Object.keys(pages)) find(id).hidden = id !== page;
    const [title, copy] = pages[page];
    find('page-title').textContent = title;
    find('page-copy').textContent = copy;
    for (const link of links) {
      if (link.hash === '#' + page) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    }
    if (hash === 'class-detail') window.requestAnimationFrame(() => find(hash).focus());
    else if (focus && hash !== 'main') find('page-title').focus();
  }

  function showClass() {
    const [title, label, tone, timing] = classes[selected];
    const future = selected === 'future';
    const cancelled = selected === 'cancelled';
    find('class-title').textContent = title;
    find('class-status').textContent = label;
    find('class-status').className = 'badge ' + tone;
    find('class-facts').textContent = 'Miercuri, 6 ianuarie · ' + timing + ' · Sala Reformer';
    find('class-operations').hidden = cancelled;
    find('check-in').hidden = selected !== 'active';
    find('book').hidden = !future;
    find('cancel').hidden = !future || !futureBooking;
    find('pending').hidden = !future || !pending;
    const rows = selected === 'active' ? [['R–0128', 'Prezent'], ['R–0142', checkedIn ? 'Prezent' : 'Prezență neconfirmată']]
      : future && futureBooking ? [['R–0148', 'Prezență neconfirmată']] : [];
    find('capacity').textContent = rows.length + ' / 4 locuri';
    find('roster').replaceChildren(...rows.map(([reference, status]) => {
      const row = document.createElement('li');
      const badge = document.createElement('span');
      row.className = 'reception-line';
      badge.className = 'badge ' + (status === 'Prezent' ? 'sage' : 'warm');
      badge.textContent = status;
      row.append('Rezervarea ' + reference, badge);
      return row;
    }));
    if (!rows.length) find('roster').textContent = 'Clasa nu are participanți confirmați.';
  }

  function complete(text) {
    const target = find('membri').hidden ? find('agenda-notice') : find('member-notice');
    dialog.close();
    showClass();
    message(target, text, 'success');
  }

  function setStep(markup, label) {
    body.innerHTML = markup;
    submit.textContent = label;
    message(find('dialog-status'), '');
    body.querySelector('input, select, button')?.focus();
  }

  function open(button) {
    trigger = button;
    action = button.dataset.dialog;
    stage = ['book', 'cancel', 'collect'].includes(action) ? 'lookup' : 'initial';
    find('dialog-title').textContent = actions[action][0];
    find('dialog-context').textContent = find('membri').hidden ?
      classes[selected][0] + ' · ' + classes[selected][3] + ' · Sala Reformer' : 'Membru identificat · ' + demoEmail;
    const initial = {
      qr: '<p>Membrul afișează cardul pe telefon. Pornește camera pentru a citi cardul sau folosește un scaner USB. Cardul expiră după 60 de secunde.</p><label class="field-label">Codul citit la scanare<input name="qr" autocomplete="off" required></label><p class="small muted">În machetă folosește QR-DEMO pentru un cod valid sau QR-EXPIRAT pentru test.</p>',
      book: lookup,
      cancel: lookup,
      collect: lookup,
      activate: '<label class="field-label">Plan<select required><option>Reformer grup · 8 ședințe · NOR</option></select></label><p>Sumă integrală · <strong>500,00 RON</strong></p><label class="choice"><input type="checkbox" required> Am încasat integral suma indicată.</label>',
      freeze: '<label class="field-label">Prima zi de înghețare<input type="date" name="start" value="2027-01-08" required></label><label class="field-label">Prima zi de reluare<input type="date" name="end" value="2027-01-12" required></label><p class="small muted">24 de zile rămase în anul curent. Durata minimă este de 4 zile.</p>',
      conversion: '<label class="field-label">Plan de destinație<select name="direction"><option value="upgrade">Upgrade · pachet de 10 ședințe</option><option value="downgrade">Downgrade · pachet de 4 ședințe</option></select></label>',
      receipt: '<p><strong>500,00 RON</strong> · Încasare confirmată la 28 decembrie 2026.</p><p class="small muted">În aplicație, butonul deschide documentul PDF pentru încasarea confirmată.</p>',
    };
    setStep(initial[action], actions[action][1]);
    dialog.showModal();
    body.querySelector('input, select')?.focus();
  }

  window.addEventListener('hashchange', () => showPage(true));
  document.querySelectorAll('[data-dialog]').forEach(button => button.addEventListener('click', () => open(button)));
  find('dismiss').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => trigger?.focus());
  cards.forEach(card => card.addEventListener('click', () => {
    selected = card.dataset.class;
    cards.forEach(item => item.setAttribute('aria-pressed', String(item === card)));
    message(find('agenda-notice'), '');
    showClass();
    if (window.matchMedia('(max-width: 48rem)').matches) find('class-detail').focus();
  }));
  document.querySelectorAll('[data-day]').forEach(button => button.addEventListener('click', () => {
    const shift = Number(button.dataset.day);
    find('agenda-date').textContent = ['Marți, 5 ianuarie 2027', 'Miercuri, 6 ianuarie 2027', 'Joi, 7 ianuarie 2027'][shift + 1];
    find('class-list').hidden = shift !== 0;
    find('class-detail').hidden = shift !== 0;
    find('agenda-empty').hidden = shift === 0;
  }));
  find('member-lookup').addEventListener('input', () => {
    find('member-record').hidden = true;
    find('member-empty').hidden = false;
    message(find('member-feedback'), '');
  });
  find('member-lookup').addEventListener('submit', event => {
    event.preventDefault();
    const found = new FormData(event.currentTarget).get('email').trim().toLowerCase() === demoEmail;
    find('member-record').hidden = !found;
    find('member-empty').hidden = found;
    message(find('member-feedback'), found ? 'Membrul a fost identificat.' : 'Nu am găsit un membru activ la această adresă.', found ? 'success' : 'error');
  });

  form.addEventListener('submit', event => {
    event.preventDefault();
    const values = new FormData(form);
    const notice = find('dialog-status');
    if (stage === 'lookup') {
      if (values.get('email').trim().toLowerCase() !== demoEmail) {
        message(notice, 'Nu am găsit un membru activ la această adresă.', 'error');
        return;
      }
      stage = 'confirm';
      find('dialog-context').textContent += ' · ' + demoEmail;
      if (action === 'book') setStep('<label class="field-label">Modalitatea de acces<select name="option"><option value="auto">Abonament ales automat</option><option value="manual">Reformer grup · abonament eligibil</option><option value="single">Ședință punctuală · 75,00 RON</option></select></label><p class="small muted">Pentru o cerere punctuală, locul se confirmă după încasarea integrală.</p>', 'Confirmă opțiunea de rezervare');
      if (action === 'cancel') setStep('<p><strong>Rezervarea R–0148 · membru@example.test</strong></p><p>Creditul se restituie când anularea are loc cu cel puțin 24 de ore înainte.</p>', 'Confirmă anularea');
      if (action === 'collect') setStep('<p><strong>Cererea R–0162 · 75,00 RON</strong></p><label class="choice"><input type="checkbox" required> Am încasat integral suma indicată pentru această cerere.</label>', 'Confirmă încasarea');
      return;
    }
    if (action === 'freeze' && stage === 'initial') {
      if (new Date(values.get('end')) - new Date(values.get('start')) < 4 * 86400000) {
        message(notice, 'Alege o perioadă de cel puțin 4 zile consecutive.', 'error');
        return;
      }
      stage = 'confirm';
      setStep('<p>Expirarea recalculată în exemplu · <strong>1 februarie 2027</strong>.</p><p>Rezervarea din 10 ianuarie este afectată.</p><label class="choice"><input type="checkbox" required> Membrul acceptă anularea rezervării afectate.</label>', 'Confirmă înghețarea');
      return;
    }
    if (action === 'conversion' && stage === 'initial') {
      if (values.get('direction') === 'downgrade') {
        message(notice, 'Downgrade-ul necesită confirmarea managerului.', 'error');
        return;
      }
      stage = 'confirm';
      setStep('<p>Diferență de plată · <strong>120,00 RON</strong>.</p><p>Rezervarea din 10 ianuarie se transferă.</p><label class="choice"><input type="checkbox" required> Membrul a acceptat calculul și am încasat integral diferența.</label>', 'Confirmă conversia');
      return;
    }
    if (action === 'qr') {
      if (values.get('qr') !== 'QR-DEMO' || checkedIn) {
        message(notice, checkedIn ? 'Prezența este deja înregistrată.' : 'Cod invalid sau expirat. Cere un card nou.', 'error');
        form.elements.qr.value = '';
        form.elements.qr.focus();
        return;
      }
      checkedIn = true;
    }
    if (action === 'book') futureBooking = values.get('option') !== 'single' || futureBooking;
    if (action === 'book' && values.get('option') === 'single') pending = true;
    if (action === 'cancel') futureBooking = false;
    if (action === 'collect') {
      pending = false;
      futureBooking = true;
    }
    if (action === 'receipt') dialog.close();
    else complete({
      qr: 'Prezența a fost înregistrată.',
      book: values.get('option') === 'single' ? 'Cerere în așteptarea plății integrale.' : 'Rezervarea a fost confirmată.',
      cancel: 'Rezervarea a fost anulată în exemplu.',
      collect: 'Încasare confirmată. Rezervarea și chitanța sunt disponibile.',
      activate: 'Abonament activat în exemplu. Încasarea a fost confirmată.',
      freeze: 'Înghețarea a fost înregistrată în exemplu.',
      conversion: 'Conversia a fost confirmată în exemplu.',
    }[action]);
  });
  showPage();
  showClass();
})();
