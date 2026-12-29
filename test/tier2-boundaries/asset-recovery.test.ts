import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const script = readFileSync(new URL("../../client/src/utils/asset-recovery.js", import.meta.url), "utf8");
const origin = "https://shirine.example";

function page(options: {
  offline?: boolean; hidden?: boolean; editing?: boolean; noStorage?: boolean;
  refreshed?: boolean; last?: number; elapsed?: number;
  streaming?: boolean; responseEnd?: number; historyVisit?: boolean; retryVisible?: boolean; modal?: boolean;
} = {}) {
  const handlers = new Map<string, (e: any) => void>();
  const actions = new Map<string, () => void>();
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
      getEntriesByType: () => [{
        type: options.refreshed ? "reload" : options.historyVisit ? "back_forward" : "navigate",
        responseEnd: options.responseEnd ?? 0,
      }],
    },
    window: { addEventListener },
    document: {
      addEventListener, baseURI: location.href,
      visibilityState: options.hidden ? "hidden" : "visible",
      currentScript: { dataset: { reload: "Reload", close: "Close", message: "Failed" } },
      querySelector: (selector: string) => {
        if (selector === "button[data-asset-retry]") return options.retryVisible ? {} : null;
        return options.editing || options.modal ? {} : null;
      },
      createElement: () => ({
        style: {}, textContent: "", setAttribute() {}, append() {}, remove() { actions.clear(); },
        addEventListener(type: string, action: () => void) {
          if (type === "click") actions.set(this.textContent, action);
        },
      }),
      readyState: options.streaming ? "loading" : "complete",
      body: options.streaming ? null : { append: () => notices++ },
    },
    sessionStorage: {
      getItem: () => { if (options.noStorage) throw Error("Unavailable"); return stored; },
      setItem: (_: string, value: string) => { stored = value; },
    },
    setTimeout: (fn: () => void) => { timers.push(fn); return fn; },
    clearTimeout: (fn: () => void) => {
      const i = timers.indexOf(fn);
      if (i >= 0) timers.splice(i, 1);
    },
  };
  const install = () => runInNewContext(script, context);
  install();
  const send = (type: string, event = {}) => handlers.get(type)?.(event);
  return {
    send, install, location,
    click: (label: string) => actions.get(label)!(),
    bodyArrived: () => { context.document.body = { append: () => notices++ }; },
    css: (href = "/_astro/index.123.css", optional = false, panel = false) =>
      send("error", { target: { tagName: "LINK", rel: "stylesheet", href,
        hasAttribute: (attr: string) => attr === "data-shirine-panel-style" ? panel : optional } }),
    flush: () => { for (const timer of timers.splice(0)) timer(); },
    status: () => ({ reloads, notices, listeners, timers: timers.length, stored }),
  };
}

test("a stalled document can retry once while the body is still missing", () => {
  const p = page({ streaming: true });
  p.flush();
  expect(p.status().reloads).toBe(1);
  for (const options of [
    { refreshed: true }, { historyVisit: true }, { last: Date.now() }, { responseEnd: 20 },
    { offline: true }, { hidden: true }, { noStorage: true }, { elapsed: 26000 },
  ]) {
    const other = page({ streaming: true, ...options });
    other.flush();
    expect(other.status()).toMatchObject({ reloads: 0, notices: 0 });
  }
});

test("a healthy response, user interaction or a slow subresource stops document recovery", () => {
  const complete = page({ streaming: true });
  complete.bodyArrived();
  complete.send("readystatechange");
  expect(complete.status().timers).toBe(0);
  const waiting = page({ streaming: true });
  waiting.bodyArrived();
  waiting.flush();
  expect(waiting.status().reloads).toBe(0);
  const user = page({ streaming: true });
  user.send("keydown");
  user.flush();
  expect(user.status().reloads).toBe(0);
});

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

test("closing an asset notice re-arms the watcher without refreshing the user's work", () => {
  const p = page();
  p.send("input");
  p.css();
  p.flush();
  p.css();
  p.flush();
  expect(p.status()).toMatchObject({ reloads: 0, notices: 1 });
  p.click("Close");
  p.send("error", { target: { tagName: "SCRIPT", src: "/_astro/admin.xyz.js" } });
  p.flush();
  expect(p.status()).toMatchObject({ reloads: 0, notices: 2 });
  p.click("Reload");
  expect(p.status().reloads).toBe(1);
});

test("a panel retry belongs only to its own failed files, including slow parallel style imports", () => {
  const options = { retryVisible: true };
  const p = page(options);
  p.send("pointerdown");
  const error = new Error("Failed to fetch dynamically imported module: " + origin + "/_astro/PostStudio.a.js");
  p.css("/_astro/PostStudio.a.css", false, true);
  p.flush();
  expect(p.status()).toMatchObject({ reloads: 0, notices: 0 });
  p.send("vite:preloadError", { payload: error });
  p.send("shirine:asset-handled", { detail: error });
  p.flush();
  expect(p.status()).toMatchObject({ reloads: 0, notices: 0 });
  // The failed panel is still open when an unrelated page style fails.
  p.css();
  p.flush();
  expect(p.status()).toMatchObject({ reloads: 0, notices: 1 });
});

test("a native modal protects against automatic reload, even if the user has not typed", () => {
  const p = page({ modal: true });
  p.css();
  p.flush();
  p.css();
  p.flush();
  expect(p.status()).toMatchObject({ reloads: 0, notices: 1 });
  p.click("Close");
  expect(p.status().notices).toBe(1);
});

test("a dismissed panel can consume its own failed import without disabling later retries", () => {
  const p = page();
  p.send("pointerdown");
  const css = new Error("Unable to preload CSS for /_astro/Workbench.x.css");
  const js = new Error("Failed to fetch dynamically imported module: " + origin + "/_astro/Workbench.x.js");
  p.css("/_astro/Workbench.x.css");
  p.send("shirine:asset-handled", { detail: css });
  p.send("vite:preloadError", { payload: js });
  p.send("shirine:asset-handled", { detail: js });
  expect(p.status()).toMatchObject({ timers: 0, reloads: 0, notices: 0 });
  p.css("/_astro/unrelated.x.css");
  p.send("vite:preloadError", { payload: js });
  p.send("shirine:asset-handled", { detail: js });
  p.flush();
  expect(p.status()).toMatchObject({ reloads: 0, notices: 1 });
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
