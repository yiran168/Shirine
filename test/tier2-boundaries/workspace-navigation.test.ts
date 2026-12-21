import { expect, test } from "bun:test";
import { createWorkspaceSwitch, isWorkbench, workspaceLink, workspaceModule } from "../../client/src/utils/workspace-navigation";

const user = { id: 7, role: "admin", workspaceAccess: "manage" };
const success = { success: true, user };

test("admin AI has its own exact pathname and never matches a reader or editor", () => {
  expect(["/admin/ai", "/admin/ai/"].every(isWorkbench)).toBe(true);
  for (const path of ["/admin", "/admin/write/post/3/", "/admin/ai/preview", "/admin/AI/", "/blog/admin/ai/"]) {
    expect(isWorkbench(path)).toBe(false);
  }
});

test("only ordinary same-site workspace links use the persistent admin shell", () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "HTMLAnchorElement");
  const base = new URL("https://blog.example/admin/?lang=ja");
  class Link {
    href = new URL("/admin/ai/?lang=ja", base).href;
    target = "";
    download = false;
    hasAttribute(key: string) { return key === "download" && this.download; }
  }
  try {
    Object.defineProperty(globalThis, "HTMLAnchorElement", { value: Link, configurable: true });
    const anchor = new Link();
    const click = (overrides = {}, from = base) => workspaceLink(
      { button: 0, currentTarget: anchor, ...overrides } as unknown as MouseEvent, from,
    );
    expect(click()?.href).toBe(anchor.href);
    expect(click({}, new URL("/admin/write/post/3/", base))?.href).toBe(anchor.href);
    expect(click({}, new URL(anchor.href))).toBeNull();
    for (const flag of ["metaKey", "ctrlKey", "altKey", "shiftKey", "defaultPrevented"]) {
      expect(click({ [flag]: true })).toBeNull();
    }
    expect(click({ button: 1 })).toBeNull();
    expect(click({ currentTarget: null })).toBeNull();
    anchor.target = "_blank";
    expect(click()).toBeNull();
    anchor.target = "_self";
    anchor.download = true;
    expect(click()).toBeNull();
    anchor.download = false;
    for (const dest of ["https://elsewhere.example/admin/ai/", "/admin/ai/#help", "/admin/write/post/3/", "/admin/"]) {
      anchor.href = new URL(dest, base).href;
      expect(click()).toBeNull();
    }
    expect(click({}, new URL("/admin/ai/", base))?.href).toBe(anchor.href);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, "HTMLAnchorElement", descriptor);
    else Reflect.deleteProperty(globalThis, "HTMLAnchorElement");
  }
});

test("reopening a failed workspace restores only missing styles before the view can mount", async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "document");
  const links = new Set<Sheet>();
  class Sheet {
    // A failed load may still expose a stylesheet in the CSSOM.
    sheet = {};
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
  const missing = new Sheet("/_astro/Workbench.css");
  links.add(other);
  const head = { querySelectorAll: () => [...links], appendChild: (link: Sheet) => links.add(link) };
  try {
    Object.defineProperty(globalThis, "document", { value: { head }, configurable: true });
    const module = { default: "ready" };
    let attempts = 0;
    const open = workspaceModule(async () => {
      if (++attempts === 1) {
        links.add(shared);
        links.add(missing);
        throw new Error("CSS unavailable");
      }
      return module;
    });
    const first = open();
    expect(open()).toBe(first);
    await expect(first).rejects.toThrow("CSS unavailable");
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
    expect([...links]).toEqual([other, shared, working]);
    expect(attempts).toBe(1);
    working.onload!();
    expect(await retry).toBe(module);
    expect(open()).toBe(module);
    expect(attempts).toBe(2);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, "document", descriptor);
    else Reflect.deleteProperty(globalThis, "document");
  }
});

test("workspace switches require a fresh check of the same management account", async () => {
  const calls: boolean[] = [];
  let count = 0;
  const change = createWorkspaceSwitch(async () => { count++; return success; }, async ai => calls.push(ai));
  for (const access of ["read", "edit", "unknown", undefined]) {
    expect(await change.open({ ...user, workspaceAccess: access }, true)).toBe("changed");
  }
  expect(count).toBe(0);
  expect(await change.open(user, true)).toBe("ready");
  expect(await change.open(user, false)).toBe("ready");
  expect(count).toBe(2);
  expect(calls).toEqual([true, false]);
  for (const result of [
    { success: true, user: { ...user, id: 99 } },
    { success: true, user: { ...user, role: "superadmin" } },
    { success: true, user: { ...user, workspaceAccess: "edit" } },
    { success: true, user: undefined },
    { success: false, httpStatus: 401 },
    { success: false, httpStatus: 403 },
  ]) {
    const invalid = createWorkspaceSwitch(async () => result, async ai => calls.push(ai));
    expect(await invalid.open(user, true)).toBe("changed");
  }
  expect(calls).toHaveLength(2);
});

test("a cancelled or late workspace check cannot start a private download", async () => {
  const delayed = Promise.withResolvers<typeof success>();
  const signals: AbortSignal[] = [];
  const calls: boolean[] = [];
  const change = createWorkspaceSwitch(signal => {
    signals.push(signal);
    return signals.length === 1 ? delayed.promise : Promise.resolve(success);
  }, async ai => calls.push(ai));
  const stale = change.open(user, true);
  expect(await change.open(user, false)).toBe("ready");
  expect(signals[0].aborted).toBe(true);
  delayed.resolve(success);
  expect(await stale).toBe("cancelled");
  expect(calls).toEqual([false]);
});

test("an interrupted import never replaces the restored workspace", async () => {
  for (const fail of [true, false]) {
    const download = Promise.withResolvers<void>();
    const change = createWorkspaceSwitch(async () => success, () => download.promise);
    const result = change.open(user, true);
    await Promise.resolve();
    change.cancel();
    if (fail) download.reject(new Error("delayed error"));
    else download.resolve();
    expect(await result).toBe("cancelled");
  }
});

test("an unreachable session can be retried without issuing any mutation", async () => {
  let checks = 0, downloads = 0;
  const change = createWorkspaceSwitch(async () => {
    if (++checks === 1) throw new Error("offline");
    if (checks === 2) return { success: false, httpStatus: 503 };
    return success;
  }, async () => { if (++downloads === 1) throw new Error("bundle unavailable"); });
  expect(await change.open(user, true)).toBe("offline");
  expect(await change.open(user, true)).toBe("offline");
  expect(downloads).toBe(0);
  expect(await change.open(user, true)).toBe("asset");
  expect(await change.open(user, true)).toBe("ready");
  expect(downloads).toBe(2);
});
