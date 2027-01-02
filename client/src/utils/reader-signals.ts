import { getApiBase } from "@services/api";
const root = document.documentElement;
const privateBrowser = () =>
  navigator.doNotTrack === "1" ||
  (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true;
function submit(data: Record<string, unknown>) {
  if (privateBrowser() || location.pathname.startsWith("/admin")) return;
  void fetch(getApiBase().replace(/\/$/, "") + "/signals", {
    method: "POST",
    credentials: "omit",
    referrerPolicy: "no-referrer",
    keepalive: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mobile: innerWidth < 768, ...data }),
  }).catch(() => {});
}
if (root.dataset.signals === "1" && !privateBrowser()) {
  const ready = () =>
    setTimeout(() => {
      const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
      if (!nav) return;
      const image = (performance.getEntriesByType("resource") as PerformanceResourceTiming[])
        .filter((x) => x.initiatorType === "img")
        .reduce((max, x) => Math.max(max, x.duration), 0);
      submit({
        page: Math.round(nav.loadEventEnd || nav.domContentLoadedEventEnd),
        ttfb: Math.round(nav.responseStart),
        dns: Math.round(nav.domainLookupEnd - nav.domainLookupStart),
        image: image ? Math.round(image) : undefined,
      });
    }, 120);
  if (document.readyState === "complete") ready();
  else window.addEventListener("load", ready, { once: true });
  window.addEventListener("shirine:model-ready", (e) => submit({ mascot: (e as CustomEvent).detail }), {
    once: true,
  });
}
let timer = 0;
window.addEventListener("shirine:query", (e) => {
  clearTimeout(timer);
  const { q, empty } = (e as CustomEvent).detail;
  if (!/^[\p{L}\p{N} \-]{2,32}$/u.test(q) || /\d{5}|[a-z\d]{16}|password|token|secret|密码|验证码/i.test(q))
    return;
  timer = window.setTimeout(() => submit({ q, empty }), 1500);
});
