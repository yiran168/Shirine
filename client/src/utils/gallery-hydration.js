// Keep only the last action on its original control while scripts load.
// Never replay arbitrary links, forms, or purchases.
(() => {
  if (window.__shirineGalleryHydration) return;
  window.__shirineGalleryHydration = true;
  const selector = 'button.album-gallery__item, button.moment-card__tile, button[data-reading-intent="save"], button[data-reading-intent="follow"]';
  let cancel;
  function waitForControl(event, control, island, ready) {
    event.preventDefault();
    event.stopPropagation();
    const controller = new AbortController();
    const options = { signal: controller.signal, capture: true };
    const clear = () => {
      controller.abort();
      clearTimeout(timer);
      control.removeAttribute("aria-busy");
      cancel = undefined;
    };
    const timer = setTimeout(clear, 30000);
    cancel = clear;
    control.setAttribute("aria-busy", "true");
    island.addEventListener("astro:hydrate", e => {
      if (e.target !== island) return;
      clear();
      if (control.isConnected && island.contains(control) && !island.hasAttribute("ssr") &&
          !document.hidden) ready();
    }, options);
    island.addEventListener("astro:hydration-error", clear, options);
    for (const type of ["input", "swup:visit:start", "swup:content:replace", "visibilitychange"]) {
      document.addEventListener(type, clear, options);
    }
    document.addEventListener("keydown", e => {
      if (e.key === "Escape" || e.key === "Tab") clear();
    }, options);
    window.addEventListener("pagehide", clear, options);
  }
  document.addEventListener("click", event => {
    cancel?.();
    if (event.defaultPrevented || event.button !== 0) return;
    const button = event.target?.closest?.(selector);
    const island = button?.closest("astro-island[ssr]");
    if (!island || button.disabled) return;
    const pressed = button.getAttribute("aria-pressed");
    waitForControl(event, button, island, () => {
      if (button.matches(selector) && button.getAttribute("aria-pressed") === pressed &&
          !button.disabled) button.click();
    });
  }, true);
  document.addEventListener("submit", event => {
    const form = event.target;
    if (event.defaultPrevented || !form?.matches?.("form[data-unlock-password]")) return;
    const island = form.closest("astro-island[ssr]");
    if (!island) return;
    cancel?.();
    // Signal only the original unlock component. Never read a password here.
    waitForControl(event, form, island, () => form.dispatchEvent(new Event("shirine:verify")));
  }, true);
})();
