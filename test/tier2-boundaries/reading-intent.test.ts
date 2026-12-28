import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { readerHeaders } from "../../client/src/services/api";

const ts = createRequire(import.meta.resolve("../../client/package.json"))("typescript");
function compile(path: string) {
  const source = readFileSync(new URL("../../client/src/" + path, import.meta.url), "utf8");
  return ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
}
const store = compile("stores/reading.svelte.ts");
const handler = compile("utils/reading-action.ts");

type Session = { id: number } | null;
function fixture(user: Session = { id: 1 }) {
  const calls: { path: string; reader?: string; resolve: (r: object) => void }[] = [];
  const session = Promise.withResolvers<boolean>();
  const notifications: string[] = [];
  const timers = new Set<() => void>();
  const document = new EventTarget();
  const window = Object.assign(new EventTarget(), {
    location: { href: "/posts/one" },
    setTimeout(fn: () => void) { timers.add(fn); return fn; },
    clearTimeout(fn: () => void) { timers.delete(fn); },
  });
  const authStore = {
    user, subscribe() {}, async init() { return false; }, refreshUpdates() {},
    openAuthModal() { notifications.push("login"); },
  };
  const request = (path: string, options: RequestInit) => new Promise<object>(resolve => calls.push({
    path, reader: new Headers(options.headers).get("X-Shirine-Reader") ?? undefined, resolve,
  }));
  const imports: Record<string, object> = {
    "../services/api": { request, readerHeaders },
    "./auth": { authStore },
    "../stores/auth": { authStore, initialSession: session.promise },
    "./snackbar": { showSnackbar(message: string) { notifications.push(message); } },
  };
  const identity = (value: unknown) => value;
  function execute(code: string) {
    const exports = {};
    // Exercise the production state transitions with manually ordered network
    // responses. Only Svelte's view invalidation and the browser are stubbed.
    runInNewContext(code, {
      exports, window, document, AbortController, AbortSignal,
      $state: Object.assign(identity, { raw: identity }), require: (path: string) => imports[path],
    });
    return exports;
  }
  const state = execute(store) as typeof import("../../client/src/stores/reading.svelte");
  imports["../stores/reading.svelte"] = state;
  const { readingAction } = execute(handler) as typeof import("../../client/src/utils/reading-action");
  const attributes = new Map<string, string>();
  const button = {
    isConnected: true,
    setAttribute(key: string, value: string) { attributes.set(key, value); },
    removeAttribute(key: string) { attributes.delete(key); },
  } as unknown as HTMLButtonElement;
  const tap = () => readingAction(button, "retry", () => { notifications.push("open"); });
  return { reading: state.reading, shelf: state.shelf, calls, document, authStore, session, notifications, timers, tap, attributes };
}
const empty = { success: true, userId: 1, saved: [], follows: [], percent: 0 };

test("requests bind private shelf operations to the active viewer and keep public series anonymous", async () => {
  const { reading, authStore, calls } = fixture();
  const list = reading("account/ledger");
  const series = reading("series/7");
  const clear = reading("progress", { id: 7, percent: 0 });
  authStore.user = { id: 2 };
  const saved = reading("saved", { id: 7, kind: "post", enabled: true });
  expect(calls.map(call => call.reader)).toEqual(["1", undefined, "1", "2"]);
  for (const call of calls) call.resolve({ success: true });
  await Promise.all([list, series, clear, saved]);
});

test("an older article read cannot undo a successful save, but still provides the new reading position", async () => {
  for (const save of [false, true]) {
    const { shelf, calls } = fixture();
    const initial = shelf.load(1, 2);
    calls[0].resolve(empty);
    await initial;
    const write = save ? shelf.save("post", 2, "Notes") : shelf.subscribe("series", 3, true);
    const next = shelf.load(1, 4, true);
    const drawer = shelf.settled(1);
    calls[1].resolve({ success: true });
    expect(await write).toBe(true);
    const other = { kind: "post", id: 4, folder: "Other" };
    calls[2].resolve({ ...empty, saved: [other], follows: [{ kind: "moments", id: 0 }], percent: 58 });
    expect(await next).toBe(58);
    expect(await drawer).toBe(true);
    expect(shelf.saved).toEqual(save ? [{ kind: "post", id: 2, folder: "Notes" }] : [other]);
    expect(shelf.follows).toEqual(save ? [{ kind: "moments", id: 0 }] : [{ kind: "series", id: 3 }]);
    expect(calls).toHaveLength(3);
  }
});

test("drawer waits for in-flight changes and invalidated writes cannot overwrite a new session", async () => {
  const { shelf, calls } = fixture();
  const ready = shelf.load(1);
  calls[0].resolve(empty);
  await ready;
  const late = shelf.subscribe("moments", 0, true);
  const drawer = shelf.settled(1);
  let finished = false;
  void drawer.then(() => { finished = true; });
  await Promise.resolve();
  await Promise.resolve();
  expect(finished).toBe(false);
  shelf.reset();
  const login = shelf.load(1);
  calls[2].resolve(empty);
  await login;
  const current = shelf.save("post", 4, "");
  calls[1].resolve({ success: true });
  expect(await late).toBe(false);
  expect(shelf.busy).toBe(true);
  expect(shelf.follows).toEqual([]);
  calls[3].resolve({ success: true });
  expect(await current).toBe(true);
  expect(await drawer).toBe(false);
  expect(shelf.busy).toBe(false);
});

test("a delayed session opens exactly the applicable reader action and never guesses a login failure", async () => {
  for (const role of ["guest", "member", "unavailable", "dismissed", "switched"]) {
    const f = fixture(null);
    const done = f.tap();
    expect(f.attributes.get("aria-busy")).toBe("true");
    expect(f.notifications).toEqual([]);
    if (role === "dismissed") f.document.dispatchEvent(new Event("swup:visit:start"));
    if (role === "member" || role === "switched") f.authStore.user = { id: 1 };
    f.session.resolve(role !== "unavailable");
    if (role === "member" || role === "switched") {
      await new Promise(resolve => setTimeout(resolve, 0));
      if (role === "switched") f.authStore.user = { id: 2 };
      f.calls[0].resolve(empty);
    }
    await done;
    expect(f.notifications).toEqual(
      role === "guest" ? ["login"] : role === "member" ? ["open"] : role === "unavailable" ? ["retry"] : [],
    );
    expect(f.attributes.size).toBe(0);
    expect(f.timers.size).toBe(0);
  }
});
