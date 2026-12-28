import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const script = readFileSync(new URL("../../client/src/utils/gallery-hydration.js", import.meta.url), "utf8");

function gallery() {
  let ssr = true;
  const window = new EventTarget();
  const document = Object.assign(new EventTarget(), { hidden: false });
  const island = Object.assign(new EventTarget(), {
    contains: () => true,
    hasAttribute: (key: string) => ssr && key === "ssr",
  });
  const timers = new Set<() => void>();
  const context = {
    document, window, AbortController, Event,
    setTimeout: (fn: () => void) => { timers.add(fn); return fn; },
    clearTimeout: (fn: () => void) => timers.delete(fn),
  };
  runInNewContext(script, context);
  runInNewContext(script, context);
  const calls: number[] = [];
  const buttons = [0, 1, 2].map(index => ({
    isConnected: true, busy: false, disabled: false, pressed: null as null | string,
    getAttribute(key: string) { return key === "aria-pressed" ? this.pressed : null; },
    closest: () => ssr ? island : null,
    matches: () => true,
    setAttribute(key: string) { if (key === "aria-busy") this.busy = true; },
    removeAttribute(key: string) { if (key === "aria-busy") this.busy = false; },
    click: () => calls.push(index),
  }));
  const click = (index: number, selector?: string) => {
    Object.assign(document, { closest: (target: string) =>
      !selector || target.split(", ").includes(selector) ? buttons[index] : null });
    const event = Object.assign(new Event("click", { cancelable: true }), { button: 0 });
    document.dispatchEvent(event);
    return event.defaultPrevented;
  };
  const hydrate = () => { ssr = false; island.dispatchEvent(new Event("astro:hydrate")); };
  return { document, window, island, buttons, timers, calls, click, hydrate };
}

test("an early password submit can signal its original form once, never another form or a purchase", () => {
  const g = gallery();
  const verify: string[] = [];
  const control = Object.assign(g.document, {
    ...g.buttons[0],
    matches: (selector: string) => selector === "form[data-unlock-password]",
  });
  control.addEventListener("shirine:verify", () => verify.push("verify"));
  const submit = () => control.dispatchEvent(new Event("submit", { cancelable: true }));
  expect(submit()).toBe(false);
  expect(submit()).toBe(false);
  expect(verify).toEqual([]);
  g.hydrate();
  g.hydrate();
  expect(verify).toEqual(["verify"]);
  expect(g.calls).toEqual([]);
  expect(submit()).toBe(true);
  expect(g.timers.size).toBe(0);
  const other = gallery();
  Object.assign(other.document, { ...other.buttons[0], matches: () => false });
  expect(other.document.dispatchEvent(new Event("submit", { cancelable: true }))).toBe(true);
});

test("editing or leaving a queued unlock cancels it without retaining the field value", () => {
  for (const action of ["input", "visibilitychange", "swup:visit:start", "swup:content:replace", "escape", "pagehide"]) {
    const g = gallery();
    const form = Object.assign(g.document, { ...g.buttons[0] });
    const signals: string[] = [];
    form.addEventListener("shirine:verify", () => signals.push("verify"));
    form.dispatchEvent(new Event("submit", { cancelable: true }));
    expect(form.busy).toBe(true);
    if (action === "escape") g.document.dispatchEvent(Object.assign(new Event("keydown"), { key: "Escape" }));
    else (action === "pagehide" ? g.window : g.document).dispatchEvent(new Event(action));
    g.hydrate();
    expect(form.busy).toBe(false);
    expect(g.timers.size).toBe(0);
    expect(signals).toEqual([]);
  }
});

test("only the latest pre-hydration gallery click is replayed, once, on its own button", () => {
  const g = gallery();
  expect(g.click(0)).toBe(true);
  expect(g.buttons[0].busy).toBe(true);
  expect(g.click(2)).toBe(true);
  expect(g.buttons.map(b => b.busy)).toEqual([false, false, true]);
  g.hydrate();
  g.hydrate();
  expect(g.calls).toEqual([2]);
  expect(g.timers.size).toBe(0);
  expect(g.buttons[2].busy).toBe(false);
  expect(g.click(1)).toBe(false);
});

test("early clicks are limited to opening favorites and following the displayed target", () => {
  for (const intent of ["save", "follow"]) {
    const g = gallery();
    expect(g.click(0, 'button[data-reading-intent="' + intent + '"]')).toBe(true);
    expect(g.buttons[0].busy).toBe(true);
    g.hydrate();
    expect(g.calls).toEqual([0]);
    expect(g.buttons[0].busy).toBe(false);
  }
  const g = gallery();
  expect(g.click(0, 'button[data-reading-intent="remove"]')).toBe(false);
  g.buttons[1].pressed = "false";
  expect(g.click(1, 'button[data-reading-intent="follow"]')).toBe(true);
  g.buttons[1].pressed = "true";
  g.hydrate();
  expect(g.calls).toEqual([]);
  expect(g.buttons[1].busy).toBe(false);
});

test("a delayed grid cannot steal focus after dismissal, failure, navigation or removal", () => {
  type Grid = ReturnType<typeof gallery>;
  for (const cancel of [
    (g: Grid) => g.click(-1),
    (g: Grid) => g.document.dispatchEvent(Object.assign(new Event("keydown"), { key: "Escape" })),
    (g: Grid) => g.document.dispatchEvent(Object.assign(new Event("keydown"), { key: "Tab" })),
    (g: Grid) => g.document.dispatchEvent(new Event("swup:visit:start")),
    (g: Grid) => g.document.dispatchEvent(new Event("swup:content:replace")),
    (g: Grid) => g.window.dispatchEvent(new Event("pagehide")),
    (g: Grid) => g.island.dispatchEvent(new Event("astro:hydration-error")),
    (g: Grid) => { g.buttons[1].isConnected = false; },
    (g: Grid) => { g.buttons[1].disabled = true; },
    (g: Grid) => { g.document.hidden = true; },
    (g: Grid) => { for (const timer of g.timers) timer(); },
  ]) {
    const g = gallery();
    g.click(1);
    cancel(g);
    g.hydrate();
    expect(g.calls).toEqual([]);
    expect(g.timers.size).toBe(0);
    expect(g.buttons[1].busy).toBe(false);
  }
});
