import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { authApi } from "../../client/src/services/api";

const source = readFileSync(new URL("../../client/src/utils/initial-session.js", import.meta.url), "utf8");
const key = Symbol.for("shirine.initial-session");

function boot(admin = false, failure = false) {
  const calls: { path: string; options: RequestInit }[] = [];
  const fetch = async (path: string, options: RequestInit) => {
    calls.push({ path, options });
    if (failure) throw new TypeError("unreachable");
    return Response.json({ success: true, path });
  };
  const window = Object.assign(new EventTarget(), { fetch }) as EventTarget & {
    [key]?: (path: string) => Promise<Response | null> | undefined;
  };
  let timer: (() => void) | undefined;
  function start() {
    runInNewContext(source, {
      window, fetch, AbortController,
      document: { currentScript: { hasAttribute: (name: string) => admin && name === "data-admin-session" } },
      setTimeout(fn: () => void) { timer = fn; },
      clearTimeout() { timer = undefined; },
    });
  }
  start();
  return { calls, window, start, take: window[key]!, expire: () => timer?.() };
}

test("only the document's own cookie checks are started early, at most once each", async () => {
  for (const admin of [true, false]) {
    const { calls, window, take, start } = boot(admin);
    start();
    expect(calls.map(c => c.path)).toEqual(admin ? ["/api/auth/me", "/api/auth/setup/status"] : ["/api/auth/me"]);
    for (const { options } of calls) {
      expect(options).toMatchObject({
        credentials: "include", cache: "no-store", mode: "same-origin",
        headers: { "X-Shirine-Session": "cookie" },
      });
      expect(options.body).toBeUndefined();
      expect(options.method ?? "GET").toBe("GET");
    }
    expect(take("/auth/other")).toBeUndefined();
    expect(await (await take("/auth/me"))!.json()).toEqual({ success: true, path: "/api/auth/me" });
    expect(take("/auth/me")).toBeUndefined();
    if (admin) expect(await take("/auth/setup/status")).toBeInstanceOf(Response);
    expect(window[key]).toBeUndefined();
    window.dispatchEvent(new Event("pagehide"));
    expect(calls.every(c => !c.options.signal?.aborted)).toBe(true);
  }
});

test("navigation, expired hints and account changes cancel only unclaimed results", async () => {
  for (const reason of ["pagehide", "expire", "shirine_token", "shirine-session-change", null]) {
    const { window, take, calls, expire } = boot(true);
    const active = take("/auth/me");
    window.dispatchEvent(Object.assign(new Event("storage"), { key: "theme" }));
    expect(window[key]).toBe(take);
    if (reason === "expire") expire();
    else if (reason === "pagehide") window.dispatchEvent(new Event("pagehide"));
    else window.dispatchEvent(Object.assign(new Event("storage"), { key: reason }));
    expect(window[key]).toBeUndefined();
    expect(calls[0].options.signal?.aborted).toBe(false);
    expect(calls[1].options.signal?.aborted).toBe(true);
    expect(take("/auth/setup/status")).toBeUndefined();
    expect(await active).toBeInstanceOf(Response);
  }
});

test("a failed early request permits a clean retry and can never grant access", async () => {
  expect(await boot(false, true).take("/auth/me")).toBeNull();
  const original = globalThis.fetch;
  try {
    for (const [status, body] of [[503, { success: true, user: { id: 2 } }], [200, null], [200, false]] as const) {
      globalThis.fetch = (async () => Response.json(body, { status })) as typeof fetch;
      expect((await authApi.initialUser()).success).toBe(false);
      expect((await authApi.getSetupStatus()).success).toBe(false);
    }
  } finally { globalThis.fetch = original; }
});
