import { afterEach, beforeEach, expect, test } from "bun:test";
import { TestEnvironment } from "../helpers/test-env";
import { registerWithEmail } from "../../server/src/core/email-registration";
import { registerWithSms } from "../../server/src/core/sms-registration";
import { registrationOpen } from "../../server/src/core/registration";

let env: TestEnvironment;
let admin: string;
const settings = "/api/config/system";
const send = (path: string, data?: object, cookie = "", method = data ? "POST" : "GET") =>
  env.requestJson(path, {
    method,
    headers: { "Content-Type": "application/json", Cookie: cookie, "X-Shirine-Session": "cookie" },
    body: data ? JSON.stringify(data) : undefined,
  });
const save = (data: object, cookie = admin) => send(settings, data, cookie, "PUT");
const registration = { username: "reader99", password: "local-test-pass", email: "reader99@example.com" };

beforeEach(async () => {
  env = new TestEnvironment();
  admin = (await env.createSuperadmin()).cookie;
});
afterEach(() => env.close());

async function checkPolicy(expected: boolean) {
  expect(await registrationOpen(env.env)).toBe(expected);
  expect((await send(settings)).data.data.registrationEnabled).toBe(expected);
  expect((await send(settings + "/admin", undefined, admin)).data.data.registrationEnabled).toBe(expected);
}

test("existing sites accept registration by default, and only authorized administrators can toggle it", async () => {
  await checkPolicy(true);
  const user = await env.createUser("reader");
  for (const who of ["", user.cookie]) {
    expect([401, 403]).toContain((await save({ registrationEnabled: false }, who)).status);
  }
  for (const invalid of [{ registrationEnabled: "false" }, { registrationEnabled: null },
    { registration: { enabled: false } }, { key: "registration", value: { enabled: false } }]) {
    expect((await save(invalid)).status).toBe(400);
  }
  await checkPolicy(true);
  expect((await save({ registrationEnabled: false, turnstileEnable: true, checkinFixedPoints: 91 })).status).toBe(400);
  expect((await send(settings + "/admin", undefined, admin)).data.data.checkinFixedPoints).toBe(10);
  await checkPolicy(true);
  expect((await save({ registrationEnabled: false, commentTurnstileEnabled: false })).status).toBe(200);
  expect((await save({ checkinFixedPoints: 14 })).status).toBe(200);
  await checkPolicy(false);
  expect((await save({ registrationEnabled: true })).status).toBe(200);
  await checkPolicy(true);
});

test("closing signups stops both registration methods and verification sends but preserves sign-in", async () => {
  const credentials = { username: "existing", password: "local-test-pass" };
  await env.createUser(credentials.username, credentials.password);
  await save({ registrationEnabled: false });
  const phone = { ...registration, registrationMethod: "phone", phone: "+8613800000000" };
  for (const [path, data] of [["register", registration], ["register", phone],
    ["sms/send", phone], ["email/send", registration]] as const) {
    const response = await send("/api/auth/" + path, data);
    expect(response.status).toBe(403);
    expect(response.data.code).toBe("REGISTRATION_CLOSED");
    expect(response.headers.get("set-cookie")).toBeNull();
  }
  for (const table of ["email_challenges", "sms_challenges"]) {
    expect(env.d1.sqlite.query(`SELECT count(*) AS n FROM ${table}`).get()).toEqual({ n: 0 });
  }
  expect((await send("/api/auth/login", credentials)).data.success).toBe(true);
  expect((await send("/api/auth/login", { username: "superadmin", password: "adminpassword123" })).data.success).toBe(true);
  expect(env.d1.sqlite.query("SELECT count(*) AS n FROM users").get()).toEqual({ n: 2 });
  await save({ registrationEnabled: true });
  expect((await send("/api/auth/register", registration)).data.success).toBe(true);
});

test("closing during verification also stops a pending database insert and code consumption", async () => {
  const db = env.d1.sqlite;
  const user = { ...registration, nickname: "Test", passwordHash: "local", salt: "local-test" };
  const email = { id: "a", recipientHash: "r", codeHash: "code", browserHash: "b" };
  const phone = { id: "b", phoneHash: "p", encrypted: "test", codeHash: "code", browserHash: "b" };
  db.exec(`INSERT INTO email_challenges (id, recipient_hash, browser_hash, code_hash, expires_at, issued)
           VALUES ('a','r','b','code',unixepoch()+600,1);
           INSERT INTO sms_challenges (id, phone_hash, browser_hash, code_hash, phone_encrypted, expires_at, issued)
           VALUES ('b','p','b','code','test',unixepoch()+600,1);`);
  await save({ registrationEnabled: false });
  expect(await registerWithEmail(env.env, email, user)).toBeNull();
  expect(await registerWithSms(env.env, phone, { ...user, email: "" })).toBeNull();
  expect(db.query("SELECT used_at FROM email_challenges").get()).toEqual({ used_at: null });
  expect(db.query("SELECT used_at FROM sms_challenges").get()).toEqual({ used_at: null });
  expect(db.query("SELECT count(*) AS n FROM user_phones").get()).toEqual({ n: 0 });
  await save({ registrationEnabled: true });
  expect((await registerWithEmail(env.env, email, user))?.id).toBeGreaterThan(0);
  expect((await registerWithSms(env.env, phone, { ...user, username: "second_reader", email: "" }))?.id).toBeGreaterThan(0);
});

test("a damaged registration record is never treated as a new installation", async () => {
  for (const value of ["{", "null", "{}", '{"enabled":"yes"}', '{"enabled":1}']) {
    env.d1.sqlite.query("INSERT OR REPLACE INTO system_configs(key,value) VALUES('registration',?)").run(value);
    await checkPolicy(false);
    expect((await send("/api/auth/register", registration)).status).toBe(403);
  }
  expect((await save({ registrationEnabled: true })).status).toBe(200);
  await checkPolicy(true);
});
