import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const script = readFileSync(new URL("../../client/src/utils/asset-recovery.js", import.meta.url), "utf8");
const origin = "https://shirine.example";

function page(options: {
  offline?: boolean; hidden?: boolean; editing?: boolean; noStorage?: boolean;
  refreshed?: boolean; last?: number; elapsed?: number;
} = {}) {
  const handlers = new Map<string, (e: any) => void>();
  const timers: (() => void)[] = [];
  let reloads = 0, notices = 0, listeners = 0;
  let stored = options.last ? String(options.last) : "";
  const addEventListener = (type: string, fn: (e: any) => void) => {
    listeners++;
    handlers.set(type, fn);
  };
  const location = { href: origin + "/admin/", origin, reload: () => reloads++ };
  const context = {
    URL, location,
    navigator: { onLine: !options.offline },
    performance: {
      now: () => options.elapsed || 20,
      getEntriesByType: () => [{ type: options.refreshed ? "reload" : "navigate" }],
    },
    window: { addEventListener },
    document: {
      addEventListener, baseURI: location.href,
      visibilityState: options.hidden ? "hidden" : "visible",
      currentScript: { dataset: { reload: "Reload", close: "Close", message: "Failed" } },
      querySelector: () => options.editing ? {} : null,
      createElement: () => ({ style: {}, setAttribute() {}, append() {}, addEventListener() {} }),
      body: { append: () => notices++ },
    },
    sessionStorage: {
      getItem: () => { if (options.noStorage) throw Error("Unavailable"); return stored; },
      setItem: (_: string, value: string) => { stored = value; },
    },
    setTimeout: (fn: () => void) => timers.push(fn),
  };
  const install = () => runInNewContext(script, context);
  install();
  const send = (type: string, event = {}) => handlers.get(type)?.(event);
  return {
    send, install, location,
    css: (href = "/_astro/index.123.css", optional = false) =>
      send("error", { target: { tagName: "LINK", rel: "stylesheet", href, hasAttribute: () => optional } }),
    flush: () => { for (const timer of timers.splice(0)) timer(); },
    status: () => ({ reloads, notices, listeners, timers: timers.length, stored }),
  };
}

test("asset recovery is idle on normal loads and ignores unrelated errors and external resources", () => {
  const p = page();
  const initial = p.status();
  p.install();
  p.css("https://cdn.example/_astro/index.123.css");
  p.css("/_astro/optional.123.css", true);
  p.css("/styles/custom.css");
  p.send("error", { target: { tagName: "IMG", src: "/_astro/cover.webp" } });
  p.send("error", { target: { tagName: "SCRIPT", src: "/api/config/site" } });
  p.send("astro:hydration-error", { detail: { componentUrl: "/_astro/site.a.js", error: new Error("render failed") } });
  expect(p.status()).toEqual(initial);
  expect(initial.timers).toBe(0);
});

test("failed bundles coalesce into a single retry and subsequent loads offer a manual action", () => {
  const p = page();
  p.css();
  p.send("error", { target: { tagName: "SCRIPT", src: "/_astro/index.fw.js" } });
  expect(p.status().timers).toBe(1);
  p.flush();
  expect(p.status().reloads).toBe(1);
  expect(Number(p.status().stored)).toBeGreaterThan(0);
  const next = page({ last: Number(p.status().stored) });
  next.send("astro:hydration-error", {
    detail: { componentUrl: "/_astro/AuthModal.c.js", error: new Error("Failed to fetch dynamically imported module") },
  });
  next.flush();
  expect(next.status()).toMatchObject({ reloads: 0, notices: 1 });
  const later = page({ last: Date.now() - 125000 });
  later.send("vite:preloadError", { payload: new Error("Error loading dynamically imported module: " + origin + "/_astro/chunk.a.js") });
  later.flush();
  expect(later.status().reloads).toBe(1);
});

test("manual retry preserves input, navigation, offline pages and storage-restricted browsers", () => {
  for (const options of [{ offline: true }, { hidden: true }, { editing: true }, { noStorage: true }, { refreshed: true }, { elapsed: 21000 }]) {
    const p = page(options);
    p.css();
    p.flush();
    expect(p.status()).toMatchObject({ reloads: 0, notices: 1 });
  }
  for (const event of ["input", "change", "keydown", "pointerdown", "submit", "swup:visit:start", "navigation"]) {
    const p = page();
    p.css();
    if (event === "navigation") p.location.href = origin + "/albums/";
    else p.send(event);
    p.flush();
    expect(p.status()).toMatchObject({ reloads: 0, notices: 1 });
  }
});
