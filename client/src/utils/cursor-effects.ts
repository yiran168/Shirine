import { browserStorage } from "./browser-storage";
import { defaultCursorEffect, readCursorEffect, validCursorEffect, type CursorEffect } from "../../../shared/cursor-effect";

export const cursorKey = { guest: "shirine:cursor:guest", admin: "shirine:cursor:admin", site: "shirine:cursor:site-change" };
type Surface = "guest" | "admin";
export type CursorState = "ready" | "paused" | "mouseOnly";

function parse(value?: string | null): CursorEffect | null {
  try {
    const stored = value && JSON.parse(value);
    return validCursorEffect(stored) ? readCursorEffect(stored) : null;
  } catch { return null; }
}

export function siteCursor() {
  return parse(document.getElementById("config-carrier")?.dataset.cursorEffect) ?? defaultCursorEffect();
}

export function cursorPreference(surface: Surface) {
  return parse(browserStorage.getItem(cursorKey[surface]));
}

export function saveCursorPreference(surface: Surface, pref: CursorEffect | null) {
  if (pref) browserStorage.setItem(cursorKey[surface], JSON.stringify(readCursorEffect(pref)));
  else browserStorage.removeItem(cursorKey[surface]);
}

// The server remains authoritative. This message only refreshes open tabs.
export function publishCursorPreference(pref: CursorEffect) {
  browserStorage.setItem(cursorKey.site, JSON.stringify(readCursorEffect(pref)));
  browserStorage.removeItem(cursorKey.site);
}

export function changedSiteCursor(event: StorageEvent) {
  return event.key === cursorKey.site ? parse(event.newValue) : null;
}

export function watchCursorPreferences(surface: Surface, update: (value: CursorEffect | null, site?: CursorEffect) => void) {
  const refresh = () => update(cursorPreference(surface), surface === "guest" ? siteCursor() : undefined);
  function storage(event: StorageEvent) {
    if (event.key === cursorKey[surface] || event.key === null) update(cursorPreference(surface));
    if (surface !== "guest") return;
    const value = changedSiteCursor(event);
    if (!value) return;
    const carrier = document.getElementById("config-carrier");
    if (carrier) carrier.dataset.cursorEffect = JSON.stringify(value);
    update(cursorPreference(surface), value);
  }
  window.addEventListener("storage", storage);
  window.addEventListener("pageshow", refresh);
  if (surface === "guest") document.addEventListener("swup:page:view", refresh);
  refresh();
  return () => {
    window.removeEventListener("storage", storage);
    window.removeEventListener("pageshow", refresh);
    document.removeEventListener("swup:page:view", refresh);
  };
}

export function watchCursorSupport(change: (state: CursorState) => void) {
  const mouse = matchMedia("(any-hover: hover) and (any-pointer: fine)");
  const reduce = matchMedia("(prefers-reduced-motion: reduce), (forced-colors: active), (prefers-contrast: more)");
  const update = () => change(reduce.matches || document.documentElement.classList.contains("motion-reduced")
    ? "paused" : mouse.matches ? "ready" : "mouseOnly");
  const observer = new MutationObserver(update);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  mouse.addEventListener("change", update);
  reduce.addEventListener("change", update);
  update();
  return () => {
    observer.disconnect();
    mouse.removeEventListener("change", update);
    reduce.removeEventListener("change", update);
  };
}

// A frame is scheduled only when the mouse moves. No screen-sized canvas,
// layout reads, network requests or permanent animation loop.
export function showCursorEffect({ enabled, style, intensity }: CursorEffect) {
  if (!enabled) return;
  const glow = style === "theme" || style === "white";
  const ripple = style === "ripple";
  const layer = document.createElement("div");
  layer.setAttribute("aria-hidden", "true");
  layer.className = "cursor-layer";
  layer.dataset.effect = style;
  const amount = intensity / 100;
  const alpha = glow ? (style === "white" ? .24 : .145) : ripple ? .46 : .72;
  layer.style.setProperty("--cursor-alpha", String(alpha * (.18 + .82 * amount)));
  const points = Array.from({ length: glow ? 1 : ripple ? 3 : 6 }, () => document.createElement("i"));
  layer.append(...points);
  let x = 0, y = 0, prevX = 0, prevY = 0, previous = -Infinity, index = 0;
  let frame = 0, idle = 0;
  const animations = new Map<HTMLElement, Animation>();
  const clear = () => {
    cancelAnimationFrame(frame);
    clearTimeout(idle);
    idle = frame = 0;
    previous = -Infinity;
    for (const animation of animations.values()) animation.cancel();
    animations.clear();
    layer.removeAttribute("data-moving");
    layer.remove();
  };
  const fade = () => { idle = 0; layer.removeAttribute("data-moving"); };
  function paint(time: number) {
    frame = 0;
    if (!layer.isConnected) document.body.append(layer);
    if (glow) {
      points[0].style.transform = `translate3d(${x}px,${y}px,0) translate(-50%,-50%)`;
      if (!idle) layer.dataset.moving = "";
      clearTimeout(idle);
      idle = window.setTimeout(fade, 320);
      return;
    }
    const elapsed = time - previous;
    if (elapsed < (ripple ? 190 : 90) || (elapsed < 400 && Math.hypot(x - prevX, y - prevY) < (ripple ? 36 : 14))) return;
    prevX = x; prevY = y; previous = time;
    const point = points[index++ % points.length];
    animations.get(point)?.cancel();
    const direction = index % 2 ? 1 : -1;
    const dx = ripple ? 0 : direction * (8 + (index * 7) % 12);
    const dy = ripple ? 0 : 7 + index * 13 % 19;
    const size = ripple ? 1 : .68 + (index * 3 % 7) * .065;
    const duration = ripple ? 480 : style === "stars" ? 520 : 660;
    const at = (t: number, scale: number) =>
      `translate3d(${x + dx * (1 + t * .55)}px,${y + dy - (ripple ? 0 : 29 * t)}px,0) translate(-50%,-50%) scale(${scale * size}) rotate(${ripple ? 0 : direction * (t * 60 - 15)}deg)`;
    animations.set(point, point.animate([
      { opacity: 0, transform: at(0, .28) },
      { opacity: 1, transform: at(.22, ripple ? .52 : 1), offset: .22 },
      { opacity: 0, transform: at(1, ripple ? 1.16 : .45) },
    ], { duration, easing: "ease-out" }));
  }
  function move(e: PointerEvent) {
    if (e.pointerType !== "mouse" || !e.isPrimary || e.buttons || document.hidden ||
        (e.target instanceof Element && e.target.closest("input,textarea,select,[contenteditable]:not([contenteditable=false]),[role=textbox],video,iframe,dialog,[data-no-cursor]"))) {
      if (frame || layer.isConnected) clear();
      return;
    }
    x = e.clientX; y = e.clientY;
    if (!frame) frame = requestAnimationFrame(paint);
  }
  const events = new AbortController();
  const options = { passive: true, signal: events.signal };
  window.addEventListener("pointermove", move, options);
  for (const type of ["pointerdown", "pointercancel", "keydown", "blur", "pagehide"]) window.addEventListener(type, clear, options);
  for (const type of ["visibilitychange", "swup:visit:start"]) document.addEventListener(type, clear, options);
  document.documentElement.addEventListener("pointerleave", clear, options);
  return () => { events.abort(); clear(); };
}
