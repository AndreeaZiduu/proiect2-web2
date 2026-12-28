/* global document, window */
(() => {
  const query = (selector) => document.querySelector(selector);
  const localDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Bucharest' });
  const localClock = new Intl.DateTimeFormat('ro-RO', { timeZone: 'Europe/Bucharest', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const format = (options) => new Intl.DateTimeFormat('ro-RO', { timeZone: 'UTC', ...options });
  const dateObject = (date) => new Date(date + 'T12:00:00Z');
  const rangeFormat = format({ day: 'numeric', month: 'long', year: 'numeric' });
  const dayFormat = format({ weekday: 'long', day: 'numeric', month: 'long' });
  const today = localDate.format(new Date());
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

  const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (char) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const minute = (time) => {
    const [hour, nextMinute] = time.split(':').map(Number);
    return hour * 60 + nextMinute;
  };
  const time = (value) => `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
  const startOf = (row) => minute(row.time);
  const endOf = (row) => startOf(row) + row.duration;
  const occupied = (row) => row.people.length;
  const services = { group: 'Pilates Reformer de grup', solo: 'Pilates Reformer 1:1' };
  const shortService = { group: 'Reformer grup', solo: 'Reformer 1:1' };
  const price = { group: 75, solo: 140 };
  const rooms = ['Sala 1', 'Sala 2'];
  const instructors = ['Instructor A', 'Instructor B', 'Instructor C'];
  const types = {
    single: 'Clasă unică', recurring: 'Recurentă', exception: 'Excepție', cancelled: 'Anulată', blocked: 'Interval blocat',
  };
  const zones = {
    orar: ['Orarul studioului', 'Planifică orele, sălile și instructorii într-un singur calendar.'],
    membri: ['Membri și abonamente', 'Consultă abonamentele, modificările și expirările.'],
    finante: ['Finanțele studioului', 'Consultă încasările, obligațiile și decontările.'],
    studio: ['Studio și rapoarte', 'Consultă catalogul, remunerația și configurările studioului.'],
  };
  const studioLinks = ['catalog', 'instructori', 'rapoarte', 'setari'];
  const makeClass = (id, offset, clock, duration, service, room, instructor, kind, capacity, count, seriesId = '') => ({
    id, date: plus(today, offset), time: clock, duration, service, room, instructor, kind, capacity, seriesId,
    people: Array.from({ length: count }, (_, index) => ({ email: `membru-${String(index + 1).padStart(2, '0')}@example.test` })),
  });
  const rows = [
    makeClass('previous', -7, '09:00', 55, 'group', 'Sala 1', 'Instructor A', 'recurring', 4, 3, 'morning'),
    makeClass('first', 0, '09:00', 55, 'group', 'Sala 1', 'Instructor A', 'recurring', 4, 3, 'morning'),
    makeClass('mon-pm', 0, '17:00', 55, 'group', 'Sala 2', 'Instructor B', 'single', 4, 2),
    makeClass('featured', 1, '09:00', 60, 'group', 'Sala 1', 'Instructor A', 'recurring', 4, 3, 'weekday'),
    makeClass('parallel', 1, '09:15', 60, 'solo', 'Sala 2', 'Instructor B', 'single', 1, 1),
    makeClass('midday', 1, '12:00', 60, 'group', 'Sala 1', 'Instructor C', 'exception', 4, 2, 'midday'),
    makeClass('evening', 1, '17:30', 60, 'group', 'Sala 2', 'Instructor B', 'single', 4, 4),
    makeClass('wed-am', 2, '08:30', 60, 'solo', 'Sala 2', 'Instructor B', 'single', 1, 0),
    makeClass('wed-pm', 2, '14:15', 60, 'group', 'Sala 1', 'Instructor C', 'cancelled', 4, 0),
    makeClass('thu-am', 3, '10:00', 60, 'group', 'Sala 2', 'Instructor C', 'recurring', 4, 2, 'Thursday'),
    makeClass('thu-pm', 3, '18:00', 60, 'group', 'Sala 1', 'Instructor A', 'single', 4, 1),
    makeClass('fri-am', 4, '09:30', 60, 'group', 'Sala 1', 'Instructor A', 'recurring', 4, 3, 'friday'),
    makeClass('fri-pm', 4, '16:30', 60, 'solo', 'Sala 2', 'Instructor B', 'exception', 1, 1, 'friday-solo'),
    makeClass('sat', 5, '10:00', 60, 'group', 'Sala 2', 'Instructor C', 'single', 4, 2),
    makeClass('sun', 6, '11:00', 60, 'solo', 'Sala 1', 'Instructor B', 'single', 1, 0),
    makeClass('next', 7, '09:00', 55, 'group', 'Sala 1', 'Instructor A', 'recurring', 4, 1, 'morning'),
    makeClass('next-featured', 8, '09:00', 60, 'group', 'Sala 1', 'Instructor A', 'recurring', 4, 0, 'weekday'),
  ];
  rows.push({ id: 'block-demo', date: plus(today, 2), time: '12:00', duration: 120, room: 'Sala 2', instructor: '', kind: 'blocked' });
  rows.find((row) => row.id === 'featured').payment = true;
  const previous = rows.find((row) => row.id === 'previous');
  previous.closed = true;
  previous.people[0].attendance = 'present';

  let week = weekOf(today);
  let currentDay = weekOf(plus(today, 1)) === week ? plus(today, 1) : today;
  let sequence = 1;
  let dialogOpener;
  const dialog = query('#manager-dialog');
  const dialogContent = query('#manager-dialog-content');

  function eventsFor(date) {
    return rows.filter((row) => row.date === date).sort((a, b) => startOf(a) - startOf(b) || endOf(a) - endOf(b));
  }

  function started(row) {
    return row.date < today || (row.date === today && row.time <= localClock.format(new Date()));
  }

  function ended(row) {
    return row.date < today || (row.date === today && time(endOf(row)) <= localClock.format(new Date()));
  }

  function canModify(row) {
    return row.kind !== 'cancelled' && row.kind !== 'blocked' && !started(row);
  }

  function eventName(row) {
    return row.kind === 'blocked' ? 'Interval blocat' : services[row.service];
  }

  function resources(row) {
    return [row.instructor, row.room].filter(Boolean).join(' · ');
  }

  function ariaEvent(row) {
    const occupancy = row.kind === 'blocked' || row.kind === 'cancelled' ? '' : `, ${occupied(row)} din ${row.capacity} confirmate`;
    const status = row.kind === 'blocked' ? '' : `, ${types[row.kind]}`;
    return `${row.time}–${time(endOf(row))}, ${eventName(row)}, ${resources(row)}${status}${occupancy}`;
  }

  function arrange(events) {
    const result = [];
    let cluster = [];
    let ends = [];
    function closeCluster() {
      result.push(...cluster.map((item) => ({ ...item, lanes: ends.length })));
      cluster = [];
      ends = [];
    }
    for (const row of events) {
      const starts = startOf(row);
      if (ends.length && Math.max(...ends) <= starts) closeCluster();
      const reusable = ends.findIndex((end) => end <= starts);
      const lane = reusable < 0 ? ends.length : reusable;
      ends[lane] = endOf(row);
      cluster.push({ row, lane });
    }
    closeCluster();
    return result;
  }

  function weeklyEvent({ row, lane, lanes }, from) {
    const size = row.kind === 'blocked' || row.kind === 'cancelled' ? '' : `${occupied(row)}/${row.capacity}`;
    const label = escape(ariaEvent(row));
    const narrow = lanes > 1;
    const name = row.kind === 'blocked' ? 'Interval blocat' : narrow
      ? (row.service === 'group' ? 'Grup' : '1:1') : shortService[row.service];
    const names = narrow && row.room && row.instructor
      ? row.instructor.split(' ').at(-1) + ' · ' + row.room.replace('Sala ', 'S') : resources(row);
    return `<button type="button" class="schedule-event ${row.kind}" data-action="details" data-id="${row.id}" aria-label="${label}" title="${label}"
      style="--start:${startOf(row) - from};--length:${endOf(row) - startOf(row)};--lane:${lane};--lanes:${lanes}">
      <span class="event-time"><time>${row.time}</time><span>${size}</span></span>
      <strong>${name}</strong>
      <span class="event-meta">${escape(names)}</span></button>`;
  }

  function dailyEvent(row) {
    const size = row.kind === 'blocked' || row.kind === 'cancelled' ? '' : ` · ${occupied(row)} din ${row.capacity} confirmate`;
    return `<button type="button" class="schedule-event ${row.kind}" data-action="details" data-id="${row.id}">
      <time class="agenda-time">${row.time}</time><span class="agenda-event"><strong>${eventName(row)}</strong>
        <span class="event-meta">${escape(resources(row))}</span>
        <span class="event-meta">${types[row.kind]}${size} · ${row.duration} min</span></span></button>`;
  }

  function renderSchedule() {
    const dates = Array.from({ length: 7 }, (_, index) => plus(week, index));
    const weekRows = dates.map(eventsFor);
    const from = Math.floor(Math.min(8 * 60, ...weekRows.flat().map(startOf)) / 60) * 60;
    const through = Math.ceil(Math.max(19 * 60, ...weekRows.flat().map(endOf)) / 60) * 60;
    const hours = Array.from({ length: (through - from) / 60 }, (_, index) => from + 60 * index);
    query('#schedule-range').textContent = rangeFormat.formatRange(dateObject(week), dateObject(plus(week, 6)));
    query('#weekly').innerHTML = '<div class="week-corner">Ora</div>' + dates.map((date, index) =>
      `<div class="week-day" style="grid-column:${index + 2}" ${date === today ? 'aria-current="date"' : ''}>
       <span>${format({ weekday: 'long' }).format(dateObject(date))}</span><b>${dateObject(date).getUTCDate()}</b></div>`).join('')
      + `<div class="hour-labels">${hours.map((hour) => `<time>${time(hour)}</time>`).join('')}</div>`
      + weekRows.map((events, index) => `<div class="week-column ${dates[index] === today ? 'current' : ''}"
        style="grid-column:${index + 2}" role="group" aria-label="${dayLabel(dates[index])}">
        ${arrange(events).map((entry) => weeklyEvent(entry, from)).join('')}</div>`).join('');
    query('#manager-days').innerHTML = dates.map((date, index) => `<button type="button" class="day" data-date="${date}"
      aria-pressed="${date === currentDay}" aria-label="${dayLabel(date)}" ${date === today ? 'aria-current="date"' : ''}>
      <span>${dayShort[index]}</span><b>${dateObject(date).getUTCDate()}</b></button>`).join('');
    query('#agenda-title').textContent = dayLabel(currentDay);
    query('#manager-agenda').innerHTML = eventsFor(currentDay).map(dailyEvent).join('') || '<p class="empty">Nicio clasă sau indisponibilitate în această zi.</p>';
  }

  const control = (label, action, id = '', kind = 'secondary') =>
    `<button type="button" class="button ${kind}" data-action="${action}" data-id="${id}">${label}</button>`;
  const pill = (text, tone = '') => `<span class="badge ${tone}">${text}</span>`;
  function showDialog(markup, opener) {
    if (!dialog.open) dialogOpener = opener;
    dialogContent.innerHTML = markup;
    if (!dialog.open) dialog.showModal();
    else dialog.querySelector('.dialog-close button').focus({ preventScroll: true });
    dialog.scrollTop = 0;
  }

  function summary(title, caption = '', marker = '') {
    return `<div class="manager-dialog-summary">${marker}<h2 id="dialog-title">${title}</h2>${caption ? `<p class="small muted">${caption}</p>` : ''}</div>`;
  }

  function details(row, opener) {
    const marker = pill(types[row.kind], { recurring: 'sage', exception: 'warm', cancelled: 'rose', blocked: 'warm' }[row.kind] || '');
    const caption = `${dayLabel(row.date)} · ${row.time}–${time(endOf(row))} · ${row.duration} min`;
    const layout = summary(eventName(row), caption, marker);
    if (row.kind === 'blocked') {
      showDialog(layout + `<div class="dialog-body"><p><strong>Resursă</strong> · ${escape(resources(row))}</p><p class="inline-message">Intervalul împiedică programarea pe această resursă. Exemplu demonstrativ.</p></div>`, opener);
      return;
    }
    const roster = row.people.length
      ? `<ul class="roster">${row.people.map((person) => `<li>${escape(person.email)}${person.attendance === 'present' ? ` ${pill('Prezent', 'sage')}` : ''}</li>`).join('')}</ul>`
      : '<p class="small muted">Nu sunt participanți confirmați.</p>';
    const edits = canModify(row) ? `<div class="actions">
      ${control('Editează clasa', 'edit', row.id, 'primary')}${row.seriesId ? control('Editează seria', 'series', row.id) : ''}
      ${control('Anulează clasa', 'cancel', row.id, 'danger')}</div>` : '';
    const operational = row.kind === 'cancelled' ? '' : `<div class="actions">
      ${canModify(row) ? control('Rezervă pentru membru', 'reservation', row.id) : ''}
      ${canModify(row) && row.people.length ? control('Anulează o rezervare', 'cancel-booking', row.id) : ''}
      ${row.payment ? control('Cereri de plată', 'payment', row.id) : ''}
      ${control('Prezențe', 'attendance', row.id)}
    </div>`;
    showDialog(layout + `<div class="dialog-body">
      <dl class="manager-detail-grid">
        <div><dt>Instructor</dt><dd>${escape(row.instructor)}</dd></div><div><dt>Sală</dt><dd>${escape(row.room)}</dd></div>
        <div><dt>Capacitate</dt><dd>${row.capacity} locuri</dd></div><div><dt>Ocupare</dt><dd>${occupied(row)} / ${row.capacity} confirmate</dd></div>
      </dl>
      <h3>Participanți confirmați (${occupied(row)})</h3>${roster}
      <p class="small muted">Adrese de e-mail demonstrative, vizibile în lista operațională a clasei.</p>
      ${edits}${operational}
    </div>`, opener);
  }

  function field(label, input, wide = false) {
    const id = 'manager-field-' + input.match(/name="([a-z]+)"/)[1];
    const controlMarkup = input.replace(/^<(input|select)/, (start) => `${start} id="${id}"`);
    return `<div class="field-label ${wide ? 'field-wide' : ''}"><label for="${id}">${label}</label>${controlMarkup}</div>`;
  }
  function options(values, defaultValue) {
    return Object.entries(values).map(([id, label]) => `<option value="${escape(id)}"${id === defaultValue ? ' selected' : ''}>${escape(label)}</option>`).join('');
  }
  const optionsFor = (values, value) => options(Object.fromEntries(values.map((item) => [item, item])), value);
  const numberField = (name, value, max) => `<input type="number" name="${name}" value="${value}" min="1"${max ? ` max="${max}"` : ''} required>`;

  function formDialog(mode, row, opener) {
    const defaultDate = row?.date || (currentDay < today ? today : currentDay);
    const title = { create: 'Adaugă clasă', edit: 'Editează clasa', series: 'Editează seria', room: 'Adaugă sală', block: 'Blochează un interval' }[mode];
    const room = field('Numele sălii', '<input name="name" maxlength="120" required>', true);
    const fields = {
      date: field('Data', `<input type="date" name="date" value="${defaultDate}" required>`),
      time: field('Ora de început', `<input type="time" name="time" value="${row?.time ?? '09:00'}" required>`),
      duration: field('Durata în minute', numberField('duration', row?.duration ?? 50, 1500)),
      capacity: field('Capacitate', numberField('capacity', row?.capacity ?? 4)),
      resource: field('Resursă', `<select name="resource" required>
        ${options(Object.fromEntries([...rooms.map((name) => ['room:' + name, 'Sală · ' + name]),
           ...instructors.map((name) => ['instructor:' + name, name])]))}</select>`, true),
      service: field('Serviciu', `<select name="service">${options(services, row?.service)}</select>`, true),
      room: field('Sală', `<select name="room">${optionsFor(rooms, row?.room)}</select>`),
      instructor: field('Instructor', `<select name="instructor">${optionsFor(instructors, row?.instructor)}</select>`),
    };
    const repeated = mode === 'create' ? `<label class="field-wide"><input name="repeats" type="checkbox"> Repetă săptămânal</label>
      <div class="field-wide" id="repeat-field" hidden>${field('Repetă până la', `<input type="date" name="through" min="${defaultDate}">`)}</div>` : '';
    const content = mode === 'room' ? room
      : mode === 'block' ? fields.resource + fields.date + fields.time + fields.duration
        : fields.service + fields.room + fields.instructor + (mode === 'series' ? '' : fields.date) + fields.time + fields.duration + fields.capacity + repeated;
    showDialog(summary(title, mode === 'series' ? 'Modifică aparițiile viitoare ale seriei. Excepțiile rămân separate.' : '') + `<div class="dialog-body">
      <form class="editorial-form" data-form="${mode}" data-id="${row?.id ?? ''}">${content}
        <p class="inline-message error" data-error role="alert" hidden></p>
        <div class="actions">${row ? control('Înapoi la detalii', 'details', row.id) : control('Renunță', 'close')}
          <button type="submit" class="button primary">${mode === 'block' ? 'Blochează intervalul' : 'Salvează'}</button>
        </div>
      </form></div>`, opener);
  }

  function formError(form, message) {
    const target = form.querySelector('[data-error]');
    target.textContent = message;
    target.hidden = false;
  }

  function proposedClasses(mode, row, values) {
    const common = { service: values.service, room: values.room, instructor: values.instructor, time: values.time,
      duration: Number(values.duration), capacity: Number(values.capacity) };
    if (mode === 'series') {
      return rows.filter((entry) => entry.seriesId === row.seriesId && entry.kind === 'recurring' && canModify(entry))
        .map((entry) => ({ ...entry, ...common }));
    }
    if (mode === 'edit') return [{ ...row, ...common, date: values.date, kind: row.seriesId ? 'exception' : 'single' }];
    const kind = values.repeats ? 'recurring' : 'single';
    const seriesId = values.repeats ? 'serie-' + sequence++ : '';
    const results = [{ ...common, id: 'demo-' + sequence++, people: [], kind, seriesId, date: values.date }];
    if (values.repeats) {
      for (let date = plus(values.date, 7); date <= values.through && results.length < 53; date = plus(date, 7)) {
        results.push({ ...results[0], date, id: 'demo-' + sequence++, people: [] });
      }
    }
    return results;
  }

  function placementConflict(candidates) {
    const existing = rows.filter((entry) => entry.kind !== 'cancelled' && !candidates.some((item) => item.id === entry.id));
    if (candidates.some(started)) return 'Alege un interval viitor.';
    if (candidates.some((item) => item.kind !== 'blocked' && occupied(item) > item.capacity)) {
      return 'Capacitate insuficientă. Păstrează cel puțin numărul rezervărilor confirmate.';
    }
    if (candidates.some((item) => item.people?.length && rows.find((entry) => entry.id === item.id)?.service !== item.service)) {
      return 'Rezervări incompatibile. Serviciul nu poate fi schimbat pentru o clasă cu rezervări confirmate.';
    }
    if (candidates.some((item) => endOf(item) > 24 * 60)) return 'În această previzualizare, intervalele se încadrează într-o zi.';
    if (candidates.some((item) => existing.some((entry) => entry.date === item.date && startOf(item) < endOf(entry) && startOf(entry) < endOf(item)
      && ((item.room && item.room === entry.room) || (item.instructor && item.instructor === entry.instructor))))) {
      return 'Conflict de orar. Sala sau instructorul este deja ocupat în acest interval.';
    }
    return '';
  }

  function savePlacement(form, mode, row, values) {
    if (mode === 'room') {
      const name = values.name.trim();
      if (!name || rooms.includes(name)) { formError(form, 'Introdu un nume de sală distinct.'); return; }
      rooms.push(name);
      finish('Sala a fost adăugată în machetă.');
      return;
    }
    const [resource, name] = (values.resource || '').split(':');
    const proposed = mode === 'block' ? [{
      id: 'blocaj-' + sequence++, kind: 'blocked', date: values.date, time: values.time, duration: Number(values.duration),
      room: resource === 'room' ? name : '', instructor: resource === 'instructor' ? name : '',
    }] : proposedClasses(mode, row, values);
    if (!proposed.length) { formError(form, 'Seria nu are apariții viitoare disponibile pentru editare.'); return; }
    const conflict = placementConflict(proposed);
    if (conflict) { formError(form, conflict); return; }
    proposed.forEach((updated) => {
      const index = rows.findIndex((item) => item.id === updated.id);
      if (index >= 0) rows[index] = updated;
      else rows.push(updated);
    });
    currentDay = proposed[0].date;
    week = weekOf(currentDay);
    finish(mode === 'block' ? 'Intervalul a fost blocat în previzualizare.' : 'Modificările sunt vizibile în calendarul demonstrativ.');
  }

  function finish(message) {
    dialog.close();
    renderSchedule();
    query('#manager-notice').textContent = message;
    query('#schedule-title').tabIndex = -1;
    query('#schedule-title').focus();
  }

  function cancelClass(row, opener) {
    showDialog(summary('Anulezi această clasă?', `${eventName(row)} · ${dayLabel(row.date)}, ${row.time}`) + `<div class="dialog-body">
      <p>Rezervările și ofertele active sunt tratate odată cu anularea clasei.</p>
      <div class="inline-message"><strong>Efecte financiare</strong><p>Creditele active se restituie indiferent de pragul de 24 de ore. O ședință punctuală deja încasată creează o obligație de restituire, achitată separat.</p></div>
      <div class="actions">${control('Păstrează clasa', 'details', row.id)}${control('Confirmă anularea', 'cancel-now', row.id, 'danger')}</div>
    </div>`, opener);
  }

  function operations(mode, row, opener) {
    const heading = { reservation: 'Rezervă pentru membru', payment: 'Cereri de plată', attendance: 'Prezențe', 'cancel-booking': 'Anulează o rezervare' }[mode];
    let body;
    if (mode === 'reservation') {
      body = `<form class="editorial-form" data-form="reservation" data-id="${row.id}">
        ${field('Identificator membru', '<input name="member" value="membru-demo-04" required>', true)}
        ${field('Acces', '<select name="access"><option value="auto">Alege automat abonamentul</option><option value="single">Ședință punctuală</option></select>', true)}
        <p class="inline-message error" data-error hidden role="alert"></p>
        <div class="actions"><button type="submit" class="button primary">Înregistrează rezervarea</button></div></form>`;
    } else if (mode === 'cancel-booking') {
      body = `<form class="editorial-form" data-form="cancel-booking" data-id="${row.id}">
        ${field('Rezervare confirmată', `<select name="person">${optionsFor(row.people.map((person) => person.email))}</select>`, true)}
        <p class="inline-message">Creditul se restituie când anularea are loc cu cel puțin 24 de ore înainte.</p>
        <div class="actions"><button type="submit" class="button danger">Confirmă anularea</button></div>
      </form>`;
    } else if (mode === 'payment') {
      body = `<p class="inline-message">Ședință punctuală · ${price[row.service]} lei · membru demo 04. Confirmă numai după încasarea integrală.</p>
      <div class="actions">${control('Confirmă încasarea demonstrativă', 'payment-now', row.id, 'primary')}</div>`;
    } else {
      const now = minute(localClock.format(new Date()));
      const inWindow = row.date === today && now >= startOf(row) - 15 && now <= startOf(row) + 10;
      const people = optionsFor(row.people.map((person) => person.email));
      const corrections = row.closed && row.people.length ? `<form class="editorial-form" data-form="correction" data-id="${row.id}">
        ${field('Rezervare confirmată', `<select name="person">${people}</select>`, true)}
        ${field('Stare corectată', '<select name="status"><option value="present">Prezent</option><option value="absent">Neprezentat</option></select>', true)}
        ${field('Motiv', '<input name="reason" required>', true)}
        <div class="actions"><button type="submit" class="button secondary">Corectează prezența</button></div>
      </form>` : '';
      const checkIn = !row.closed && inWindow && row.people.length ? `<form class="editorial-form" data-form="check-in" data-id="${row.id}">
        ${field('Rezervare demonstrativă', `<select name="person">${people}</select>`, true)}
        <div class="actions"><button type="submit" class="button secondary">Simulează check-in</button></div>
      </form>` : '';
      body = `<p class="small muted">La recepție, codul membrului se verifică între 15 minute înainte și 10 minute după începerea clasei.</p>
        <ul class="roster">${row.people.map((person) => `<li>${escape(person.email)} · ${person.attendance === 'present' ? 'Prezent' : row.closed ? 'Neprezentat' : 'Prezență neînregistrată'}</li>`).join('')}</ul>
        ${row.closed ? pill('Prezențe închise', 'sage') : ended(row) ? control('Închide prezențele', 'attendance-now', row.id, 'primary') : pill('Închiderea este disponibilă după clasă', 'warm')}
        ${corrections}${checkIn}`;
    }
    showDialog(summary(heading, eventName(row)) + `<div class="dialog-body">${body}${control('Înapoi la detalii', 'details', row.id)}</div>`, opener);
  }

  const areaViews = {
    activate: ['Activare abonament', '<p>Reformer de grup · 10 ședințe · 620,00 lei.</p><p class="inline-message">Exemplu de confirmare a încasării integrale înainte de activare.</p>'],
    freeze: ['Simulare de înghețare', '<p>Perioadă demonstrativă 8–14 ianuarie 2027, inclusiv.</p><p class="inline-message">Expirarea estimată se mută de la 28 ianuarie la 4 februarie. O rezervare afectată necesită acceptarea explicită a anulării.</p>'],
    conversion: ['Simulare de conversie', '<p>Reformer de grup · 10 ședințe → Reformer Unlimited.</p><p class="inline-message">Rezumat pro-rata, diferență de plată și rezervări de transferat sau de anulat înainte de confirmare.</p>'],
    receipt: ['Chitanță demonstrativă', '<p>Încasare abonament · 620,00 lei.</p><p class="inline-message">Exemplu de document academic.</p>'],
    settlement: ['Decontare demonstrativă', '<p>Sensul plății: studio → membru. Rest de restituit 75,00 lei.</p><p class="inline-message">Exemplu de plată parțială de 30,00 lei. Sold rămas 45,00 lei.</p>'],
    pay: ['Tarif datat și raport lunar', '<p>Instructor A · din 1 decembrie 2026 · plată per participant.</p><p class="inline-message">Exemplu demonstrativ: 25,00 lei per participant × 3 prezențe = 75,00 lei pentru clasă.</p>'],
    settings: ['Politica de consum', '<p>Se aplică între produsele eligibile la momentul clasei.</p><p class="inline-message">În exemplu, abonamentele Unlimited au prioritate. Membrii pot avea mai multe abonamente active simultan.</p>'],
  };

  function navigate() {
    const hash = window.location.hash.slice(1);
    const zone = studioLinks.includes(hash) ? 'studio' : Object.hasOwn(zones, hash) ? hash : 'orar';
    const [title, copy] = zones[zone];
    query('#page-title').textContent = title;
    query('#page-copy').textContent = copy;
    document.querySelectorAll('.manager-page').forEach((section) => { section.hidden = section.id !== zone; });
    document.querySelectorAll('.studio-nav a').forEach((link) => {
      if (link.hash === '#' + zone) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    });
    if (studioLinks.includes(hash)) query('#' + hash).scrollIntoView();
    else if (hash) window.scrollTo(0, 0);
  }

  document.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.hasAttribute('data-today')) {
      currentDay = today;
      week = weekOf(today);
      renderSchedule();
    }
    if (button.dataset.week) {
      week = plus(week, Number(button.dataset.week));
      currentDay = week;
      renderSchedule();
    }
    if (button.dataset.date) {
      currentDay = button.dataset.date;
      renderSchedule();
      query('#manager-days [aria-pressed=true]').focus();
    }
    if (button.dataset.area && areaViews[button.dataset.area]) {
      const [title, body] = areaViews[button.dataset.area];
      showDialog(summary(title, 'Exemplu demonstrativ') + `<div class="dialog-body">${body}${control('Închide', 'close')}</div>`, button);
    }
    const { action, id } = button.dataset;
    const row = rows.find((item) => item.id === id);
    if (action === 'details') details(row, button);
    if (action === 'close') dialog.close();
    if (['create', 'edit', 'series', 'room', 'block'].includes(action)) {
      const menu = button.closest('.manager-options');
      if (menu) menu.open = false;
      formDialog(action, row, menu?.querySelector('summary') ?? button);
    }
    if (action === 'cancel') cancelClass(row, button);
    if (action === 'cancel-now') {
      row.kind = 'cancelled';
      row.people = [];
      row.payment = false;
      finish('Clasa a fost anulată în previzualizare.');
    }
    if (['reservation', 'cancel-booking', 'payment', 'attendance'].includes(action)) operations(action, row, button);
    if (action === 'payment-now') {
      if (occupied(row) >= row.capacity) {
        dialogContent.insertAdjacentHTML('beforeend', '<p class="inline-message error" role="alert">Capacitate completă. Încasarea nu poate confirma locul.</p>');
      } else {
        row.payment = false;
        row.people.push({ email: 'membru-04@example.test' });
        renderSchedule();
        details(row, button);
      }
    }
    if (action === 'attendance-now') {
      row.closed = true;
      operations('attendance', row, button);
    }
  });

  document.addEventListener('submit', (event) => {
    const form = event.target;
    if (form.id === 'member-lookup') {
      event.preventDefault();
      const known = form.elements.member.value.trim() === 'membru-demo-01';
      query('#member-profile').hidden = !known;
      const previous = form.querySelector('[role=status]');
      if (previous) previous.remove();
      form.insertAdjacentHTML('beforeend', `<p class="inline-message" role="status">${known ? 'Fișa demonstrativă este afișată.' : 'În machetă este disponibilă fișa membru-demo-01.'}</p>`);
      return;
    }
    const mode = form.dataset.form;
    if (!mode) return;
    event.preventDefault();
    const row = rows.find((item) => item.id === form.dataset.id);
    const values = Object.fromEntries(new window.FormData(form));
    if (mode === 'correction' || mode === 'check-in') {
      const person = row.people.find((item) => item.email === values.person);
      if (person && (mode === 'check-in' || (row.closed && values.reason.trim()))) {
        person.attendance = mode === 'check-in' ? 'present' : values.status;
        operations('attendance', row);
        query('#manager-notice').textContent = 'Prezența demonstrativă a fost actualizată.';
      }
      return;
    }
    if (mode === 'cancel-booking') {
      row.people = row.people.filter((person) => person.email !== values.person);
      renderSchedule();
      details(row);
      return;
    }
    if (mode === 'reservation') {
      if (occupied(row) >= row.capacity) { formError(form, 'Capacitate completă. Nu mai sunt locuri disponibile.'); return; }
      if (values.member.trim() !== 'membru-demo-04') { formError(form, 'În machetă folosește membru-demo-04.'); return; }
      if (row.payment) { formError(form, 'Membrul are deja o cerere în așteptarea plății.'); return; }
      if (row.people.some((person) => person.email === 'membru-04@example.test')) { formError(form, 'Membrul are deja un loc confirmat.'); return; }
      if (values.access === 'single') row.payment = true;
      else row.people.push({ email: 'membru-04@example.test' });
      renderSchedule();
      details(row);
      return;
    }
    savePlacement(form, mode, row, values);
  });

  document.addEventListener('change', (event) => {
    if (event.target.name === 'repeats') {
      const through = query('#repeat-field');
      through.hidden = !event.target.checked;
      through.querySelector('input').required = event.target.checked;
    }
    if (event.target.id === 'expiry-window') query('#later-expiry').hidden = Number(event.target.value) < 18;
  });

  dialog.addEventListener('close', () => { if (dialogOpener?.isConnected) dialogOpener.focus(); });
  window.addEventListener('hashchange', navigate);
  renderSchedule();
  navigate();
})();
