(() => {
  const api = window.lw;
  if (!api) return;

  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-win]");
    if (!button) return;

    switch (button.dataset.win) {
      case "minimize":
        api.windowMinimize();
        break;
      case "maximize":
        api.windowToggleMaximize();
        break;
      case "close":
        api.windowClose();
        break;
      default:
        break;
    }
  });

  if (typeof api.onMaximizedChange === "function") {
    api.onMaximizedChange((isMaximized) => {
      document.documentElement.classList.toggle("is-maximized", Boolean(isMaximized));
    });
  }
})();
