// Later account and storage responses can add several screens above the
// selected setting. Keep its position only while the original link has focus.
export function settingsAnchor(panel: HTMLElement) {
  const view = panel.ownerDocument.defaultView;
  const container = panel.parentElement;
  if (!view || !container || !panel.isConnected || view.location.hash !== "#" + panel.id) return;
  panel.scrollIntoView({ block: "start", behavior: "instant" });
  panel.focus({ preventScroll: true });
  const scroller = panel.closest<HTMLElement>("[data-admin-scroll]");
  if (!scroller || !view.ResizeObserver) return;

  const listen = new AbortController();
  const offset = () => panel.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
  const initial = offset();
  // Apply scroll corrections outside ResizeObserver delivery. Scrolling may
  // cause the browser to lay out a previously off-screen section.
  let frame: number | undefined;
  const align = () => {
    frame = undefined;
    if (listen.signal.aborted || !panel.isConnected || panel.ownerDocument.activeElement !== panel) {
      stop();
      return;
    }
    const shift = offset() - initial;
    if (Math.abs(shift) > 1) scroller.scrollBy({ top: shift, behavior: "instant" });
  };
  const observer = new view.ResizeObserver(() => {
    if (frame === undefined && !listen.signal.aborted) frame = view.requestAnimationFrame(align);
  });
  const stop = () => {
    if (frame !== undefined) view.cancelAnimationFrame(frame);
    observer.disconnect();
    listen.abort();
  };
  const options = { once: true, passive: true, signal: listen.signal };
  panel.addEventListener("blur", stop, options);
  for (const event of ["wheel", "touchstart", "pointerdown", "keydown", "hashchange"]) {
    view.addEventListener(event, stop, { ...options, capture: true });
  }
  observer.observe(container);
  return { destroy: stop };
}
