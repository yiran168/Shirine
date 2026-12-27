import { reading } from "../stores/reading.svelte";
import { authStore } from "../stores/auth";
import { browserStorage } from "./browser-storage";

const preferences = (uid: number) => "shirine:reading:disabled:" + uid;
export function progressEnabled(uid: number) {
  return !browserStorage.getItem(preferences(uid));
}
export function rememberProgress(uid: number, enabled: boolean) {
  if (enabled) browserStorage.removeItem(preferences(uid));
  else browserStorage.setItem(preferences(uid), "1");
  window.dispatchEvent(new CustomEvent("shirine:reading-preference", { detail: uid }));
}

export function resumeReading(body: HTMLElement, percent: number) {
  const box = body.getBoundingClientRect();
  const top = window.scrollY + box.top + (Math.max(0, box.height - innerHeight * 0.65) * percent) / 100 - 96;
  window.scrollTo({
    top: Math.max(0, top),
    behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
  });
}

// Track scroll inside the text, ignoring the banner, replies and footer.
// A page left at its initial position must not erase a previous session.
export function trackReading(uid: number, id: number, body: HTMLElement, position: number) {
  let timer = 0,
    dirty = false,
    last = position,
    writing = false,
    active = true,
    revision = 0;
  function write(exiting = false) {
    window.clearTimeout(timer);
    if (!dirty || !body.isConnected || !progressEnabled(uid) || authStore.user?.id !== uid) return;
    const rect = body.getBoundingClientRect();
    if (rect.height < innerHeight * 1.3 || rect.top > 80) return;
    const percent = Math.min(
      100,
      Math.max(1, Math.round((100 * (96 - rect.top)) / (rect.height - innerHeight * 0.65))),
    );
    if (percent === last || (percent < 4 && last > percent) || writing) return;
    dirty = false;
    writing = true;
    const request = revision;
    void reading("progress", { id, percent }, exiting).then(result => {
      writing = false;
      if (request !== revision) return;
      if (result.success) last = percent;
      else dirty = true;
    });
  }
  function scroll() {
    dirty = true;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => write(), 1750);
  }
  function clear(event: Event) {
    if ((event as CustomEvent).detail !== id) return;
    window.clearTimeout(timer);
    dirty = false;
    last = 0;
    revision++;
  }
  function exit() {
    write(true);
  }
  function hidden() {
    if (document.hidden) exit();
  }
  function stop() {
    if (!active) return;
    active = false;
    exit();
    window.removeEventListener("shirine:clear-reading", clear);
    window.removeEventListener("scroll", scroll);
    window.removeEventListener("pagehide", exit);
    document.removeEventListener("visibilitychange", hidden);
    document.removeEventListener("swup:visit:start", exit);
  }
  window.addEventListener("shirine:clear-reading", clear);
  window.addEventListener("scroll", scroll, { passive: true });
  window.addEventListener("pagehide", exit);
  document.addEventListener("visibilitychange", hidden);
  document.addEventListener("swup:visit:start", exit);
  return stop;
}
