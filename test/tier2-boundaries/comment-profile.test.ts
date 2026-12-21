import { afterEach, beforeEach, expect, test } from "bun:test";
import { TestEnvironment } from "../helpers/test-env";

let env: TestEnvironment;
let admin: string;
let thread: string;
const settings = "/api/config/system";
const send = (path: string, cookie = "", data?: object, method = data ? "POST" : "GET") =>
  env.requestJson(path, {
    method,
    headers: { "Content-Type": "application/json", Cookie: cookie, "X-Shirine-Session": "cookie" },
    body: data ? JSON.stringify(data) : undefined,
  });
const save = (data: object) => send(settings, admin, data, "PUT");
const post = (cookie = "", fields: object = {}) => send(thread, cookie, { content: "Hello", ...fields });
const publicConfig = async () => (await send(settings)).data.data;
const privateConfig = async () => (await send(settings + "/admin", admin)).data.data;

beforeEach(async () => {
  env = new TestEnvironment();
  admin = (await env.createSuperadmin()).cookie;
  thread = "/api/discussions/post:" + (await env.createPost()).id;
});
afterEach(() => env.close());

test("profile names and reply references follow the account and ignore form names", async () => {
  const author = await env.createUser("writer");
  const reader = await env.createUser("reader");
  const profile = (nickname: unknown) => send("/api/user/profile", author.cookie, { nickname, expectedUserId: author.id }, "PUT");
  const stale = await send("/api/user/profile", reader.cookie, { nickname: "Stale edit", expectedUserId: author.id }, "PUT");
  expect(stale.status).toBe(409);
  expect(stale.data.code).toBe("PROFILE_ACCOUNT_CHANGED");
  expect((await send("/api/auth/me", reader.cookie)).data.user.nickname).toBe("User reader");
  const first = await post(author.cookie, { name: "Ignored", expectedAuthor: author.id });
  const reply = await post(reader.cookie, { parentId: first.data.id });
  expect([first.status, reply.status]).toEqual([201, 201]);
  const nickname = "小蓝 🌊" + "星".repeat(56);
  const updated = await profile("  " + nickname + "  ");
  expect(updated.data.user.nickname).toBe(nickname);
  expect(updated.data.token).toBeUndefined();
  for (const invalid of [null, {}, 99, " ", "x".repeat(65), "x\ny"]) expect((await profile(invalid)).status).toBe(400);
  const rows = (await send(thread, author.cookie)).data.data;
  expect(rows.find((row: any) => row.id === first.data.id)).toMatchObject({ name: nickname, mine: true });
  expect(rows.find((row: any) => row.id === reply.data.id)).toMatchObject({ replyTo: nickname, parentMine: true });
  const other = (await send(thread, reader.cookie)).data.data;
  expect(other.find((row: any) => row.id === reply.data.id)).toMatchObject({ parentMine: false, mine: true });
  expect(other.every((row: any) => !("userId" in row))).toBe(true);
  expect((await send("/api/discussions/activity", reader.cookie)).data.data[0].replyTo).toBe(nickname);
  expect((await send("/api/discussions/moderation?view=published", admin)).data.data[0].replyTo).toBe(nickname);
  expect((await send("/api/auth/me", author.cookie)).data.user.username).toBe("writer");
});

test("registration uses the same one-line name rules and defaults to username when omitted", async () => {
  const data = { username: "account_name", password: "test-password", email: "public@example.com" };
  for (const nickname of ["hidden\nline", "one\u2028two", "x".repeat(65), 123]) {
    const rejected = await send("/api/auth/register", "", { ...data, nickname });
    expect(rejected.status).toBe(400);
    expect(rejected.data.code).toBe("INVALID_NICKNAME");
  }
  const created = await send("/api/auth/register", "", data);
  expect(created.data.user.nickname).toBe(data.username);
});

test("new guests use the localized fallback, including queued replies, while old names survive", async () => {
  const root = await post("", { name: "Not a real identity", expectedAuthor: null });
  expect(root.status).toBe(201);
  const initial = (await send(thread)).data.data[0];
  expect(initial).toMatchObject({ role: "guest", name: "", mine: false, avatar: "" });
  env.d1.sqlite.query("UPDATE discussion_comments SET guest_name=? WHERE id=?").run("Past reader", root.data.id);
  const adminPath = "/api/discussions/moderation";
  await send(adminPath + "/settings", admin, { mode: "guests" }, "PUT");
  expect((await post("", { parentId: root.data.id })).status).toBe(202);
  const queued = (await send(adminPath + "?view=pending", admin)).data.data[0];
  expect(queued).toMatchObject({ name: "", role: "guest", replyTo: "Past reader" });
  expect((await send(adminPath + "/batch", admin, { action: "approve", ids: [queued.id] })).data.affected).toBe(1);
  expect((await send(thread)).data.data[0]).toMatchObject({ name: "", replyTo: "Past reader" });
});

test("a changed session cannot silently switch authors between drafting and publishing", async () => {
  const member = await env.createUser();
  for (const [cookie, expectedAuthor] of [["", member.id], [member.cookie, null], [admin, member.id]] as const) {
    const result = await post(cookie, { expectedAuthor });
    expect(result.status).toBe(409);
    expect(result.data.code).toBe("DISCUSSION_ACCOUNT_CHANGED");
  }
  expect((await send(thread)).data.total).toBe(0);
});

test("upgrading keeps existing verification until each scope is separately configured", async () => {
  const member = await env.createUser();
  env.d1.sqlite.query("INSERT INTO system_configs(key,value) VALUES ('turnstile',?)").run(
    JSON.stringify({ enabled: true, siteKey: "demo", secretKey: "private-test-value" }));
  expect(await publicConfig()).toMatchObject({ turnstileEnabled: true, commentTurnstileEnabled: true });
  expect((await privateConfig()).turnstile.commentsEnabled).toBe(true);
  expect((await save({ turnstileEnable: false })).status).toBe(200);
  expect(await publicConfig()).toMatchObject({ turnstileEnabled: false, commentTurnstileEnabled: true });
  expect((await post()).data.code).toBe("VERIFICATION_REQUIRED");
  expect((await save({ turnstileEnable: true, commentTurnstileEnabled: false })).status).toBe(200);
  expect((await post(member.cookie)).status).toBe(201);
  const login = await send("/api/auth/login", "", { username: member.username, password: "userpassword123" });
  expect(login.data.success).toBe(false);
  expect(login.data.error).toContain("Turnstile");
  expect((await save({ turnstileEnable: false })).status).toBe(200);
  expect(await publicConfig()).toMatchObject({ turnstileEnabled: false, commentTurnstileEnabled: false });
  expect(JSON.stringify(await publicConfig())).not.toContain("private-test-value");
  expect(JSON.stringify(await privateConfig())).not.toContain("private-test-value");
  expect(JSON.parse(env.d1.sqlite.query("SELECT value FROM system_configs WHERE key='turnstile'").get().value).secretKey)
    .toBe("private-test-value");
});

test("public comment verification covers posts, albums, moments and staff replying on the public site but never likes", async () => {
  const member = await env.createUser();
  const first = await post();
  expect(first.status).toBe(201);
  expect((await save({ commentTurnstileEnabled: true, turnstileSiteKey: "local" })).status).toBe(200);
  const album = await env.createAlbum();
  const moment = env.d1.sqlite.query("INSERT INTO moments(content) VALUES('Moment')").run();
  for (const path of [thread, "/api/discussions/album:" + album.id, "/api/discussions/moment:" + moment.lastInsertRowid]) {
    const response = await send(path, member.cookie, { content: "Should not post" });
    expect(response.data.code).toBe("VERIFICATION_REQUIRED");
  }
  expect((await post(admin, { parentId: first.data.id })).data.code).toBe("VERIFICATION_REQUIRED");
  expect((await send(thread + "/likes/" + first.data.id, member.cookie, { liked: true }, "PUT")).status).toBe(200);
  expect((await send(thread + "/reaction", member.cookie, { liked: true }, "PUT")).status).toBe(200);
});

test("the public reply endpoint requires valid verification even for a staff account", async () => {
  const first = await post();
  await save({ commentTurnstileEnabled: true, turnstileSiteKey: "local" });
  const fetcher = globalThis.fetch;
  const seen: string[] = [];
  globalThis.fetch = (async (url: any, init: any) => {
    expect(String(url)).toBe("https://challenges.cloudflare.com/turnstile/v0/siteverify");
    const form = init.body as FormData;
    expect(form.get("secret")).toBe(env.env.CF_TURNSTILE_SECRET!);
    const token = String(form.get("response"));
    seen.push(token);
    return Response.json({ success: token === "valid" });
  }) as typeof fetch;
  try {
    expect((await post(admin, { parentId: first.data.id, turnstileToken: "invalid" })).status).toBe(403);
    expect((await post(admin, { parentId: first.data.id, turnstileToken: "valid" })).status).toBe(201);
    expect(seen).toEqual(["invalid", "valid"]);
  } finally { globalThis.fetch = fetcher; }
});

test("only managers can change verification, masks are preserved and incomplete keys cannot enable it", async () => {
  const member = await env.createUser();
  const enabled = { commentTurnstileEnabled: true, turnstileSiteKey: "demo" };
  expect((await send(settings, member.cookie, enabled, "PUT")).status).toBe(403);
  expect((await save({ commentTurnstileEnabled: "false" })).status).toBe(400);
  expect((await save({ commentTurnstileEnabled: true })).data.code).toBe("TURNSTILE_KEYS_REQUIRED");
  env.env.CF_TURNSTILE_SECRET = "";
  expect((await save({ ...enabled, turnstileSecretKey: "••••••••" })).status).toBe(400);
  expect((await publicConfig()).commentTurnstileEnabled).toBe(false);
  expect((await save({ ...enabled, turnstileSecretKey: "test-key" })).status).toBe(200);
  expect((await save({ turnstileEnable: true, turnstileSecretKey: "••••••••" })).status).toBe(200);
  expect((await privateConfig()).turnstile).toMatchObject({ enabled: true, commentsEnabled: true, secretKey: "••••••••" });
  expect((await save({ turnstileSiteKey: "" })).status).toBe(400);
  expect((await publicConfig()).turnstileSiteKey).toBe("demo");
});
