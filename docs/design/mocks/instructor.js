/* global document, window */
(() => {
  const find = id => document.getElementById(id);
  const links = [...document.querySelectorAll('.instructor-nav a')];
  const cards = [...document.querySelectorAll('[data-class]')];
  const dialog = find('close-dialog');
  const normalReport = [...find('report-detail').children].map(line => line.cloneNode(true));
  const finishedRows = [
    ['Ana Exemplu', 'Prezent', 'sage'],
    ['Mara Exemplu', 'Prezent', 'sage'],
    ['Sofia Exemplu', 'Prezență neconfirmată', 'warm'],
  ];
  const classes = {
    finished: ['Terminată', 'warm', 'Miercuri, 6 ianuarie · 17:00–17:50', '4 locuri'],
    running: ['În desfășurare', 'sage', 'Miercuri, 6 ianuarie · 18:00–18:50', '4 locuri'],
    planned: ['Programată', '', 'Miercuri, 6 ianuarie · 19:00–19:50', '1 loc'],
    cancelled: ['Anulată', 'rose', 'Joi, 7 ianuarie · 09:00–09:50', '4 locuri'],
  };
  let selected = 'finished';
  let closed = false;
  let week = 'today';

  function element(tag, value, className = '') {
    const node = document.createElement(tag);
    node.textContent = value;
    node.className = className;
    return node;
  }

  function showState(target, text, retry) {
    const message = element('p', text, retry ? 'inline-message error' : 'small muted');
    message.setAttribute('role', retry ? 'alert' : 'status');
    target.replaceChildren(message);
    if (retry) {
      const button = element('button', 'Încearcă din nou', 'button secondary');
      button.type = 'button';
      button.addEventListener('click', retry);
      target.append(button);
    }
  }

  function showPage(focus = false) {
    const report = window.location.hash === '#remuneratie';
    find('clase').hidden = report;
    find('remuneratie').hidden = !report;
    find('page-title').textContent = report ? 'Remunerația mea' : 'Clasele mele';
    find('page-description').textContent = report
      ? 'Consultă sumele calculate pentru clasele tale.'
      : 'Consultă programul și închide prezențele după terminarea clasei.';
    for (const link of links) {
      if ((link.hash === '#remuneratie') === report) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    }
    if (window.location.hash === '#class-detail') {
      window.requestAnimationFrame(() => find('class-detail').focus());
    } else if (focus) {
      find('page-title').focus();
    }
  }

  function showClass() {
    const scenario = find('preview-state').value;
    const [label, tone, timing, capacity] = classes[selected];
    const isClosed = selected === 'finished' && closed;
    const isReady = selected === 'finished' && !closed;
    const loading = scenario === 'roster-loading';
    const failed = scenario === 'roster-error';
    find('class-title').textContent = 'Reformer Pilates ' + (selected === 'planned' ? 'individual' : 'grup');
    find('class-badge').className = 'badge ' + (isClosed ? 'sage' : tone);
    find('class-badge').textContent = isClosed ? 'Prezențe închise' : label;
    find('class-time').textContent = timing;
    find('class-facts').textContent = 'Sala Reformer · ' + capacity;
    find('class-content').hidden = selected === 'cancelled';
    find('request-close').hidden = !isReady || loading || failed;
    const roster = find('class-roster');
    roster.replaceChildren();
    roster.setAttribute('aria-busy', String(loading));
    const note = find('attendance-note');
    note.className = 'small muted';

    const messages = {
      cancelled: 'Clasa a fost anulată.',
      planned: 'Închiderea este disponibilă după terminarea clasei.',
      running: 'Actualizează lista pentru a vedea prezențele înregistrate.',
      finished: isClosed ? 'Prezențele au fost închise la 17:54. 2 prezenți · 1 neprezentare.'
        : 'Clasa s-a terminat. Verifică prezențele înainte de închidere.',
    };
    note.textContent = messages[selected];
    if (scenario === 'close-error') {
      note.className = 'inline-message error';
      note.textContent = 'Prezențele nu au putut fi închise. Actualizează lista și încearcă din nou.';
    }

    if (loading || failed || scenario === 'roster-empty') {
      const item = document.createElement('li');
      showState(item, loading ? 'Se încarcă participanții…' : failed
        ? 'Participanții nu au putut fi încărcați.' : 'Clasa nu are participanți confirmați.',
      failed ? resetScenario : undefined);
      roster.append(item);
      return;
    }
    const rows = selected === 'planned' ? [] : finishedRows;
    if (!rows.length) roster.append(element('li', 'Clasa nu are participanți confirmați.', 'small muted'));
    for (const [index, [name, status, badge]] of rows.entries()) {
      const item = document.createElement('li');
      const noShow = isClosed && status === 'Prezență neconfirmată';
      const label = scenario === 'roster-missing-name' && index === rows.length - 1
        ? 'Nume indisponibil'
        : name;
      item.append(element('span', label),
        element('span', noShow ? 'Neprezentat' : status, 'badge ' + (noShow ? 'rose' : badge)));
      roster.append(item);
    }
  }

  function showAgenda() {
    const scenario = find('preview-state').value;
    const isLoading = scenario === 'classes-loading';
    const isError = scenario === 'classes-error';
    const isEmpty = scenario === 'classes-empty' || week !== 'today';
    const noAgenda = isLoading || isError || isEmpty;
    find('agenda').hidden = noAgenda;
    find('class-detail').hidden = noAgenda;
    find('agenda-state').hidden = !noAgenda;
    find('week-label').textContent = { previous: '28 decembrie – 3 ianuarie', today: '4–10 ianuarie 2027', next: '11–17 ianuarie 2027' }[week];
    if (noAgenda) {
      showState(find('agenda-state'), isLoading ? 'Se încarcă programul…'
        : isError ? 'Programul nu a putut fi încărcat.' : 'Nu ai clase programate în această săptămână.',
      isError ? resetScenario : undefined);
    } else {
      showClass();
    }
  }

  function showReport() {
    const scenario = find('preview-state').value;
    const detail = find('report-detail');
    const summary = find('report-summary');
    const empty = scenario === 'report-empty' || find('report-month').value !== '2026-12';
    const reportState = {
      'report-loading': 'Se încarcă raportul…',
      'report-error': 'Raportul nu a putut fi încărcat.',
      'report-rate': 'Tariful aplicabil acestei clase nu este configurat.',
      'report-full-time': 'Clasă încadrată la normă întreagă. Remunerația se evidențiază separat.',
    };
    if (empty || reportState[scenario]) {
      const special = ['report-rate', 'report-full-time'].includes(scenario);
      summary.hidden = !special;
      if (special) summary.replaceChildren(
        element('p', 'Remunerație calculată', 'small muted'),
        element('p', 'Total indisponibil', 'time'));
      showState(detail, reportState[scenario] ?? 'Nu există clase închise sau anulate în raportul acestei luni.',
        scenario === 'report-error' ? resetScenario : undefined);
      return;
    }
    summary.hidden = false;
    summary.replaceChildren(element('p', 'Remunerație calculată', 'small muted'),
      element('p', '147,50 RON', 'time'),
      element('p', '3 clase în raport · Date demonstrative', 'small muted'));
    detail.replaceChildren(...normalReport.map(line => line.cloneNode(true)));
  }

  function resetScenario() {
    find('preview-state').value = 'normal';
    showAgenda();
    showReport();
  }

  window.addEventListener('hashchange', () => showPage(true));
  cards.forEach(card => card.addEventListener('click', () => {
    selected = card.dataset.class;
    cards.forEach(item => item.setAttribute('aria-pressed', String(item === card)));
    showClass();
    if (window.matchMedia('(max-width: 48rem)').matches) find('class-detail').focus();
  }));
  document.querySelectorAll('[data-week]').forEach(button => button.addEventListener('click', () => {
    week = button.dataset.week;
    showAgenda();
  }));
  find('refresh-roster').addEventListener('click', resetScenario);
  find('request-close').addEventListener('click', () => {
    dialog.returnValue = '';
    dialog.showModal();
  });
  dialog.addEventListener('close', () => {
    if (dialog.returnValue !== 'close' || find('preview-state').value === 'close-error') return;
    closed = true;
    showClass();
    cards[0].querySelector('.badge').textContent = 'Prezențe închise';
    cards[0].querySelector('.badge').className = 'badge sage';
    find('class-detail').focus();
  });
  find('report-month').addEventListener('change', showReport);
  find('preview-state').addEventListener('change', event => {
    const next = event.target.value;
    if (next !== 'normal') window.location.hash = next.startsWith('report-') ? '#remuneratie' : '#clase';
    if (next.startsWith('report-')) find('report-month').value = '2026-12';
    showAgenda();
    showReport();
  });
  showPage();
  showAgenda();
  showReport();
})();
