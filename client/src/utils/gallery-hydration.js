// The first click can arrive while a server-rendered gallery is still waiting
// for its JS. Record only that button, never a URL or an arbitrary DOM action.
(() => {
  if (window.__shirineGalleryHydration) return;
  window.__shirineGalleryHydration = true;
  const selector = "button.album-gallery__item, button.moment-card__tile";
  let cancel;
  document.addEventListener("click", event => {
    cancel?.();
    if (event.defaultPrevented || event.button !== 0) return;
    const button = event.target?.closest?.(selector);
    const island = button?.closest("astro-island[ssr]");
    if (!island || button.disabled) return;

    // Do not let this very click also reach a component mid-hydration.
    event.preventDefault();
    event.stopPropagation();
    const controller = new AbortController();
    const options = { signal: controller.signal, capture: true };
    const clear = () => {
      controller.abort();
      clearTimeout(timer);
      button.removeAttribute("aria-busy");
      cancel = undefined;
    };
    const timer = setTimeout(clear, 30000);
    cancel = clear;
    button.setAttribute("aria-busy", "true");
    island.addEventListener("astro:hydrate", e => {
      if (e.target !== island) return;
      clear();
      if (button.isConnected && island.contains(button) && !island.hasAttribute("ssr") &&
          button.matches(selector) && !button.disabled && !document.hidden) button.click();
    }, options);
    island.addEventListener("astro:hydration-error", clear, options);
    for (const type of ["swup:visit:start", "swup:content:replace", "visibilitychange"]) {
      document.addEventListener(type, clear, options);
    }
    document.addEventListener("keydown", e => {
      if (e.key === "Escape" || e.key === "Tab") clear();
    }, options);
    window.addEventListener("pagehide", clear, options);
  }, true);
})();
