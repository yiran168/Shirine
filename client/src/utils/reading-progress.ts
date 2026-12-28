import { reading } from "../stores/reading.svelte";
import { authStore } from "../stores/auth";
import { browserStorage } from "./browser-storage";
import { prefersReducedMotion } from "./motion";

const preferences = (uid: number) => "shirine:reading:disabled:" + uid;
export function progressEnabled(uid: number) {
  return !browserStorage.getItem(preferences(uid));
}
export function rememberProgress(uid: number, enabled: boolean) {
  if (enabled) browserStorage.removeItem(preferences(uid));
  else browserStorage.setItem(preferences(uid), "1");
  window.dispatchEvent(new CustomEvent("shirine:reading-preference", { detail: uid }));
}

// A fragment carries only the explicit action. The destination always loads
// the signed-in reader's current position after the text becomes available.
export const resumeFragment = "#shirine-resume";
export const resumable = (percent: number) => percent > 3 && percent < 99;

export function resumeReading(body: HTMLElement, percent: number, instant = false) {
  const box = body.getBoundingClientRect();
  const top = window.scrollY + box.top + (Math.max(0, box.height - innerHeight * 0.65) * percent) / 100 - 96;
  window.scrollTo({
    top: Math.max(0, top),
    behavior: instant || prefersReducedMotion() ? "instant" : "smooth",
  });
}

export function resumeFromShelf(body: HTMLElement, uid: number, percent: number, onResume: () => void) {
  if (location.hash !== resumeFragment) return;
  const address = location.pathname + location.search;
  history.replaceState({ ...history.state, url: address }, "", address);
  if (!resumable(percent)) return;
  const before = window.scrollY;
  const frame = requestAnimationFrame(() => {
    if (body.isConnected && canWrite(uid) && progressEnabled(uid) &&
        Math.abs(window.scrollY - before) < 8 &&
        !location.hash && location.pathname + location.search === address) {
      resumeReading(body, percent, true);
      onResume();
    }
  });
  return () => cancelAnimationFrame(frame);
}

type PendingPosition = { uid: number; percent: number; task: Promise<boolean> };
const writes = new Map<string, PendingPosition>();
const canWrite = (uid: number) => authStore.user?.id === uid && !authStore.reauthorizing;

// Keep at most one request and the most recent intent for each account/post.
// A clear supersedes any queued scroll and runs after an already sent save.
function savePosition(uid: number, id: number, percent: number) {
  const key = `${uid}:${id}`;
  const pending = writes.get(key);
  if (pending) {
    if (pending.percent !== 0) pending.percent = percent;
    return pending.task;
  }
  const entry: PendingPosition = { uid, percent, task: Promise.resolve().then(drain) };
  writes.set(key, entry);
  return entry.task;

  async function drain(): Promise<boolean> {
    try {
      while (canWrite(uid)) {
        const current = entry.percent;
        if (current && !progressEnabled(uid)) return false;
        const result = await reading("progress", { id, percent: current }, true, AbortSignal.timeout(12_000));
        if (current !== entry.percent) continue;
        if (!result.success || !canWrite(uid)) return false;
        if (!current) window.dispatchEvent(new CustomEvent("shirine:clear-reading", { detail: id }));
        return true;
      }
      return false;
    } finally {
      writes.delete(key);
    }
  }
}

export function clearProgress(uid: number, id: number) {
  return savePosition(uid, id, 0);
}

export async function flushProgress(uid: number) {
  if (!canWrite(uid)) return false;
  window.dispatchEvent(new CustomEvent("shirine:flush-reading", { detail: uid }));
  const pending = [...writes.values()].filter(entry => entry.uid === uid);
  const results = await Promise.all(pending.map(entry => entry.task));
  return canWrite(uid) && results.every(Boolean);
}

function positionInText(body: HTMLElement) {
  const rect = body.getBoundingClientRect();
  if (rect.height < innerHeight * 1.3 || rect.top > 80) return 0;
  return Math.min(100, Math.max(1, Math.round((100 * (96 - rect.top)) / (rect.height - innerHeight * 0.65))));
}

// Track scroll inside the text, ignoring the banner, replies and footer.
// A page left at its initial position must not erase a previous session.
export function trackReading(uid: number, id: number, body: HTMLElement, position?: number) {
  let timer = 0,
    dirty = false,
    last = position,
    saving: number | undefined,
    active = true,
    revision = 0;
  function write() {
    window.clearTimeout(timer);
    if (!dirty || !body.isConnected || !progressEnabled(uid) || !canWrite(uid)) return;
    if (writes.get(`${uid}:${id}`)?.percent === 0) return;
    const percent = positionInText(body);
    if (!percent) return;
    dirty = false;
    const previous = saving ?? last;
    if (percent === previous || (percent < 4 && (previous === undefined || previous > percent))) return;
    saving = percent;
    const request = ++revision;
    void savePosition(uid, id, percent).then(success => {
      if (request !== revision) return;
      saving = undefined;
      if (success) last = percent;
      else dirty = true;
    });
  }
  function scroll() {
    dirty = true;
    window.clearTimeout(timer);
    timer = window.setTimeout(write, 1750);
  }
  function clear(event: Event) {
    if ((event as CustomEvent).detail !== id) return;
    window.clearTimeout(timer);
    dirty = false;
    last = 0;
    saving = undefined;
    revision++;
  }
  function flush(event: Event) {
    if ((event as CustomEvent).detail === uid) write();
  }
  function hidden() {
    if (document.hidden) write();
  }
  // The previous position may arrive after a scroll, a save or a clear.
  // The current reader's choice takes priority over that stale snapshot.
  function acceptInitial(percent: number) {
    if (!active || revision || (dirty && positionInText(body) > 3)) return false;
    last = percent;
    return true;
  }
  function stop() {
    if (!active) return;
    active = false;
    write();
    window.removeEventListener("shirine:clear-reading", clear);
    window.removeEventListener("shirine:flush-reading", flush);
    window.removeEventListener("scroll", scroll);
    window.removeEventListener("pagehide", write);
    document.removeEventListener("visibilitychange", hidden);
    document.removeEventListener("swup:visit:start", write);
  }
  window.addEventListener("shirine:clear-reading", clear);
  window.addEventListener("shirine:flush-reading", flush);
  window.addEventListener("scroll", scroll, { passive: true });
  window.addEventListener("pagehide", write);
  document.addEventListener("visibilitychange", hidden);
  document.addEventListener("swup:visit:start", write);
  return { stop, acceptInitial };
}
