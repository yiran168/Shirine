import { expect, test } from "bun:test";
import { cursorStyles, defaultCursorEffect, readCursorEffect, validCursorEffect } from "../../shared/cursor-effect";
import { cursorKey, publishCursorPreference, saveCursorPreference, watchCursorPreferences } from "../../client/src/utils/cursor-effects";
import { createTestEnv } from "../helpers/test-env";

const sample = { enabled: true, style: "stars", intensity: 43 };
const invalid = [null, 9, {}, [], "stars", { ...sample, style: "url(my-image)" }, { ...sample, enabled: "false" },
  { ...sample, css: "a" }, { ...sample, intensity: 0 }, { ...sample, intensity: 101 }, { ...sample, intensity: 2.5 }];

test("corrupt local settings cannot enable an effect or inject arbitrary attributes", () => {
  expect(defaultCursorEffect()).toEqual({ enabled: false, style: "white", intensity: 40 });
  for (const value of invalid) {
    expect(validCursorEffect(value)).toBe(false);
    expect(readCursorEffect(value)).toEqual(defaultCursorEffect());
  }
  for (const style of cursorStyles) for (const intensity of [1, 100]) {
    const value = { ...sample, style, intensity };
    expect(readCursorEffect(value)).toEqual(value);
    expect(readCursorEffect(value)).not.toBe(value);
  }
});

test("readers can opt out, follow new defaults on navigation and keep admin preferences independent", () => {
  const originals = ["window", "document"].map(key =>
    [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
  const store = new Map<string, string>();
  const browser = Object.assign(new EventTarget(), {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    },
  });
  const initial = defaultCursorEffect();
  const updated = { ...initial, enabled: true, style: "ripple" as const };
  const carrier = { dataset: { cursorEffect: JSON.stringify(sample) } };
  const doc = Object.assign(new EventTarget(), { getElementById: () => carrier });
  const change = (key: string, newValue: string | null) =>
    browser.dispatchEvent(Object.assign(new Event("storage"), { key, newValue }));
  try {
    Object.defineProperty(globalThis, "window", { configurable: true, value: browser });
    Object.defineProperty(globalThis, "document", { configurable: true, value: doc });
    store.set(cursorKey.guest, "{");
    let site = initial;
    let current = initial;
    let dashboard = initial;
    const stop = watchCursorPreferences("guest", (pref, defaults) => {
      if (defaults) site = defaults;
      current = pref ?? site;
    });
    const stopAdmin = watchCursorPreferences("admin", pref => { dashboard = pref ?? initial; });
    expect(current).toEqual(sample);
    expect(dashboard).toEqual(initial);
    saveCursorPreference("guest", initial);
    saveCursorPreference("admin", updated);
    browser.dispatchEvent(new Event("pageshow"));
    expect(current).toEqual(initial);
    expect(dashboard).toEqual(updated);
    change(cursorKey.site, JSON.stringify(updated));
    expect(current).toEqual(initial);
    expect(site).toEqual(updated);
    change(cursorKey.site, "bad");
    change(cursorKey.site, null);
    expect(carrier.dataset.cursorEffect).toBe(JSON.stringify(updated));
    saveCursorPreference("guest", null);
    change(cursorKey.guest, null);
    expect(current).toEqual(updated);
    carrier.dataset.cursorEffect = JSON.stringify(sample);
    doc.dispatchEvent(new Event("swup:page:view"));
    expect(current).toEqual(sample);
    expect(dashboard).toEqual(updated);
    publishCursorPreference(updated);
    expect(store.has(cursorKey.site)).toBe(false);
    stop();
    stopAdmin();
    store.clear();
    change(cursorKey.site, JSON.stringify(updated));
    browser.dispatchEvent(new Event("pageshow"));
    expect(current).toEqual(sample);
    expect(dashboard).toEqual(updated);
  } finally {
    for (const [key, desc] of originals) {
      if (desc) Object.defineProperty(globalThis, key, desc);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});

test("only an administrator can set public defaults, independent of personal and dashboard preferences", async () => {
  const env = createTestEnv();
  const admin = await env.createSuperadmin();
  const headers = { Authorization: `Bearer ${admin.token}`, "Content-Type": "application/json" };
  const url = "/api/config/site";
  const get = async () => (await env.requestJson(url)).data.data;
  const put = (body: object, authorize = true) => env.requestJson(url, {
    method: "PUT", body: JSON.stringify(body), headers: authorize ? headers : { "Content-Type": "application/json" },
  });
  expect((await get()).cursorEffect).toEqual(defaultCursorEffect());
  expect((await put({ cursorEffect: sample }, false)).status).toBe(401);
  expect((await get()).site.cursorEffect).toEqual(defaultCursorEffect());
  for (const style of cursorStyles) {
    const cursorEffect = { ...sample, style };
    expect((await put({ cursorEffect })).status).toBe(200);
    expect((await put({ themeHue: 240, liquidGlassMode: "crystal" })).status).toBe(200);
    const data = await get();
    expect(data.cursorEffect).toEqual(cursorEffect);
    expect(data.site.cursorEffect).toEqual(cursorEffect);
    expect(data.liquidGlassMode).toBe("crystal");
  }
  for (const body of [{ site: { cursorEffect: sample } }, { domain: "site", config: { cursorEffect: { ...sample, enabled: false } } }]) {
    expect((await put(body)).status).toBe(200);
    expect((await get()).cursorEffect).toEqual(body.site?.cursorEffect ?? body.config?.cursorEffect);
  }
  const before = await get();
  for (const cursorEffect of invalid) {
    for (const req of [{ cursorEffect }, { site: { cursorEffect } }, { domain: "site", config: { cursorEffect } }]) {
      const res = await put({ ...req, title: "Do not commit" });
      expect(res.status).toBe(400);
      expect(res.data.code).toBe("INVALID_CURSOR_EFFECT");
    }
  }
  expect(await get()).toEqual(before);
});
