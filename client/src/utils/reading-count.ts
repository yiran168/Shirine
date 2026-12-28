import { readingReady } from "./reading-view";

// Count one uninterrupted, visible stay per detail view, including Swup visits.
// No client ID or browsing history is kept, even in browser storage.
export function watchReading() {
  if (navigator.doNotTrack === "1" || (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl) return;
  const counted = new WeakSet<HTMLElement>();
  let timer: number | undefined;
  const cancel = () => window.clearTimeout(timer);
  function schedule() {
    cancel();
    if (document.hidden || document.documentElement.dataset.countReads !== "true") return;
    const page = document.querySelector<HTMLElement>("[data-public-read]");
    const key = page?.dataset.publicRead;
    if (!page || counted.has(page) || !key || !/^(?:post|moment|album):[1-9]\d{0,9}$/.test(key)) return;
    timer = window.setTimeout(() => {
      if (document.hidden || document.documentElement.dataset.countReads !== "true" ||
          !page.isConnected || page.dataset.publicRead !== key || counted.has(page)) return;
      counted.add(page);
      void fetch("/api/discussions/" + key + "/read", {
        method: "POST", credentials: "same-origin", cache: "no-store", referrerPolicy: "no-referrer",
        headers: { "Content-Type": "application/json", "X-Shirine-Session": "cookie" }, body: "{}",
      }).catch(() => {});
    }, 4000);
  }
  document.addEventListener("visibilitychange", schedule);
  document.addEventListener(readingReady, schedule);
  document.addEventListener("swup:page:view", schedule);
  document.addEventListener("swup:visit:start", cancel);
  window.addEventListener("pageshow", schedule);
  window.addEventListener("pagehide", cancel);
  schedule();
}
