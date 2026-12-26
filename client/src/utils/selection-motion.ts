import { prefersReducedMotion } from "./motion";

// Keep text and hit boxes stationary. Only a short highlight travels between
// selections, never across a wrapped row, a hidden panel or an entire list.
export function selectionMotion(root: HTMLElement, _value?: unknown) {
  let previous: HTMLElement | null = null;
  let animation: Animation | undefined;
  let marker: HTMLElement | undefined;
  let destroyed = false;
  const selected = () => root.querySelector<HTMLElement>(
    ':scope > [aria-pressed="true"], :scope > [aria-current="page"], :scope > .selected, :scope > [data-nav-group] > .top-app-bar__nav-link--active',
  );

  function stop() {
    animation?.cancel();
    marker?.remove();
    marker = undefined;
    animation = undefined;
  }

  function sync() {
    if (destroyed) return;
    const next = selected();
    const from = previous;
    previous = next;
    if (from === next) return;
    stop();
    if (!from || !next || !root.contains(from) || !root.animate || prefersReducedMotion()) return;

    const first = from.getBoundingClientRect();
    const last = next.getBoundingClientRect();
    if (!first.width || !last.width) return;
    const dx = first.left + first.width / 2 - last.left - last.width / 2;
    const dy = first.top + first.height / 2 - last.top - last.height / 2;
    const vertical = Math.abs(dy) > Math.abs(dx);
    if (Math.min(Math.abs(dx), Math.abs(dy)) > 3) return;
    const distance = vertical ? dy : dx;
    if (Math.abs(distance) < 2) return;

    const box = root.getBoundingClientRect();
    const line = document.createElement("span");
    marker = line;
    line.setAttribute("aria-hidden", "true");
    line.className = "selection-trace";
    line.style.left = (vertical ? last.left + 4 : last.left + last.width / 2) - box.left + root.scrollLeft - root.clientLeft + "px";
    line.style.top = (vertical ? last.top + last.height / 2 : last.bottom - 2) - box.top + root.scrollTop - root.clientTop + "px";
    if (vertical) line.classList.add("selection-trace--vertical");
    root.append(line);
    // Bound long jumps and let consecutive presses interrupt immediately.
    const travel = Math.sign(distance) * Math.min(Math.abs(distance), vertical ? 95 : 145);
    const axis = vertical ? "Y" : "X";
    animation = line.animate([
      { opacity: 0, transform: `translate${axis}(${travel}px) scale${axis}(.55)` },
      { opacity: .92, transform: `translate${axis}(${travel * .32}px) scale${axis}(1.45)`, offset: .33 },
      { opacity: .85, transform: `translate${axis}(0) scale${axis}(1)`, offset: .72 },
      { opacity: 0, transform: `translate${axis}(0) scale${axis}(.8)` },
    ], { duration: 275, easing: "cubic-bezier(.22,.55,.32,1)" });
    animation.oncancel = animation.onfinish = () => { if (line === marker) stop(); };
  }
  // Svelte updates the parent before it renders its individual buttons.
  const update = () => queueMicrotask(sync);
  update();
  return { update, destroy() { destroyed = true; stop(); } };
}
