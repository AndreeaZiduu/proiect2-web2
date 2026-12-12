/* global document, window */
(() => {
  const storageKey = "ama-pilates-mock-theme";
  const root = document.documentElement;
  const themeButton = document.querySelector("[data-theme-toggle]");
  const themeLabel = document.querySelector("[data-theme-label]");
  const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");

  let savedTheme = null;
  try {
    const stored = window.localStorage.getItem(storageKey);
    if (stored === "light" || stored === "dark") savedTheme = stored;
  } catch {
    // The system preference remains available when browser storage is blocked.
  }

  let hasSavedTheme = savedTheme !== null;
  const applyTheme = (theme) => {
    root.dataset.theme = theme;
    root.style.colorScheme = theme;
    themeLabel.textContent = theme === "dark" ? "Dark" : "Light";
    themeButton.setAttribute("aria-pressed", String(theme === "dark"));
    themeButton.setAttribute("aria-label", `Schimbă tema. Tema actuală: ${theme === "dark" ? "Dark" : "Light"}.`);
  };

  applyTheme(savedTheme || (systemTheme.matches ? "dark" : "light"));
  themeButton.addEventListener("click", () => {
    hasSavedTheme = true;
    const nextTheme = root.dataset.theme === "dark" ? "light" : "dark";
    applyTheme(nextTheme);
    try {
      window.localStorage.setItem(storageKey, nextTheme);
    } catch {
      // The toggle still works for this page when browser storage is blocked.
    }
  });

  systemTheme.addEventListener("change", (event) => {
    if (!hasSavedTheme) applyTheme(event.matches ? "dark" : "light");
  });

  window.addEventListener("storage", (event) => {
    if (event.key === storageKey && (event.newValue === "light" || event.newValue === "dark")) {
      hasSavedTheme = true;
      applyTheme(event.newValue);
    }
  });

  const password = document.querySelector("#password");
  const passwordButton = document.querySelector("[data-password-toggle]");
  if (password && passwordButton) {
    passwordButton.addEventListener("click", () => {
      const visible = password.type === "password";
      password.type = visible ? "text" : "password";
      passwordButton.textContent = visible ? "Ascunde" : "Arată";
      passwordButton.setAttribute("aria-label", visible ? "Ascunde parola" : "Afișează parola");
    });
  }

  const loginStatus = document.querySelector("#login-status");
  const loginForm = document.querySelector("[data-login-form]");
  if (loginForm && loginStatus) {
    loginForm.addEventListener("submit", (event) => {
      event.preventDefault();
      loginStatus.textContent = "Mock-up local: formularul nu trimite date.";
    });
    document.querySelectorAll("[data-email-help]").forEach((button) => {
      button.addEventListener("click", () => {
        loginStatus.textContent = "Recuperarea prin e-mail depinde de confirmarea serviciului.";
      });
    });
  }

  const roleStatus = document.querySelector("#role-status");
  const roleCards = document.querySelectorAll("[data-role]");
  roleCards.forEach((button) => {
    button.addEventListener("click", () => {
      roleCards.forEach((card) => card.setAttribute("aria-pressed", String(card === button)));
      roleStatus.textContent = `Rol selectat în această previzualizare: ${button.dataset.role}.`;
    });
  });

  const retryButton = document.querySelector("[data-role-retry]");
  if (retryButton && roleStatus) {
    retryButton.addEventListener("click", () => {
      roleStatus.textContent = "Mock-up local: reîncercarea nu apelează un serviciu.";
    });
  }
})();
