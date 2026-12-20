import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const bar = readFileSync(new URL("../../client/src/components/organisms/TopAppBar.astro", import.meta.url), "utf8");
const setup = bar.match(/<script is:inline data-drawer-start>([\s\S]*?)<\/script>/)?.[1];
if (!setup) throw new Error("Missing early toolbar controls");

function fixture() {
  const document = new EventTarget();
  const window = new EventTarget();
  const attributes = new Map<string, string>();
  const button = Object.assign(new EventTarget(), {
    hasAttribute: (name: string) => attributes.has(name),
    setAttribute: (name: string, value: string) => attributes.set(name, value),
    removeAttribute: (name: string) => attributes.delete(name),
    contains: (node: unknown): boolean => node === button,
  });
  Object.assign(document, { getElementById: (id: string) => id === "display-settings-switch" ? button : null });
  const timers = new Set<() => void>();
  runInNewContext(setup!, {
    document, window, AbortController,
    setTimeout: (fn: () => void) => { timers.add(fn); return fn; },
    clearTimeout: (fn: () => void) => timers.delete(fn),
  });
  const tap = () => button.dispatchEvent(new Event("click"));
  const pending = () => attributes.get("aria-busy") === "true";
  const key = (key: string) => document.dispatchEvent(Object.assign(new Event("keydown"), { key }));
  return { document, window, tap, pending, key, button, timers };
}

test("the static palette trigger hands one early click to the hydrated island, then detaches", () => {
  const { tap, pending, button, timers } = fixture();
  tap();
  expect(pending()).toBe(true);
  button.dispatchEvent(new Event("display-settings:ready"));
  expect(pending()).toBe(false);
  expect(timers.size).toBe(0);
  tap();
  expect(pending()).toBe(false);
});

test("moving on while the palette loads cancels the request without opening it later", () => {
  const { tap, pending, timers, key, document, window } = fixture();
  for (const cancel of [
    tap, () => key("Escape"), () => key("Tab"), () => document.dispatchEvent(new Event("pointerdown")),
    () => document.dispatchEvent(new Event("focusin")), () => document.dispatchEvent(new Event("swup:visit:start")),
    () => window.dispatchEvent(new Event("pagehide")), () => timers.forEach(fn => fn()),
  ]) {
    tap();
    expect(pending()).toBe(true);
    cancel();
    expect(pending()).toBe(false);
    expect(timers.size).toBe(0);
  }
});
