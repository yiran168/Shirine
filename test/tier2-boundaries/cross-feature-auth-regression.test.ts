import { afterEach, beforeEach, expect, setSystemTime, test } from "bun:test";
import { TestEnvironment } from "../helpers/test-env";
import { signedMediaUrl } from "../../server/src/core/media-access";

let env: TestEnvironment;
beforeEach(() => { env = new TestEnvironment(); });
afterEach(() => { env.close(); setSystemTime(); });
const json = (body: unknown, cookie = ""): RequestInit => ({ method: "POST", headers: { "Content-Type": "application/json", Cookie: cookie }, body: JSON.stringify(body) });
const timezone = (zone: string) => env.d1.sqlite.query("INSERT INTO site_configs (key,value) VALUES ('site',?)").run(JSON.stringify({ timeZone: zone }));

const login = (username: string, password: string) => env.requestJson("/api/auth/login", json({ username, password }));
const me = (cookie: string) => env.requestJson("/api/auth/me", { headers: { Cookie: cookie } });
const session = (result: { headers: Headers }) => result.headers.get("set-cookie")!.split(";")[0];

test("each active session uses one fresh database check, including revocations and workspace changes", async () => {
  const reader = await env.createUser("active_reader");
  const member = await env.createUser("another_reader");
  const statements: string[] = [];
  const prepare = env.env.DB.prepare.bind(env.env.DB);
  env.env.DB.prepare = sql => { statements.push(sql); return prepare(sql); };
  const probe = async (cookie:string) => {
    statements.length = 0;
    const res = await env.requestJson("/api/health", { headers:{cookie} });
    expect(res.status).toBe(200);
    expect(statements).toHaveLength(1);
    expect(statements[0]).toContain("revoked_tokens");
    expect(statements[0]).toContain("users");
    expect(statements[0]).not.toMatch(/password_hash|salt/);
  };
  await probe(reader.cookie);
  expect(env.peakD1Queries).toBe(1);
  const settings = () => env.requestJson("/api/config/site?view=settings", {headers:{cookie:reader.cookie}});
  expect((await settings()).status).toBe(403);
  env.d1.sqlite.query("UPDATE users SET role='admin',workspace_access='manage' WHERE id=?").run(reader.id);
  expect((await settings()).status).toBe(200);
  env.d1.sqlite.query("UPDATE users SET workspace_access='read' WHERE id=?").run(reader.id);
  expect((await settings()).status).toBe(403);
  expect((await env.requestJson("/api/auth/logout", {method:"POST",headers:{cookie:reader.cookie}})).status).toBe(200);
  await probe(reader.cookie);
  expect((await me(reader.cookie)).status).toBe(401);
  expect((await me(member.cookie)).status).toBe(200);
  env.d1.sqlite.exec("DROP TABLE revoked_tokens");
  const unavailable = await me(member.cookie);
  expect(unavailable.status).toBe(503);
  expect(unavailable.data.code).toBe("AUTH_BACKEND_UNAVAILABLE");
});

test("rotating the managed password invalidates only that administrator's old sessions and credentials", async () => {
  const admin = await env.createSuperadmin("ops", "old-local-password");
  const reader = await env.createUser("ordinary_reader");
  const other = await env.createSuperadmin("other_account");
  env.env.ADMIN_USERNAME = "OPS";
  env.env.ADMIN_PASSWORD = "old-local-password";
  await env.d1.prepare("UPDATE users SET email=? WHERE id=?").bind("ops@example.org", admin.id).run();
  const first = await login("ops@example.org", "old-local-password");
  expect(first.status).toBe(200);
  const cookie = session(first);
  expect((await me(admin.cookie)).status).toBe(401);
  expect((await me(cookie)).status).toBe(200);
  expect((await login("OPS", "old-local-password")).status).toBe(200);
  expect((await me(cookie)).status).toBe(200);
  expect((await env.requestJson("/api/user/profile", {
    ...json({ oldPassword: "old-local-password", newPassword: "new-local-password" }, cookie), method: "PUT",
  })).status).toBe(409);
  env.env.ADMIN_PASSWORD = "new-deployment-password";
  expect((await me(cookie)).status).toBe(401);
  expect((await login("ops", "old-local-password")).status).toBe(401);
  expect((await login("ops@example.org", "old-local-password")).status).toBe(401);
  const current = await login("ops@example.org", "new-deployment-password");
  expect(current.status).toBe(200);
  expect((await me(session(current))).status).toBe(200);
  expect((await me(reader.cookie)).status).toBe(200);
  expect((await me(other.cookie)).status).toBe(200);
  const version = () => env.d1.sqlite.query("SELECT session_version AS v FROM users WHERE id=?").get(admin.id);
  expect(version()).toEqual({ v: 2 });
  expect((await login("ops", "new-deployment-password")).status).toBe(200);
  expect(version()).toEqual({ v: 2 });
  expect((await me(session(current))).status).toBe(200);
  delete env.env.ADMIN_PASSWORD;
  expect((await me(session(current))).status).toBe(401);
  expect((await me(admin.cookie)).status).toBe(401);
  expect((await login("ops", "new-deployment-password")).status).toBe(200);
});

test("a name or alias collision never promotes a reader, restores a banned user or overwrites their credential", async () => {
  const reader = await env.createUser("local_owner", "ordinary-password");
  await env.d1.prepare("UPDATE users SET email=? WHERE id=?").bind("reader@example.org", reader.id).run();
  env.env.ADMIN_PASSWORD = "deployment-password";
  for (const name of ["LOCAL_OWNER", "reader@example.org"]) {
    env.env.ADMIN_USERNAME = name;
    expect((await login(name, "deployment-password")).status).toBe(401);
    expect((await login(name, "ordinary-password")).data.user.role).toBe("user");
    expect((await me(reader.cookie)).data.user.role).toBe("user");
  }
  await env.d1.prepare("UPDATE users SET status='banned' WHERE id=?").bind(reader.id).run();
  expect((await login("reader@example.org", "deployment-password")).status).toBe(403);
  expect((await me(reader.cookie)).status).toBe(401);
});

test("a legacy email alias cannot shadow a managed username or select a different account by password", async () => {
  const reader = await env.createUser("first_reader", "local-reader-pass");
  const owner = await env.createSuperadmin("OpsTeam", "local-owner-pass");
  env.env.ADMIN_USERNAME = "OpsTeam";
  env.env.ADMIN_PASSWORD = "@QA-" + crypto.randomUUID();
  await env.d1.prepare("UPDATE users SET email=? WHERE id=?").bind("opsteam", reader.id).run();
  const signed = await login(" OPSTEAM ", env.env.ADMIN_PASSWORD);
  expect(signed.status).toBe(200);
  expect(signed.data.user.id).toBe(owner.id);
  expect((await login("opsteam", "local-reader-pass")).status).toBe(401);
  expect((await login("first_reader", "local-reader-pass")).data.user.id).toBe(reader.id);
  expect((await me(session(signed))).data.user.role).toBe("superadmin");
});

test("ambiguous imported identifiers reject both passwords and never bootstrap a new administrator", async () => {
  const first = await env.createUser("import_one", "first-local");
  const second = await env.createUser("import_two", "second-local");
  env.env.ADMIN_USERNAME = "shared@example.com";
  env.env.ADMIN_PASSWORD = "local-deployment-pass";
  env.d1.sqlite.query("UPDATE users SET email=? WHERE id IN (?,?)").run("shared@example.com", first.id, second.id);
  for (const password of ["first-local", "second-local", env.env.ADMIN_PASSWORD]) {
    const result = await login("SHARED@example.com", password);
    expect(result.status).toBe(401);
    expect(result.headers.get("set-cookie")).toBeNull();
  }
  expect((await login("import_one", "first-local")).data.user.id).toBe(first.id);
  expect((await login("import_two", "second-local")).data.user.id).toBe(second.id);
  expect(env.d1.sqlite.query("SELECT count(*) AS n FROM users").get()).toEqual({ n: 2 });
});

test("case-only duplicates cannot redirect managed credentials to either imported account", async () => {
  await env.createUser("mixed_case");
  await env.createSuperadmin("MIXED_CASE");
  env.env.ADMIN_USERNAME = "mixed_case";
  env.env.ADMIN_PASSWORD = "@" + crypto.randomUUID();
  const result = await login("Mixed_Case", env.env.ADMIN_PASSWORD);
  expect(result.status).toBe(401);
  expect(result.headers.get("set-cookie")).toBeNull();
  expect(env.d1.sqlite.query("SELECT role,session_version FROM users ORDER BY id").all()).toEqual([
    { role: "user", session_version: 1 }, { role: "superadmin", session_version: 1 },
  ]);
});

test("an additional managed owner cannot reinitialize a site or claim its content", async () => {
  await env.createSuperadmin("original_admin");
  const album = await env.createAlbum({ slug: "retained" });
  env.env.ADMIN_USERNAME = "next_owner";
  env.env.ADMIN_PASSWORD = "@" + crypto.randomUUID();
  expect((await login("next_owner", env.env.ADMIN_PASSWORD)).status).toBe(200);
  expect(env.d1.sqlite.query("SELECT count(*) AS n FROM posts").get()).toEqual({ n: 0 });
  expect(env.d1.sqlite.query("SELECT uid FROM albums WHERE id=?").get(album.id)).toEqual({ uid: null });
});

test("repeat managed login neither restores removed posts nor claims unrelated unowned content", async () => {
  env.env.ADMIN_USERNAME = "QA_Owner";
  env.env.ADMIN_PASSWORD = "@QA-" + crypto.randomUUID();
  const first = await login("qa_owner", env.env.ADMIN_PASSWORD);
  expect(first.status).toBe(200);
  expect(env.d1.sqlite.query("SELECT completed FROM setup_state WHERE id=1").get()).toEqual({ completed: 1 });
  expect(env.d1.sqlite.query("SELECT uid FROM posts LIMIT 1").get()).toEqual({ uid: first.data.user.id });
  env.d1.sqlite.exec("DELETE FROM posts");
  const album = await env.createAlbum({ slug: "unassigned" });
  const statements: string[] = [];
  const prepare = env.env.DB.prepare.bind(env.env.DB);
  env.env.DB.prepare = sql => { statements.push(sql); return prepare(sql); };
  const next = await login("QA_Owner", env.env.ADMIN_PASSWORD);
  expect(next.status).toBe(200);
  expect(statements.filter(sql => /\b(setup_state|posts|albums|moments|friends|pages)\b/i.test(sql))).toEqual([]);
  expect(env.d1.sqlite.query("SELECT count(*) AS n FROM posts").get()).toEqual({ n: 0 });
  expect(env.d1.sqlite.query("SELECT uid FROM albums WHERE id=?").get(album.id)).toEqual({ uid: null });
  expect((await me(session(first))).status).toBe(200);
});

test("only one identity is bootstrapped by simultaneous first administrator logins", async () => {
  env.env.ADMIN_USERNAME = "Initial_Admin";
  env.env.ADMIN_PASSWORD = "deployment-password";
  const attempts = await Promise.all(["initial_admin", "INITIAL_ADMIN"].map(name => login(name, "deployment-password")));
  expect(attempts.every(r => [200, 409].includes(r.status))).toBe(true);
  const authenticated = attempts.filter(r => r.status === 200);
  expect(authenticated.length).toBeGreaterThan(0);
  expect(new Set(authenticated.map(r => r.data.user.id)).size).toBe(1);
  expect(env.d1.sqlite.query("SELECT count(*) AS n FROM users WHERE role='superadmin'").get()).toEqual({ n: 1 });
  expect((await me(session(authenticated[0]))).data.user.role).toBe("superadmin");
  expect((await env.requestJson("/api/user/checkin", json({}, session(authenticated[0])))).status).toBe(403);
});

test("production setup requires its separate token and never promotes the first public registration", async () => {
  env.env.ENVIRONMENT = "production";
  env.env.SETUP_TOKEN = "temporary-installation-authorization";
  const registration = () => env.requestJson("/api/auth/register", json({
    username: "first_reader", email: "reader@example.org", password: "reader-only-password",
  }));
  const setup = (setupToken: string) => env.requestJson("/api/auth/setup/admin", json({
    username: "site_owner", password: "installation-password", setupToken,
  }));
  expect((await registration()).status).toBe(403);
  expect((await setup("wrong")).status).toBe(403);
  env.env.ADMIN_PASSWORD = "deployment-password";
  expect((await setup(env.env.SETUP_TOKEN)).status).toBe(403);
  delete env.env.ADMIN_PASSWORD;
  const created = await setup(env.env.SETUP_TOKEN);
  expect(created.data.user.role).toBe("superadmin");
  expect((await setup(env.env.SETUP_TOKEN)).status).toBe(403);
  expect((await registration()).data.user.role).toBe("user");
});

test("a valid long registration email remains usable as a login identifier", async () => {
  const email = `${"a".repeat(60)}@example.com`;
  const registration = await env.requestJson("/api/auth/register", json({ username: "long_email", email, password: "password123" }));
  expect(registration.status).toBe(201);
  const login = await env.requestJson("/api/auth/login", json({ username: email.toUpperCase(), password: "password123" }));
  expect(login.status).toBe(200);
  expect(login.data.user.id).toBe(registration.data.user.id);
});

test("media migrations do not rewrite an existing account's password", async () => {
  const password = "/assets/avatars/avatar_1.webp";
  const user = await env.createUser("literal_password", password);
  const login = await env.requestJson("/api/auth/login", json({ username: user.username, password }));
  expect(login.status).toBe(200);
  const change = await env.requestJson("/api/user/profile", { ...json({ oldPassword: password, newPassword: "/assets/avatars/avatar_2.webp" }, user.cookie), method: "PUT" });
  expect(change.status).toBe(200);
  expect((await env.requestJson("/api/auth/login", json({ username: user.username, password: "/assets/avatars/avatar_2.webp" }))).status).toBe(200);
});

test("content passwords remain literal while signed image URLs persist as stable keys", async () => {
  const admin = await env.createSuperadmin();
  const password = "/assets/avatars/avatar_1.webp";
  const image = await signedMediaUrl("uploads/cover.webp", env.env);
  const created = await env.requestJson("/api/posts", json({ title: "Password and media", slug: "literal-secret", content: `![](${image})`, image, password, permissionType: "password" }, admin.cookie));
  expect(created.status).toBe(201);
  const row = env.d1.sqlite.query("SELECT id,password,image,content FROM posts WHERE slug='literal-secret'").get() as any;
  expect(row.password).toBe(password);
  expect(row.image).toBe("/api/blob/uploads/cover.webp");
  expect(row.content).toBe("![](/api/blob/uploads/cover.webp)");
  const unlock = await env.requestJson(`/api/posts/${row.id}/password/verify`, json({ password }));
  expect(unlock.status).toBe(200);
  expect(unlock.data.success).toBe(true);
});

test("check-in, avatar menu and profile use the same configured calendar", async () => {
  setSystemTime(new Date("2026-10-03T10:00:00Z"));
  timezone("Pacific/Kiritimati");
  const user = await env.createUser("timezone_user");
  const checkin = await env.requestJson("/api/user/checkin", json({}, user.cookie));
  expect(checkin.status).toBe(200);
  expect(checkin.data.checkinDate).toBe("2026-10-04");
  const headers = { Cookie: user.cookie };
  expect((await env.requestJson("/api/auth/me", { headers })).data.user.checkedInToday).toBe(true);
  expect((await env.requestJson("/api/user/profile", { headers })).data.user.checkedInToday).toBe(true);
  expect((await env.requestJson("/api/user/checkin", json({}, user.cookie))).status).toBe(400);
  expect(env.d1.sqlite.query("SELECT count(*) AS n FROM point_transactions").get()).toEqual({ n: 1 });
});

test("daylight saving changes do not reset a consecutive check-in streak", async () => {
  setSystemTime(new Date("2026-03-09T04:30:00Z"));
  timezone("America/New_York");
  const user = await env.createUser("dst_user");
  env.d1.sqlite.query("UPDATE users SET last_checkin_date='2026-03-08', checkin_streak=5 WHERE id=?").run(user.id);
  const checkin = await env.requestJson("/api/user/checkin", json({}, user.cookie));
  expect(checkin.status).toBe(200);
  expect(checkin.data.checkinDate).toBe("2026-03-09");
  expect(checkin.data.checkinStreak).toBe(6);
});

test("invalid legacy site timezones fall back without breaking profiles or check-in", async () => {
  timezone("invalid/zone");
  const user = await env.createUser("legacy_timezone");
  expect((await env.requestJson("/api/user/checkin", json({}, user.cookie))).status).toBe(200);
  for (const endpoint of ["/api/auth/me", "/api/user/profile"]) {
    const result = await env.requestJson(endpoint, { headers: { Cookie: user.cookie } });
    expect(result.status).toBe(200);
    expect(result.data.user.checkedInToday).toBe(true);
  }
});
