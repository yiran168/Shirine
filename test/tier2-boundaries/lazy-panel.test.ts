import { expect, test } from "bun:test";
import { lazyPanel, panelEntry } from "../../client/src/utils/lazy-panel";

test("reopening a failed panel restores only missing styles before the view can mount", async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "document");
  const locationDescriptor = Object.getOwnPropertyDescriptor(globalThis, "location");
  const links = new Set<Sheet>();
  class Sheet {
    // A failed load may still expose a stylesheet in the CSSOM.
    sheet = {};
    rel = "stylesheet";
    attrs = new Set<string>();
    setAttribute(name: string) { this.attrs.add(name); }
    constructor(public href: string, private loaded = false) {}
    addEventListener(type: string, fn: () => void) {
      if (type === "load" && this.loaded) queueMicrotask(fn);
    }
    get isConnected() { return links.has(this); }
    cloneNode() { return new Sheet(this.href); }
    replaceWith(link: Sheet) { links.delete(this); links.add(link); }
    onload?: () => void;
    onerror?: () => void;
  }
  const other = new Sheet("/_astro/Other.css");
  const shared = new Sheet("/_astro/Shared.css", true);
  const origin = "https://blog.example";
  const script = new Sheet(origin + "/_astro/Workbench.Abcdef.js", true);
  script.rel = "modulepreload";
  const missing = new Sheet("/_astro/Workbench.css");
  links.add(other);
  const head = { querySelectorAll: () => [...links], appendChild: (link: Sheet) => links.add(link) };
  try {
    Object.defineProperty(globalThis, "document", { value: { head }, configurable: true });
    Object.defineProperty(globalThis, "location", { value: { origin }, configurable: true });
    const module = { default: "ready" };
    let attempts = 0;
    const failures: unknown[] = [];
    const open = lazyPanel("Workbench", async () => {
      if (++attempts === 1) {
        links.add(shared);
        links.add(script);
        links.add(missing);
        throw new Error("CSS unavailable");
      }
      return module;
    }, error => failures.push(error));
    const first = open();
    expect(open()).toBe(first);
    await expect(first).rejects.toThrow("CSS unavailable");
    expect(missing.attrs.has("data-shirine-panel-style")).toBe(true);
    expect(other.attrs.size).toBe(0);
    expect(script.attrs.size).toBe(0);
    const failed = open();
    expect(links.has(missing)).toBe(false);
    const replacement = [...links].at(-1)!;
    expect(replacement.href).toBe(missing.href);
    replacement.onerror!();
    await expect(failed).rejects.toThrow("Workbench.css");
    expect(attempts).toBe(1);
    const retry = open();
    expect(open()).toBe(retry);
    const working = [...links].at(-1)!;
    expect(links.has(replacement)).toBe(false);
    expect([...links]).toEqual([other, shared, script, working]);
    expect(attempts).toBe(1);
    working.onload!();
    expect(await retry).toBe(module);
    expect(open()).toBe(module);
    expect(attempts).toBe(2);
    expect(failures.map(String)).toEqual(["Error: CSS unavailable", "Error: Unable to preload CSS for /_astro/Workbench.css"]);
  } finally {
    if (locationDescriptor) Object.defineProperty(globalThis, "location", locationDescriptor);
    else Reflect.deleteProperty(globalThis, "location");
    if (descriptor) Object.defineProperty(globalThis, "document", descriptor);
    else Reflect.deleteProperty(globalThis, "document");
  }
});

test("a rejected account panel clears only its own request and never retries on its own", async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "document");
  try {
    const head = { querySelectorAll: () => [] };
    Object.defineProperty(globalThis, "document", { value: { head }, configurable: true });
    const missing = new TypeError("Failed to fetch dynamically imported module");
    const failures: unknown[] = [];
    let imports = 0;
    const auth = { default: "auth" };
    const avatar = { default: "avatar" };
    const openAuth = lazyPanel("AuthModal", async () => {
      if (++imports === 1) throw missing;
      return auth;
    }, error => failures.push(error));
    const openAvatar = lazyPanel("AvatarModal", async () => avatar);
    const first = openAuth();
    expect(openAuth()).toBe(first);
    expect(await openAvatar()).toBe(avatar);
    await expect(first).rejects.toBe(missing);
    expect(failures).toEqual([missing]);
    expect(imports).toBe(1);
    const retry = openAuth();
    expect(openAuth()).toBe(retry);
    expect(await retry).toBe(auth);
    expect(openAuth()).toBe(auth);
    expect(openAvatar()).toBe(avatar);
    expect(imports).toBe(2);
    expect(failures).toEqual([missing]);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, "document", descriptor);
    else Reflect.deleteProperty(globalThis, "document");
  }
});

test("only the exact same-origin build entry can supply a panel retry", () => {
  const origin = "https://blog.example";
  const path = "/_astro/AuthModal.Nu5-C_mL.js";
  expect(panelEntry("AuthModal", origin + path, origin)).toBe(path);
  expect(panelEntry("Workbench", origin + "/_astro/Workbench.AbCdE.js", origin)).toBe("/_astro/Workbench.AbCdE.js");
  for (const href of [
    path, "https://other.example" + path, origin + ".test" + path, origin + ":8080" + path,
    origin + "/_astro/AvatarModal.Nu5-C_mL.js", origin + "/_astro/AuthModal.js", origin + path + "?token=test",
    origin + path + "#hash", origin + path + "/more", origin + path + "x", origin + "/assets" + path,
    origin + "/_astro/AuthModal.a/../Nu5-C_mL.js", origin + "/_astro/AuthModal.Nu5-C_mL.css",
  ]) expect(panelEntry("AuthModal", href, origin)).toBeUndefined();
});

test("admin imports accept exact hyphenated entry names and reject other panels and URL suffixes", () => {
  const origin = "https://blog.example";
  for (const name of ["account-settings", "rich-editor", "Series", "EditionCenter"] as const) {
    const entry = "/_astro/" + name + ".Ab_12-xy.js";
    expect(panelEntry(name, origin + entry, origin)).toBe(entry);
    for (const href of [
      "https://static.example" + entry,
      origin + entry + "?retry=1",
      origin + entry + "#skip",
      origin + entry.replace(name, name + "-old"),
      origin + entry.replace(name, "a-" + name),
      origin + entry.replace(name, "WritingEditor"),
      origin + entry.replace("-", "%2D"),
    ]) expect(panelEntry(name, href, origin)).toBeUndefined();
  }
});
