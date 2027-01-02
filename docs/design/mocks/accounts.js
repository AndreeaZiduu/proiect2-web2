/* global document, window */
(() => {
  const states = [...document.querySelectorAll('[data-state]')];

  function showState(moveFocus) {
    const name = window.location.hash.slice(1);
    const selected = states.find(panel => panel.dataset.state === name) ?? states[0];
    for (const panel of states) panel.hidden = panel !== selected;
    if (moveFocus) selected?.querySelector('[data-state-title]')?.focus();
    for (const tab of document.querySelectorAll('[data-state-link]')) {
      if (tab.dataset.stateLink === selected?.dataset.state) tab.setAttribute('aria-current', 'location');
      else tab.removeAttribute('aria-current');
    }
  }

  window.addEventListener('hashchange', () => showState(true));
  showState(false);

  for (const opener of document.querySelectorAll('[data-dialog]')) {
    opener.addEventListener('click', () => {
      opener.closest('dialog')?.close();
      document.getElementById(opener.dataset.dialog)?.showModal();
    });
  }

  for (const form of document.querySelectorAll('[data-preview-form]')) {
    form.addEventListener('submit', event => {
      event.preventDefault();
      const button = event.submitter;
      if (button) button.disabled = true;
      if (button) button.setAttribute('aria-busy', 'true');
      const label = button?.textContent;
      if (button) button.textContent = form.dataset.busy ?? 'Se procesează…';

      window.setTimeout(() => {
        if (button) {
          button.disabled = false;
          button.removeAttribute('aria-busy');
          button.textContent = label;
        }
        form.reset();
        form.closest('dialog')?.close();
        if (form.dataset.next?.startsWith('#')) window.location.hash = form.dataset.next;
        else if (form.dataset.next) window.location.href = form.dataset.next;
        if (form.dataset.feedback) {
          const status = document.getElementById(form.dataset.feedback);
          status.textContent = form.dataset.message;
          status.focus();
        }
      }, 300);
    });
  }
})();
