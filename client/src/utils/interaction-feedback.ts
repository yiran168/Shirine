import { bindViewportReveal } from "./viewport-reveal";
import { prefersReducedMotion } from "./motion";

/** One press origin and one bounded release, without extra nodes or a move listener. */
export function bindPressFeedback() {
  const stopReveals = bindViewportReveal();
  let target: HTMLElement | null = null;
  let pointer: number | undefined;
  let timer: number | undefined;
  const clear = () => {
    window.clearTimeout(timer);
    timer = pointer = undefined;
    target?.removeAttribute("data-press");
    target?.style.removeProperty("--press-x");
    target?.style.removeProperty("--press-y");
    target = null;
  };
  const press = (event: PointerEvent) => {
    if (!event.isPrimary || event.button !== 0 || !(event.target instanceof Element)) return;
    clear();
    const node = event.target.closest<HTMLElement>(":is(button,a,label,summary).m3-state-layer");
    if (!node || node.closest(":disabled, [aria-disabled=true], [draggable=true], [aria-busy=true], [inert]") ||
        (node.matches("label") && node.querySelector(":disabled")) || prefersReducedMotion()) return;
    const box = node.getBoundingClientRect();
    if (!box.width || !box.height) return;
    node.style.setProperty("--press-x", (event.clientX - box.left) + "px");
    node.style.setProperty("--press-y", (event.clientY - box.top) + "px");
    node.dataset.press = "down";
    pointer = event.pointerId;
    target = node;
  };
  const release = (event: PointerEvent) => {
    if (!target || event.pointerId !== pointer) return;
    if (event.type !== "pointerup" || !target.isConnected || prefersReducedMotion() ||
        !(event.target instanceof Node && target.contains(event.target))) return clear();
    pointer = undefined;
    target.dataset.press = "release";
    timer = window.setTimeout(clear, 205);
  };
  const events = new AbortController();
  const options = { signal: events.signal, capture: true, passive: true };
  document.addEventListener("pointerdown", press, options);
  window.addEventListener("pointerup", release, options);
  window.addEventListener("pointercancel", release, options);
  document.addEventListener("dragstart", clear, options);
  document.addEventListener("swup:visit:start", clear, options);
  window.addEventListener("blur", clear, { signal: events.signal });
  window.addEventListener("pagehide", clear, options);
  return () => { clear(); events.abort(); stopReveals(); };
}
