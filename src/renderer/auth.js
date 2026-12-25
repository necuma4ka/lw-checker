(() => {
  "use strict";

  const api = window.lw;
  const form = document.getElementById("loginForm");
  const input = document.getElementById("accessKey");
  const field = document.getElementById("keyField");
  const errorText = document.getElementById("keyErrorText");
  const submitBtn = document.getElementById("submitBtn");
  const submitLabel = document.getElementById("submitLabel");
  const submitIcon = document.getElementById("submitIcon");

  const ICONS = {
    arrow:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 12h14"/><path d="M13 6.5l5.5 5.5-5.5 5.5"/></svg>',
    check:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.8l4.4 4.4L19 7.4"/></svg>',
    spinner: '<span class="spinner" aria-hidden="true"></span>',
  };

  const MESSAGES = {
    empty: "Введите специальный ключ проверяющего.",
    invalid: "Неверный ключ. Проверьте ввод и попробуйте ещё раз.",
    failed: "Не удалось проверить ключ. Попробуйте ещё раз.",
  };

  let busy = false;
  let success = false;

  function clearError() {
    form.classList.remove("is-invalid");
    field.classList.remove("is-shaking");
    input.setAttribute("aria-invalid", "false");
    errorText.textContent = "";
  }

  function showError(message) {
    errorText.textContent = message;
    input.setAttribute("aria-invalid", "true");
    form.classList.add("is-invalid");
    field.classList.remove("is-shaking");
    // Перезапуск анимации встряхивания.
    void field.offsetWidth;
    field.classList.add("is-shaking");
  }

  function setLoading(loading) {
    busy = loading;
    submitBtn.disabled = loading;
    input.readOnly = loading;
    submitBtn.classList.toggle("is-loading", loading);
    if (loading) {
      submitLabel.textContent = "Проверка ключа…";
      submitIcon.innerHTML = ICONS.spinner;
    } else {
      submitLabel.textContent = "Войти в панель";
      submitIcon.innerHTML = ICONS.arrow;
    }
  }

  function setSuccess() {
    success = true;
    submitBtn.classList.remove("is-loading");
    submitBtn.classList.add("is-success");
    submitLabel.textContent = "Ключ принят";
    submitIcon.innerHTML = ICONS.check;
    input.setAttribute("aria-invalid", "false");
    form.classList.remove("is-invalid");
  }

  function resetAfterFailedOpen() {
    success = false;
    busy = false;
    submitBtn.disabled = false;
    submitBtn.classList.remove("is-success", "is-loading");
    input.readOnly = false;
    submitLabel.textContent = "Войти в панель";
    submitIcon.innerHTML = ICONS.arrow;
    showError(MESSAGES.failed);
  }

  input.addEventListener("input", () => {
    if (form.classList.contains("is-invalid")) clearError();
  });

  field.addEventListener("animationend", () => {
    field.classList.remove("is-shaking");
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (busy || success) return;

    const rawKey = input.value.trim();
    if (!rawKey) {
      showError(MESSAGES.empty);
      input.focus();
      return;
    }

    if (!api || typeof api.verifyKey !== "function") {
      showError(MESSAGES.failed);
      return;
    }

    clearError();
    setLoading(true);

    try {
      const result = await api.verifyKey(rawKey);
      if (result && result.ok) {
        setSuccess();
        window.setTimeout(async () => {
          try {
            const opened = await api.openMain();
            if (!opened) resetAfterFailedOpen();
          } catch {
            resetAfterFailedOpen();
          }
        }, 620);
        return;
      }

      setLoading(false);
      showError(MESSAGES.invalid);
      input.focus();
      input.select();
    } catch {
      setLoading(false);
      showError(MESSAGES.failed);
      input.focus();
    }
  });

  // Мягкий фокус после появления окна, чтобы курсор сразу был в поле ключа.
  window.addEventListener("load", () => {
    window.setTimeout(() => {
      if (!success) input.focus({ preventScroll: true });
    }, 240);
  });
})();
