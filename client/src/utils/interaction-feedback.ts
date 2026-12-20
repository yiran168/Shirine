/** Measure only on a real press. No pointer-move listener or extra DOM. */
export function bindPressFeedback() {
  const clear = () => {
    target?.style.removeProperty("--press-x");
    target?.style.removeProperty("--press-y");
    target = null;
  };
  let target: HTMLElement | null = null;
  const press = (event: PointerEvent) => {
    if (!event.isPrimary || event.button !== 0 || !(event.target instanceof Element)) return;
    clear();
    const node = event.target.closest<HTMLElement>("button.m3-state-layer, a.m3-state-layer, label.m3-state-layer");
    if (!node || node.matches(":disabled, [aria-disabled=true], [draggable], [aria-busy=true]")) return;
    const box = node.getBoundingClientRect();
    node.style.setProperty("--press-x", (event.clientX - box.left) + "px");
    node.style.setProperty("--press-y", (event.clientY - box.top) + "px");
    target = node;
  };
  const events = new AbortController();
  const options = { signal: events.signal, capture: true, passive: true };
  document.addEventListener("pointerdown", press, options);
  for (const name of ["pointerup", "pointercancel", "blur", "pagehide"])
    window.addEventListener(name, clear, options);
  return () => { clear(); events.abort(); };
}
