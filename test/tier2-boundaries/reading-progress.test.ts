import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import * as view from "../../client/src/utils/reading-view";

const ts = createRequire(import.meta.resolve("../../client/package.json"))("typescript");
function compile(name: string) {
  const path = new URL("../../client/src/utils/reading-" + name + ".ts", import.meta.url);
  return ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
}
const progress = compile("progress");
const count = compile("count");
const settled = () => new Promise<void>(resolve => setImmediate(resolve));

function browser(navigator = {}) {
  const timers = new Map<number, () => void>();
  let sequence = 0;
  const window = Object.assign(new EventTarget(), {
    setTimeout(fn: () => void) { timers.set(++sequence, fn); return sequence; },
    clearTimeout(id: number) { timers.delete(id); },
  });
  const data = { lockedRead: "post:8", publicRead: "" };
  const document = Object.assign(new EventTarget(), {
    dataset: data, documentElement: { dataset: { countReads: "true" } }, hidden: false, isConnected: true,
    querySelector: () => data.publicRead ? document : null,
  });
  const counted: string[] = [];
  const puts: { percent: number; resolve: (info: { success: boolean }) => void }[] = [];
  const storage = new Map<string, string>();
  const authStore = { user: { id: 7 }, reauthorizing: false };
  const modules: Record<string, unknown> = {
    "./reading-view": view,
    "../stores/auth": { authStore },
    "../stores/reading.svelte": {
      reading(path: string, payload: { id: number; percent: number }, keepalive: boolean) {
        expect(path).toBe("progress");
        expect(authStore.user.id).toBe(7);
        expect(payload.id).toBe(8);
        expect(keepalive).toBe(true);
        return new Promise<{ success: boolean }>(resolve => puts.push({ percent: payload.percent, resolve }));
      },
    },
    "./browser-storage": {
      browserStorage: {
        getItem: storage.get.bind(storage), setItem: storage.set.bind(storage), removeItem: storage.delete.bind(storage),
      },
    },
  };
  function run<T>(code: string) {
    const exports = {};
    runInNewContext(code, {
      window, document, navigator, innerHeight: 1000, CustomEvent, AbortSignal, exports,
      fetch: async (url: string) => { counted.push(url); },
      require: (path: string) => modules[path],
    });
    return exports as T;
  }
  const tracker = run<typeof import("../../client/src/utils/reading-progress")>(progress);
  const counter = run<typeof import("../../client/src/utils/reading-count")>(count);
  let top = 200;
  const body = {
    isConnected: true, closest: () => document,
    getBoundingClientRect: () => ({ height: 5650, top }),
  } as unknown as HTMLElement;
  const tick = () => {
    for (const [key, action] of [...timers]) if (timers.delete(key)) action();
  };
  function scroll(percent: number) {
    top = 96 - percent * 50;
    window.dispatchEvent(new Event("scroll"));
  }
  return { authStore, body, tracker, counter, data, document, window, tick, scroll, counted, puts };
}

test("an inline grant starts a fresh visible dwell, only for its matching published detail", () => {
  for (const kind of ["post", "album"] as const) {
    const { body, data, document, tick, counted, counter } = browser();
    data.lockedRead = kind + ":8";
    counter.watchReading();
    view.revealReading(body, kind, 2);
    view.revealReading(body, kind, "8");
    view.revealReading(body, kind === "post" ? "album" : "post", 8);
    tick();
    expect(data.publicRead).toBe("");
    view.revealReading(body, kind, 8);
    expect(data.publicRead).toBe(kind + ":8");
    document.hidden = true;
    document.dispatchEvent(new Event("visibilitychange"));
    tick();
    expect(counted).toEqual([]);
    document.hidden = false;
    document.dispatchEvent(new Event("visibilitychange"));
    tick();
    view.revealReading(body, kind, 8);
    document.dispatchEvent(new Event("swup:page:view"));
    tick();
    expect(counted).toEqual(["/api/discussions/" + kind + ":8/read"]);
  }
});

test("late unlocking never bypasses privacy settings, counting opt-out, or navigation cancellation", () => {
  for (const setting of ["dnt", "gpc", "off", "changed", "departed", "draft", "detached"]) {
    const { body, document, counter, tick, counted } = browser({
      doNotTrack: setting === "dnt" ? "1" : "0", globalPrivacyControl: setting === "gpc",
    });
    if (setting === "off") document.documentElement.dataset.countReads = "false";
    if (setting === "draft") document.dataset.lockedRead = "";
    if (setting === "detached") Object.assign(body, { isConnected: false });
    counter.watchReading();
    view.revealReading(body, "post", 8);
    if (setting === "changed") document.documentElement.dataset.countReads = "false";
    if (setting === "departed") document.dispatchEvent(new Event("swup:visit:start"));
    tick();
    expect(counted).toHaveLength(0);
  }
});

test("history arriving before or after a new save never replaces an intentional scroll or a clear", async () => {
  for (const when of ["scroll", "saving", "saved", "cleared"]) {
    const { tracker, body, puts, tick, scroll } = browser();
    const { acceptInitial, stop } = tracker.trackReading(7, 8, body);
    if (when !== "cleared") scroll(32);
    if (when === "scroll") expect(acceptInitial(68)).toBe(false);
    tick();
    const pending = when === "cleared" ? tracker.clearProgress(7, 8) : tracker.flushProgress(7);
    await settled();
    if (when === "saving") expect(acceptInitial(68)).toBe(false);
    expect(puts.map(row => row.percent)).toEqual([when === "cleared" ? 0 : 32]);
    puts[0].resolve({ success: true });
    expect(await pending).toBe(true);
    expect(acceptInitial(68)).toBe(false);
    stop();
  }
});

test("merely landing near the top does not replace a later reading position", async () => {
  const { tracker, body, puts, scroll, tick } = browser();
  const { acceptInitial, stop } = tracker.trackReading(7, 8, body);
  scroll(2);
  tick();
  expect(acceptInitial(68)).toBe(true);
  scroll(68);
  stop();
  await settled();
  expect(puts).toHaveLength(0);
});

test("a slow save cannot lose the last scroll when the reader moves to another article", async () => {
  const { tracker, body, puts, tick, scroll, document } = browser();
  const { stop } = tracker.trackReading(7, 8, body, 40);
  scroll(20);
  tick();
  await settled();
  scroll(40);
  tick();
  scroll(80);
  document.dispatchEvent(new Event("swup:visit:start"));
  stop();
  expect(puts.map(p => p.percent)).toEqual([20]);
  puts[0].resolve({ success: true });
  await settled();
  expect(puts.map(p => p.percent)).toEqual([20, 80]);
  puts[1].resolve({ success: true });
  await settled();
  scroll(90);
  tick();
  await settled();
  expect(puts).toHaveLength(2);
});

test("clearing wins over delayed and queued writes, later intentional reading can start again", async () => {
  const { tracker, body, puts, tick, scroll } = browser();
  const { stop } = tracker.trackReading(7, 8, body, 0);
  scroll(28);
  tick();
  await settled();
  scroll(59);
  tick();
  const clear = tracker.clearProgress(7, 8);
  scroll(73);
  tick();
  const drawer = tracker.flushProgress(7);
  expect(puts).toHaveLength(1);
  puts[0].resolve({ success: true });
  await settled();
  expect(puts.map(p => p.percent)).toEqual([28, 0]);
  puts[1].resolve({ success: true });
  expect(await clear).toBe(true);
  expect(await drawer).toBe(true);
  tick();
  await settled();
  expect(puts).toHaveLength(2);
  scroll(34);
  const newVisit = tracker.flushProgress(7);
  await settled();
  expect(puts[2].percent).toBe(34);
  puts[2].resolve({ success: true });
  expect(await newVisit).toBe(true);
  stop();
});

test("a queued change stops on account switch, reauthorization, or opting out", async () => {
  for (const action of ["switch", "reauthorize", "disable"]) {
    const { tracker, authStore, body, puts, tick, scroll } = browser();
    const { stop } = tracker.trackReading(7, 8, body, 0);
    scroll(26);
    tick();
    await settled();
    scroll(57);
    const drawer = tracker.flushProgress(7);
    if (action === "switch") authStore.user.id = 9;
    if (action === "reauthorize") authStore.reauthorizing = true;
    if (action === "disable") tracker.rememberProgress(7, false);
    puts[0].resolve({ success: true });
    expect(await drawer).toBe(false);
    stop();
    await settled();
    expect(puts).toHaveLength(1);
  }
});

test("a failed save can be retried without another scroll", async () => {
  const { tracker, body, puts, scroll } = browser();
  const { stop } = tracker.trackReading(7, 8, body, 0);
  scroll(32);
  for (const success of [false, true]) {
    const drawer = tracker.flushProgress(7);
    await settled();
    puts.at(-1)!.resolve({ success });
    expect(await drawer).toBe(success);
  }
  expect(puts.map(p => p.percent)).toEqual([32, 32]);
  stop();
});
