import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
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

function openEntry(mode = "admin", reduced = false) {
  const attributes = new Set<string>();
  const timers = new Set<() => void>();
  let mounted = false;
  let observe: (() => void) | undefined;
  const entry = Object.assign(new EventTarget(), {
    dataset: { shirineEntry: mode },
    hidden: true,
    removed: false,
    hasAttribute: (key: string) => attributes.has(key),
    setAttribute: (key: string) => attributes.add(key),
    remove() { this.removed = true; },
  });
  const document = Object.assign(new EventTarget(), {
    readyState: "loading",
    documentElement: { classList: { contains: () => false } },
    querySelector: (key: string) => key === "[data-shirine-entry]" ? entry : mounted,
  });
  const window = Object.assign(new EventTarget(), { closest: (key: string) => key === "[data-admin-pending] a" });
  runInNewContext(script, {
    window, document, AbortController, matchMedia: () => ({ matches: reduced }),
    MutationObserver: class {
      constructor(callback: () => void) { observe = callback; }
      observe() {}
      disconnect() { observe = undefined; }
    },
    setTimeout: (fn: () => void) => { timers.add(fn); return fn; },
    clearTimeout: (fn: () => void) => timers.delete(fn),
  });
  const press = () => window.dispatchEvent(new Event("pointerdown"));
  const click = (detail = 1) => window.dispatchEvent(Object.assign(new Event("click", { cancelable: true }), { detail }));
  return { entry, document, timers, press, click, mount() { mounted = true; observe?.(); } };
}

test("the touch dismissing the splash cannot also activate a newly visible admin link", () => {
  const view = openEntry();
  view.press();
  expect(view.entry.removed).toBe(true);
  expect(view.timers.size).toBe(0);
  expect(view.click()).toBe(false);
  view.press();
  expect(view.click()).toBe(true);
});

test("a cancelled touch does not swallow the next gesture or keyboard activation", () => {
  const next = openEntry();
  next.press();
  next.press();
  expect(next.click()).toBe(true);
  const keyboard = openEntry();
  keyboard.press();
  expect(keyboard.click(0)).toBe(true);
  const article = openEntry("site");
  article.press();
  expect(article.click()).toBe(true);
});

test("the splash yields to the mounted dashboard, a timeout or reduced motion", () => {
  const view = openEntry();
  expect(view.entry.hidden).toBe(false);
  expect(view.entry.hasAttribute("data-ready")).toBe(false);
  view.mount();
  expect(view.entry.hasAttribute("data-ready")).toBe(true);
  view.entry.dispatchEvent(new Event("animationend"));
  expect(view.entry.removed).toBe(true);
  expect(view.timers.size).toBe(0);
  const slow = openEntry();
  for (const expire of slow.timers) expire();
  slow.mount();
  expect(slow.entry.removed).toBe(true);
  expect(slow.entry.hasAttribute("data-ready")).toBe(false);
  const quiet = openEntry("admin", true);
  expect(quiet.entry.removed).toBe(true);
  expect(quiet.timers.size).toBe(0);
});
