import { expect, test } from "bun:test";
import { runInNewContext } from "node:vm";
import { assetRecovery } from "../../client/inline-scripts.mjs";
import { reuseRecoveredShell } from "../../client/src/utils/shell-style";

const script = assetRecovery();
const origin = "https://shirine.example";
const reader = "/_astro/index.f4351eb6895e7063.css";
const admin = "/_astro/admin-shell.5b7225188461ba47.css";

class Link extends EventTarget {
  sheet = false;
  disabled = false;
  isConnected = true;
  rel = "stylesheet";
  hints: Link[] = [];
  onload?: () => void;
  onerror?: () => void;
  constructor(public path: string, public attrs = "") { super(); }
  get href() { return new URL(this.path, origin).href; }
  set href(value: string) { this.path = value; }
  get outerHTML() { return '<link rel="' + this.rel + '" href="' + this.path + '"' + this.attrs + '>'; }
  getAttribute(key: string) { return key === "href" ? this.path : null; }
  setAttribute(key: string, value: string) { if (key === "href") this.path = value; }
  cloneNode() { return new Link(this.path, this.attrs); }
  after(hint: Link) { this.hints.push(hint); }
  remove() { this.isConnected = false; }
}

function page(options: {
  offline?: boolean; hidden?: boolean; editing?: boolean; noStorage?: boolean;
  refreshed?: boolean; last?: number; elapsed?: number;
  streaming?: boolean; responseEnd?: number; historyVisit?: boolean; retryVisible?: boolean; modal?: boolean;
  links?: Link[]; save?: boolean; saveData?: boolean; network?: string; prerendering?: boolean;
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
    navigator: { onLine: !options.offline, connection: { saveData: options.saveData, effectiveType: options.network } },
    localStorage: { getItem: (key: string) => {
      if (options.noStorage) throw Error("Unavailable");
      return key === "shirine:network" && options.save ? "save" : null;
    } },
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
      prerendering: options.prerendering,
      head: { querySelectorAll: () => options.links ?? [] },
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
    setTimeout: (fn: () => void, ms: number) => { timers.push(fn); delays.set(fn, ms); return fn; },
    clearTimeout: (fn: () => void) => {
      const i = timers.indexOf(fn);
      if (i >= 0) timers.splice(i, 1);
    },
  };
  const delays = new Map<() => void, number>();
  const install = () => runInNewContext(script, context);
  install();
  const send = (type: string, event = {}) => handlers.get(type)?.(event);
  return {
    send, install, location,
    advance: (ms: number) => {
      for (const timer of [...timers]) if (delays.get(timer)! <= ms) {
        context.clearTimeout(timer);
        timer();
      }
    },
    click: (label: string) => actions.get(label)!(),
    bodyArrived: () => { context.document.body = { append: () => notices++ }; },
    css: (href = "/_astro/index.123.css", optional = false, panel = false) =>
      send("error", { target: { tagName: "LINK", rel: "stylesheet", href,
        hasAttribute: (attr: string) => attr === "data-shirine-panel-style" ? panel : optional } }),
    flush: () => { for (const timer of timers.splice(0)) timer(); },
    status: () => ({ reloads, notices, listeners, timers: timers.length, stored }),
  };
}

test("only one slow hashed stylesheet is preloaded after five seconds without replacing the page", () => {
  for (const path of [reader, admin]) {
    const primary = new Link(path, ' crossorigin="anonymous"');
    const p = page({ streaming: true, responseEnd: 300, links: [primary] });
    p.install();
    p.bodyArrived();
    p.advance(4999);
    expect(primary.hints).toHaveLength(0);
    p.advance(5000);
    expect(primary.path).toBe(path);
    expect(primary.hints).toHaveLength(1);
    const [hint] = primary.hints;
    expect(hint).toMatchObject({ rel: "preload", as: "style", fetchPriority: "high",
      path: path + "?retry=1", attrs: primary.attrs });
    hint.onload!();
    expect(hint.isConnected).toBe(false);
    expect(primary.path).toBe(path + "?retry=1");
    p.flush();
    expect(primary.hints).toHaveLength(1);
    expect(p.status()).toMatchObject({ reloads: 0, notices: 0, stored: "" });
  }
});

test("data saving, hidden, offline, history and already interactive visits make no extra request", () => {
  for (const options of [{ network: "slow-2g" }, { network: "2g" }, { network: "3g" }, { saveData: true },
    { save: true }, { hidden: true }, { prerendering: true }, { offline: true }, { historyVisit: true },
    { refreshed: true }, { noStorage: true }, { streaming: false }]) {
    const primary = new Link(reader);
    const p = page({ streaming: true, responseEnd: 100, links: [primary], ...options });
    p.flush();
    expect(primary.hints).toHaveLength(0);
  }
  for (const type of ["input", "pointerdown", "swup:visit:start", "readystatechange"]) {
    const primary = new Link(admin);
    const p = page({ streaming: true, links: [primary] });
    p.send(type);
    p.flush();
    expect(primary.hints).toHaveLength(0);
  }
});

test("no alternate request for loaded, disabled, unhashed, nested, lazy, cross-origin or signed styles", () => {
  const links = [Object.assign(new Link(reader), { sheet: true }), Object.assign(new Link(admin), { disabled: true }),
    new Link("/_astro/index.main.css"), new Link("/_astro/sub/" + reader.slice(8)),
    new Link(reader.replace("index.", "PostStudio.")), new Link("https://cdn.example" + reader),
    new Link(reader + "?sig=example"), new Link(reader + "#section"), new Link("//cdn.example" + reader)];
  const p = page({ streaming: true, responseEnd: 100, links });
  p.flush();
  expect(links.flatMap(link => link.hints)).toEqual([]);
});

test("a late or broken preload cannot override the original sheet, a newer visit or user input", () => {
  for (const event of ["fail", "load", "error", "input", "swup:visit:start", "navigate", "loaded", "removed", "disabled", "changed"]) {
    const primary = new Link(reader);
    const p = page({ streaming: true, responseEnd: 80, links: [primary] });
    p.advance(5000);
    const [hint] = primary.hints;
    if (event === "fail") hint.onerror!();
    else if (event === "load" || event === "error") primary.dispatchEvent(new Event(event));
    else if (event === "navigate") p.location.href = origin + "/about/";
    else if (event === "loaded") primary.sheet = true;
    else if (event === "removed") primary.isConnected = false;
    else if (event === "disabled") primary.disabled = true;
    else if (event === "changed") primary.path = admin;
    else p.send(event);
    hint.onload?.();
    p.flush();
    expect(hint.isConnected).toBe(false);
    expect(primary.path).toBe(event === "changed" ? admin : reader);
    expect(p.status()).toMatchObject({ notices: 0, reloads: 0 });
  }
});

test("a partial visit only reuses the recovered sheet with the same version and attributes", () => {
  const doc = (link: Link) => ({ head: { querySelector: (selector: string) =>
    selector.includes('[href$=') || selector.includes('[href="' + link.path + '"]') ? link : null } }) as unknown as Document;
  const now = new Link(reader + "?retry=1");
  now.sheet = true;
  const next = new Link(reader);
  reuseRecoveredShell(doc(now), doc(next));
  expect(next.path).toBe(now.path);
  for (const other of [new Link(admin), new Link(reader.replace("f435", "1234")), new Link(reader, ' media="print"'),
    new Link(reader, ' integrity="sha256-new"')]) {
    const old = other.path;
    reuseRecoveredShell(doc(now), doc(other));
    expect(other.path).toBe(old);
  }
  now.sheet = false;
  const unconfirmed = new Link(reader);
  reuseRecoveredShell(doc(now), doc(unconfirmed));
  expect(unconfirmed.path).toBe(reader);
});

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
