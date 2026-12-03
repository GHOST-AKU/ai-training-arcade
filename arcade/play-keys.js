(function bindCabinetKeys() {
  const root = document.querySelector("main:not([hidden])");
  if (!root) return;
  function enabled(selector) {
    const control = root.querySelector(selector);
    return control && !control.disabled && !control.hidden ? control : null;
  }
  document.addEventListener("keydown", (event) => {
    if (
      event.defaultPrevented ||
      event.repeat ||
      event.isComposing ||
      event.ctrlKey ||
      event.altKey ||
      event.metaKey ||
      event.shiftKey ||
      document.body.classList.contains("modal-open")
    )
      return;
    if (event.target.closest("input,select,textarea,[contenteditable=true]")) return;
    if (event.key === "Escape") {
      document.querySelector(".brand-lockup")?.click();
      return;
    }
    let action;
    if (event.code === "Space") {
      if (event.target.closest("a,button,summary")) return;
      action = enabled("#advanceRound") || enabled("#commitTurn") || enabled("#stepBtn");
    } else if (event.key.toLowerCase() === "z") {
      action = enabled("#rewindTurn") || enabled("#undoBtn");
    }
    if (action) {
      event.preventDefault();
      action.click();
    }
  });
})();
