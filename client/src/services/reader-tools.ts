import { authStore } from "../stores/auth";
import { request, readerHeaders } from "./api";
import { browserStorage } from "@utils/browser-storage";
import { readingReady } from "@utils/reading-view";
export function tools(path: string, body?: unknown) {
  return request<any>("/reader-tools/" + path, {
    headers: readerHeaders(authStore.user?.id ?? null),
    cache: "no-store",
    ...(body ? { method: "PUT", body: JSON.stringify(body) } : {}),
  });
}
const pref = (id: number) => "shirine:history:" + id;
export const trailEnabled = (id: number) => browserStorage.getItem(pref(id)) === "yes";
export function enableTrail(id: number, on: boolean) {
  browserStorage.setItem(pref(id), on ? "yes" : "no");
  window.dispatchEvent(new Event("shirine:trail"));
}
export function watchTrail() {
  let timer = 0,
    last = "";
  function start() {
    clearTimeout(timer);
    const id = authStore.user?.id,
      page = document.querySelector<HTMLElement>("[data-public-read]"),
      key = page?.dataset.publicRead;
    if (!id || !key || !trailEnabled(id) || document.hidden || last === id + ":" + key) return;
    timer = window.setTimeout(() => {
      if (
        authStore.user?.id !== id ||
        !trailEnabled(id) ||
        !page?.isConnected ||
        page.dataset.publicRead !== key ||
        document.hidden
      )
        return;
      last = id + ":" + key;
      void tools("trail", { key });
    }, 3500);
  }
  authStore.subscribe(start);
  for (const name of [readingReady, "swup:page:view", "visibilitychange"])
    document.addEventListener(name, start);
  window.addEventListener("shirine:trail", start);
  start();
}
