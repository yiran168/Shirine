import { authStore, initialSession } from "../stores/auth";
import { shelf } from "../stores/reading.svelte";
import { showSnackbar } from "./snackbar";

// A null user while the session check is in flight is not a guest yet.
// Keep the original click only while the reader is still on this control.
export async function readingAction(button: HTMLButtonElement, error: string, action: () => void) {
  const actor = authStore.user?.id;
  const location = window.location.href;
  const events = new AbortController();
  const { signal } = events;
  const cancel = () => events.abort();
  const current = () =>
    !signal.aborted && !document.hidden && button.isConnected && !button.disabled &&
    window.location.href === location && !authStore.reauthorizing;
  const timer = window.setTimeout(() => {
    if (current()) showSnackbar(error);
    cancel();
  }, 15000);
  signal.addEventListener("abort", () => {
    window.clearTimeout(timer);
    button.removeAttribute("aria-busy");
  }, { once: true });
  button.setAttribute("aria-busy", "true");
  const options = { signal, capture: true };
  for (const type of ["click", "swup:visit:start", "swup:content:replace", "visibilitychange"]) {
    document.addEventListener(type, cancel, options);
  }
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" || event.key === "Tab") cancel();
  }, options);
  window.addEventListener("pagehide", cancel, options);
  try {
    if (!actor) {
      const confirmed = await initialSession;
      if (!current()) return;
      if (!authStore.user && !confirmed) {
        // An unavailable session endpoint must not make a member sign in again.
        const retry = await authStore.init();
        if (!current()) return;
        if (!retry) return showSnackbar(error);
      }
    }
    const uid = authStore.user?.id;
    if (actor && actor !== uid) return;
    if (!uid) return authStore.openAuthModal("login");
    const ready = await shelf.settled(uid);
    if (!current() || authStore.user?.id !== uid) return;
    if (!ready) return showSnackbar(error);
    action();
  } finally {
    cancel();
  }
}
