import { expect, test } from "bun:test";
import { authApi, userApi } from "../../client/src/services/api";
import { browserStorage } from "../../client/src/utils/browser-storage";
import { TestEnvironment } from "../helpers/test-env";

test("cookie sessions can read, log in, update passwords and log out when local storage is blocked", async () => {
  const keys = ["window", "document", "localStorage", "fetch"] as const;
  const original = keys.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
  const calls: Array<{ url: string; options: RequestInit }> = [];
  try {
    Object.defineProperty(globalThis, "window", { configurable: true, value: {} });
    Object.defineProperty(globalThis, "document", { configurable: true, value: { cookie: "" } });
    Object.defineProperty(globalThis, "localStorage", { configurable: true, get() { throw new DOMException("Storage disabled", "SecurityError"); } });
    Object.defineProperty(globalThis, "fetch", { configurable: true, value: async (url: string, options: RequestInit) => {
      calls.push({ url, options });
      return Response.json({ success: true, token: "cookie-session", user: { id: 1 } });
    } });
    expect((await authApi.me()).success).toBe(true);
    expect((await authApi.login({ username: "cookie_user", password: "password123" })).success).toBe(true);
    expect((await userApi.updateProfile({ oldPassword: "password123", newPassword: "changed123" })).success).toBe(true);
    expect((await authApi.logout()).success).toBe(true);
    expect(calls.map(call => call.url)).toEqual(["/api/auth/me", "/api/auth/login", "/api/user/profile", "/api/auth/logout"]);
    expect(calls.every(call => call.options.credentials === "include")).toBe(true);
    expect(calls.every(call => !(call.options.headers as any).Authorization)).toBe(true);
    expect(calls.every(call => new Headers(call.options.headers).get("X-Shirine-Session") === "cookie")).toBe(true);
  } finally {
    for (const [key, descriptor] of original) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});

test("the browser session cookie survives profile changes and is revoked on logout without echoing a JWT", async () => {
  const env = new TestEnvironment();
  try {
    const origin = "https://blog.example";
    const account = { username: "cookie_reader", email: "reader@example.org", password: "password123" };
    let cookie = "";
    const change = (path: string, body: object, method = "POST") => env.requestJson(origin + "/api/" + path, {
      method, headers: { Origin: origin, Cookie: cookie, "Content-Type": "application/json", "X-Shirine-Session": "cookie" },
      body: JSON.stringify(body),
    });
    for (const response of [await change("auth/register", account), await change("auth/login", account)]) {
      expect(response.data.success).toBe(true);
      expect(response.data).not.toHaveProperty("token");
      const setCookie = response.headers.get("Set-Cookie")!;
      expect(setCookie).toContain("HttpOnly");
      expect(setCookie).toContain("Secure");
      expect(setCookie).toContain("SameSite=Lax");
      cookie = setCookie.split(";")[0];
    }
    const profile = await change("user/profile", { oldPassword: account.password, newPassword: "updated-1234" }, "PUT");
    expect(profile.data.success).toBe(true);
    expect(profile.data).not.toHaveProperty("token");
    const me = () => env.requestJson(origin + "/api/auth/me", { headers: { Cookie: cookie } });
    expect((await me()).status).toBe(401);
    cookie = profile.headers.get("Set-Cookie")!.split(";")[0];
    expect((await me()).data.user.username).toBe(account.username);
    expect((await change("auth/logout", {})).status).toBe(200);
    expect((await me()).status).toBe(401);
    const legacy = await env.requestJson(origin + "/api/auth/login", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: account.username, password: "updated-1234" }),
    });
    expect(typeof legacy.data.token).toBe("string");
    await env.d1.prepare("INSERT INTO system_configs(key,value) VALUES('turnstile',?)")
      .bind(JSON.stringify({ enabled: true, siteKey: "test" })).run();
    expect((await change("auth/register", account)).data.error).toContain("Turnstile");
  } finally {
    env.close();
  }
});

test("the Astro dev proxy is allowed locally and never implicitly trusted in production", async () => {
  const env = new TestEnvironment();
  try {
    const user = await env.createUser("local_reader");
    const checkin = (host: string, port = 4321) => env.request(host + "/api/user/checkin", {
      method: "POST", headers: { Cookie: user.cookie, Origin: "http://127.0.0.1:" + port },
    });
    expect((await checkin("http://127.0.0.1:11498", 4322)).status).toBe(403);
    expect((await checkin("http://127.0.0.1:11498")).status).toBe(200);
    env.env.ENVIRONMENT = "production";
    const rejected = await checkin("https://blog.example");
    expect(rejected.status).toBe(403);
    expect(rejected.headers.get("access-control-allow-origin")).toBeNull();
    expect((await checkin("http://127.0.0.1:11498")).status).toBe(403);
  } finally {
    env.close();
  }
});

test("blocked preferences work for the current page without leaking into SSR", () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "window");
  try {
    const browser = { get localStorage() { throw new DOMException("Blocked", "SecurityError"); } };
    Object.defineProperty(globalThis, "window", { configurable: true, value: browser });
    expect(browserStorage.getItem("audit-theme")).toBeNull();
    browserStorage.setItem("audit-theme", "dark");
    expect(browserStorage.getItem("audit-theme")).toBe("dark");
    Reflect.deleteProperty(globalThis, "window");
    expect(browserStorage.getItem("audit-theme")).toBeNull();
    browserStorage.setItem("audit-theme", "light");
    Object.defineProperty(globalThis, "window", { configurable: true, value: browser });
    expect(browserStorage.getItem("audit-theme")).toBe("dark");
    browserStorage.removeItem("audit-theme");
    expect(browserStorage.getItem("audit-theme")).toBeNull();
  } finally {
    if (original) Object.defineProperty(globalThis, "window", original); else Reflect.deleteProperty(globalThis, "window");
  }
});
