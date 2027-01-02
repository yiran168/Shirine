import { afterEach, beforeEach, it, expect } from "bun:test";
import { createTestEnv, type TestEnvironment } from "../helpers/test-env";
import { TOTP, Secret } from "otpauth";
let e: TestEnvironment;
beforeEach(() => {
  e = createTestEnv();
});
afterEach(() => e.close());
const send = (path: string, data?: unknown, cookie = "", method = data ? "POST" : "GET") =>
  e.requestJson("/api/auth/" + path, {
    method,
    headers: { Cookie: cookie, "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
const creds = { username: "operator", password: "local-guard-pass" };
it("lists and revokes only a different session owned by the same account", async () => {
  await e.createUser(creds.username, creds.password);
  const a = await send("login", creds),
    b = await send("login", creds);
  const cookie = "shirine_token=" + a.data.token;
  const rows = (await send("devices", undefined, cookie)).data.data;
  expect(rows.length).toBe(2);
  expect(rows[0].current).toBe(1);
  expect(rows[0].jti).toBeUndefined();
  const other = await e.createUser();
  const remove = (n: number, c: string) => send("devices/" + n, undefined, c, "DELETE");
  expect((await remove(rows[1].id, other.cookie)).status).toBe(409);
  expect((await remove(rows[0].id, cookie)).status).toBe(409);
  expect((await remove(rows[1].id, cookie)).status).toBe(200);
  expect((await send("me", undefined, "shirine_token=" + b.data.token)).status).toBe(401);
  expect((await send("me", undefined, cookie)).status).toBe(200);
});
it("enrolls on proof, invalidates old sessions and consumes each recovery code once", async () => {
  const a = await e.createSuperadmin(creds.username, creds.password);
  const manage = (action: string, d = {}) => send("factors/manage", { ...creds, action, ...d }, a.cookie);
  const first = await manage("begin");
  expect(first.status).toBe(200);
  const code = new TOTP({ secret: Secret.fromBase32(first.data.secret) }).generate();
  const r = await manage("enable", { id: first.data.id, code });
  expect(r.data.codes.length).toBe(8);
  expect((await send("me", undefined, a.cookie)).status).toBe(401);
  const login = async () => {
    const l = await send("login", creds);
    expect(l.data.code).toBe("SECOND_FACTOR");
    expect(l.headers.get("set-cookie")).toBeNull();
    return l.data.id;
  };
  const proof = { id: await login(), code: r.data.codes[0] };
  const ok = await send("factors/complete", proof);
  expect(ok.status).toBe(200);
  expect((await send("factors/complete", proof)).status).toBe(403);
  expect((await send("factors/complete", { ...proof, id: await login() })).status).toBe(403);
  expect((await send("me", undefined, "shirine_token=" + ok.data.token)).status).toBe(200);
});
