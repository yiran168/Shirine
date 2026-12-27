import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { showSiteEntry } from "../../client/src/utils/site-entry";
import sharp from "../../client/node_modules/sharp/dist/index.mjs";

const component = readFileSync(new URL("../../client/src/components/system/EntryLoader.astro", import.meta.url), "utf8");
const script = component.match(/<script is:inline>([\s\S]+?)<\/script>/)![1];

test("the entry illustration has one decodable portrait and needs no external assets", async () => {
  const art = readFileSync(new URL("../../client/public/assets/images/furina-loading.svg", import.meta.url), "utf8");
  const refs = [...art.matchAll(/\bhref="([^"]+)"|url\(([^)]+)\)/g)].map(match => match[1] ?? match[2]);
  const images = refs.filter(ref => !ref.startsWith("#"));
  expect(images.length).toBe(1);
  const data = images[0].match(/^data:image\/webp;base64,([a-zA-Z0-9+/=]+)$/)?.[1];
  expect(Boolean(data)).toBe(true);
  const { info } = await sharp(Buffer.from(data!, "base64")).raw().toBuffer({ resolveWithObject: true });
  expect(info.width).toBe(info.height);
  expect(info.channels).toBe(4);
  const ids = new Set([...art.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]));
  expect(refs.filter(ref => ref.startsWith("#") && !ids.has(ref.slice(1)))).toEqual([]);
  expect(art.includes("prefers-reduced-motion")).toBe(true);
});

test("direct entry and links from other origins keep the public welcome", () => {
  const current = "https://shirine.example/archive/";
  const show = (headers: Record<string,string>) => showSiteEntry(new Request(current, { headers }));
  for (const site of ["none","same-site","cross-site"]) {
    expect(show({ "sec-fetch-site": site })).toBe(true);
  }
  expect(show({})).toBe(true);
  for (const referer of ["https://other.shirine.example/", "https://shirine.example:8443/",
    "http://shirine.example/", "https://shirine.example.other/", "about:blank","invalid"]) {
    expect(show({ referer })).toBe(true);
  }
  expect(show({ "sec-fetch-site": "none", referer: current })).toBe(true);
});

test("internal full navigations and explicit reduced motion skip the entry bytes", () => {
  const show = (headers: Record<string,string>) => showSiteEntry(new Request("https://shirine.example/", { headers }));
  expect(show({ "sec-fetch-site": "same-origin" })).toBe(false);
  expect(show({ "sec-fetch-site": "same-origin", referer: "https://elsewhere.example/" })).toBe(false);
  expect(show({ referer: "https://SHIRINE.example:443/admin/" })).toBe(false);
  expect(show({ "sec-ch-prefers-reduced-motion": "reduce", "sec-fetch-site": "none" })).toBe(false);
  expect(show({ "sec-ch-prefers-reduced-motion": "no-preference" })).toBe(true);
});

function openEntry(reduced = false, navigation?: string) {
  const attributes = new Set<string>();
  const timers = new Set<() => void>();
  const entry = Object.assign(new EventTarget(), {
    hidden: true,
    removed: false,
    hasAttribute: (key: string) => attributes.has(key),
    setAttribute: (key: string) => attributes.add(key),
    remove() { this.removed = true; },
  });
  const document = Object.assign(new EventTarget(), {
    readyState: "loading",
    documentElement: { classList: { contains: () => false } },
    querySelector: (key: string) => key === "[data-shirine-entry]" ? entry : null,
  });
  const window = Object.assign(new EventTarget(), {
    performance: navigation ? { getEntriesByType: (type: string) => type === "navigation" ? [{ type: navigation }] : [] } : undefined,
  });
  runInNewContext(script, {
    window, document, AbortController, matchMedia: () => ({ matches: reduced }),
    setTimeout: (fn: () => void) => { timers.add(fn); return fn; },
    clearTimeout: (fn: () => void) => timers.delete(fn),
  });
  return { entry, document, timers, window };
}

test("reloads and history restores never start a second animation", () => {
  for (const navigation of ["reload", "back_forward"]) {
    const view = openEntry(false, navigation);
    expect(view.entry.hidden).toBe(true);
    expect(view.entry.removed).toBe(true);
    expect(view.timers.size).toBe(0);
  }
  expect(openEntry(false, "navigate").entry.hidden).toBe(false);
});

test("admin routes do not mount the public splash or wait on its dismissal", () => {
  const root = new URL("../../client/src/", import.meta.url);
  const page = readFileSync(new URL("pages/admin/index.astro", root), "utf8");
  const pending = readFileSync(new URL("components/admin/AdminPending.astro", root), "utf8");
  expect(page).not.toContain("EntryLoader");
  expect(pending).not.toContain(".shirine-entry");
  expect(pending).toContain("<noscript>");
});

test("dismissing the site splash never swallows a click or a keyboard action", () => {
  for (const type of ["pointerdown", "keydown", "wheel", "pagehide"]) {
    const view = openEntry();
    expect(view.window.dispatchEvent(new Event(type, { cancelable: true }))).toBe(true);
    expect(view.entry.removed).toBe(true);
    expect(view.timers.size).toBe(0);
    expect(view.window.dispatchEvent(new Event("click", { cancelable: true }))).toBe(true);
  }
});

test("the public splash yields to document readiness, a timeout or reduced motion", () => {
  const view = openEntry();
  expect(view.entry.hidden).toBe(false);
  expect(view.entry.hasAttribute("data-ready")).toBe(false);
  view.document.dispatchEvent(new Event("readystatechange"));
  expect(view.entry.hasAttribute("data-ready")).toBe(true);
  view.entry.dispatchEvent(new Event("animationend"));
  expect(view.entry.removed).toBe(true);
  expect(view.timers.size).toBe(0);
  const slow = openEntry();
  for (const expire of slow.timers) expire();
  slow.document.dispatchEvent(new Event("readystatechange"));
  expect(slow.entry.removed).toBe(true);
  expect(slow.entry.hasAttribute("data-ready")).toBe(false);
  const quiet = openEntry(true);
  expect(quiet.entry.removed).toBe(true);
  expect(quiet.timers.size).toBe(0);
});
