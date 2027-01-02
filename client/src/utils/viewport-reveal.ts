import { prefersReducedMotion } from "./motion";

const section = ":is(.markdown-content, .markdown-content > div)";
const prose = `${section} > :is(p:not([role]),h2,h3,h4,pre,blockquote,table,figure),${section} > :is(ol,ul) > li`;
const rows =
  ".album-gallery__item,.album-section__item,article[id^=comment-],[data-shirine-pop],.overview .tasks > button";
const targets = [
  prose,
  rows,
  "#post-list > :not(script,style)",
  ".sidebar-widget",
  ".overview .totals,.overview .panel,.editions .panel,.album-grid > article,.album-detail__hero",
  ".friend-card,.archive-item,.media-grid > div,.sources > .group,.admin-record-table tbody > tr,.album-grid > div,[data-admin-scroll] > section:not(.editions,.media-panel)",
].join(",");
const exclude =
  "dialog, [inert], [contenteditable], [data-no-motion], .cm-editor, .writing-editor, [data-leaving]";

/** Items in a grid row start together. Long feeds never accumulate a backlog. */
export function rowDelays(tops: number[]) {
  const positions = [...new Set(tops)].sort((a, b) => a - b);
  const rows = new Map<number, number>();
  let last = -Infinity,
    index = -1;
  for (const y of positions) {
    if (y - last > 5) {
      index++;
      last = y;
    }
    rows.set(y, index);
  }
  const step = Math.min(74, 280 / Math.max(1, index));
  return tops.map((y) => Math.round((rows.get(y) ?? 0) * step));
}

/** No invisible initial state. Cards inserted after a swap, unlock or filter use
 * the same observer as server-rendered ones. Never move a focused control. */
export function bindViewportReveal() {
  if (!window.IntersectionObserver || !window.MutationObserver || !Element.prototype.animate) return () => {};
  const seen = new WeakSet<Element>();
  const running = new Map<Element, Animation>();
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  const events = new AbortController();
  const held = new Map<number, Element>();
  const cancel = () => {
    held.clear();
    for (const effect of running.values()) effect.cancel();
    running.clear();
  };
  const intersect = new IntersectionObserver((entries) => {
    const batch = entries.filter(({ target: node, isIntersecting, boundingClientRect: box }) => {
      if (!isIntersecting || !node.isConnected || !box.width || !box.height || seen.has(node)) return false;
      seen.add(node);
      intersect.unobserve(node);
      return (
        box.top >= -8 &&
        !node.closest(exclude) &&
        !pressed(node) &&
        !node.matches(":target,:focus-within") &&
        (!location.hash || !node.querySelector(":target")) &&
        !node.parentElement?.closest(
          "[data-shirine-pop],article[id^=comment-],#post-list > *,.album-section__item",
        )
      );
    });
    if (!batch.length || prefersReducedMotion() || document.hidden) return;
    const delays = rowDelays(batch.map((e) => e.boundingClientRect.top));
    const small = window.innerWidth < 640;
    batch.forEach(({ target: node }, i) => {
      const rise = node.matches(prose);
      const compact = node.matches(rows) || node.matches("tr,.media-grid > div,.sources > .group");
      const effect = node.animate(
        [
          {
            opacity: rise ? 0.45 : 0.32,
            translate: "0 " + (rise ? (small ? 25 : 42) : compact ? 18 : 28) + "px",
            scale: rise || node.tagName === "TR" ? "1" : ".96",
          },
          { opacity: 1, translate: "0 0", scale: "1" },
        ],
        {
          delay: rise ? Math.min(delays[i], 90) : delays[i],
          duration: rise ? 530 : compact ? 480 : 680,
          fill: "backwards",
          easing: rise ? "cubic-bezier(.16,1,.3,1)" : "cubic-bezier(.34,1.32,.64,1)",
        },
      );
      running.set(node, effect);
      effect.onfinish = effect.oncancel = () => {
        running.delete(node);
      };
    });
  });
  const visit = (root: Element, add: boolean) => {
    function track(node: Element) {
      if (!add) {
        intersect.unobserve(node);
        running.get(node)?.cancel();
      } else if (!seen.has(node)) intersect.observe(node);
    }
    if (root.matches(targets)) track(root);
    if (root.childElementCount) root.querySelectorAll(targets).forEach(track);
  };
  const tree = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === "attributes") {
        if (prefersReducedMotion()) cancel();
        continue;
      }
      for (const node of record.removedNodes)
        if (node instanceof HTMLElement && !node.isConnected) visit(node, false);
      for (const node of record.addedNodes)
        if (
          node instanceof HTMLElement &&
          node.isConnected &&
          !node.closest("dialog,.cm-editor,[data-no-motion]")
        )
          visit(node, true);
    }
  });
  tree.observe(document.body, { childList: true, subtree: true });
  tree.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  const options = { signal: events.signal, capture: true, passive: true };
  // A press may land before an entrance has settled. Snapping to the final
  // position on pointerdown can move a summary or button out from under the
  // pointer, making the browser dispatch the click to its parent instead.
  const pressed = (node: Element) => {
    for (const target of held.values()) if (node.contains(target)) return true;
    return false;
  };
  const resume = () => {
    for (const [node, effect] of running) {
      if (!pressed(node) && effect.playState === "paused") effect.play();
    }
  };
  document.addEventListener(
    "pointerdown",
    (event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      held.set(event.pointerId, target);
      for (const [node, effect] of running) if (node.contains(target)) effect.pause();
    },
    options,
  );
  const release = (event: PointerEvent) => {
    if (held.delete(event.pointerId) && running.size) requestAnimationFrame(resume);
  };
  window.addEventListener("pointerup", release, options);
  window.addEventListener("pointercancel", release, options);
  window.addEventListener(
    "blur",
    () => {
      held.clear();
      resume();
    },
    { signal: events.signal },
  );
  document.addEventListener(
    "focusin",
    (event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      for (const [node, effect] of running) {
        if (node.contains(target) && !pressed(node) && effect.playState !== "paused") effect.cancel();
      }
    },
    options,
  );
  reduce.addEventListener("change", cancel, options);
  document.addEventListener("swup:visit:start", cancel, options);
  window.addEventListener("pagehide", cancel, options);
  visit(document.body, true);
  return () => {
    tree.disconnect();
    intersect.disconnect();
    events.abort();
    cancel();
  };
}
