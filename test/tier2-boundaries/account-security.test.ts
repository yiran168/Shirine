import { afterEach, beforeEach, expect, it } from "bun:test";
import { createTestEnv, type TestEnvironment, type CreatedUser } from "../helpers/test-env";
import { defaultEmailConfig, writeEmailConfig } from "../../server/src/core/email-config";

let env: TestEnvironment, user: CreatedUser;
const original = globalThis.fetch;
const config = { ...defaultEmailConfig(), enabled: true, recoveryEnabled: true, apiKey: "test", sender: "site@example.com" };
const email = "reader@example.com";
const newPassword = "new-password-test";
let notices: string[];
beforeEach(async () => {
  env = createTestEnv();
  notices = [];
  user = await env.createUser();
  env.d1.sqlite.query("UPDATE users SET email=? WHERE id=?").run(email, user.id);
  await writeEmailConfig(env.env, config);
  globalThis.fetch = (async (req: Request, init?: RequestInit) => {
    if (String(req).includes("siteverify")) return Response.json({ success: (init?.body as FormData).get("response") === "pass" });
    expect(req.url).toBe("https://api.resend.com/emails");
    notices.push((await req.json() as any).text);
    return Response.json({ id: "accepted" });
  }) as typeof fetch;
});
afterEach(() => { globalThis.fetch = original; env.close(); });
const request = (path: string, data?: unknown, cookie = "", method = data ? "POST" : "GET") =>
  env.requestJson("/api/" + path, {method, headers: { Cookie: cookie, "Content-Type":"application/json" },body:JSON.stringify(data)});
const state = () => request("auth/security", undefined, user.cookie);
const verify = () => env.d1.sqlite.query("INSERT INTO verified_emails(user_id,email) VALUES (?,?)").run(user.id,email);
async function start(purpose = "reset", recipient = email, turnstileToken = "") {
  const cookie = purpose === "verify" ? user.cookie : "";
  const data = { purpose, email: recipient, turnstileToken, expectedUserId: user.id };
  const result = await request("auth/security/send", data, cookie);
  return {
    ...result, payload: { ...data, newPassword, challengeId: result.data.challengeId, code: notices.at(-1)?.match(/\d{6}/)?.[0] },
    cookie: [cookie, result.headers.get("set-cookie")?.split(";")[0]].filter(Boolean).join("; "),
  };
}
const finish = (step: Awaited<ReturnType<typeof start>>, override: object = {}) =>
  request("auth/security/confirm", {...step.payload,...override},step.cookie);

it("does not trust legacy email, allows proof while signed in, then resets after registration closes", async () => {
  expect((await state()).data).toMatchObject({ canVerify: true, verified: false, maskedEmail:"r***@example.com" });
  const proof = await start("verify");
  expect(proof.status).toBe(200);
  expect(notices[0]).toContain("验证邮箱");
  expect((await finish(proof, { purpose: "reset" })).status).toBe(400);
  expect((await finish(proof)).status).toBe(200);
  expect((await state()).data.verified).toBe(true);
  env.d1.sqlite.exec("INSERT INTO system_configs(key,value) VALUES('registration','{\"enabled\":false}')");
  const reset = await start();
  expect(notices[1]).toContain("重置密码");
  expect((await request("auth/security/confirm",reset.payload)).status).toBe(400);
  const results = await Promise.all([finish(reset),finish(reset)]);
  expect(results.map(r=>r.status).sort()).toEqual([200,400]);
  expect(results.every(r=>!r.headers.has("set-cookie") && !r.data.token)).toBe(true);
  expect((await request("auth/me",undefined,user.cookie)).status).toBe(401);
  expect((await request("auth/login",{username:user.username,password:newPassword})).status).toBe(200);
});
it("replies identically for an unknown, unverified or external account without sending", async () => {
  for (const address of [email,"missing@example.com","external@example.com"]) {
    if (address.startsWith("external")) {
      env.d1.sqlite.query("UPDATE users SET email=? WHERE id=?").run(address,user.id);
      env.d1.sqlite.query("INSERT INTO verified_emails(user_id,email) VALUES (?,?)").run(user.id,address);
      env.d1.sqlite.query("INSERT INTO oauth_accounts VALUES ('github','a','b',?,unixepoch())").run(user.id);
    }
    const result = await start("reset",address);
    expect(result.status).toBe(200);
    expect(result.data).toEqual({success:true,challengeId:expect.any(String),retryAfter:60,expiresIn:300});
    expect(result.data.challengeId).toHaveLength(43);
  }
  expect(notices).toHaveLength(0);
  expect((await state()).data.canChangePassword).toBe(false);
  expect((await request("user/profile",{oldPassword:"userpassword123",newPassword},user.cookie,"PUT")).status).toBe(409);
});
it("separates registration from recovery, marks only code-verified registrations",async()=>{
  const recipient = "new@example.com";
  const issued = await request("auth/email/send",{email:recipient});
  expect(issued.status).toBe(200);
  const data = {email:recipient,username:"new_user",password:"Test-reader-42", emailCode:notices[0].match(/\d{6}/)![0],emailChallengeId:issued.data.challengeId};
  const cookie=issued.headers.get("set-cookie")!.split(";")[0];
  const reg=await request("auth/register",data,cookie);
  expect(reg.status).toBe(201);
  expect(env.d1.sqlite.query("SELECT email FROM verified_emails").get()).toEqual({email:recipient});
  const reset=await start("reset",recipient);
  expect((await finish(reset,{challengeId:data.emailChallengeId,code:data.emailCode})).status).toBe(400);
  expect((await finish(reset)).status).toBe(200);
});
it("enforces the separate captcha, delivery cooldown, five-attempt limit, and expiry",async()=>{
  verify();
  env.d1.sqlite.exec("INSERT INTO system_configs(key,value) VALUES('turnstile','{\"enabled\":false,\"recoveryEnabled\":true}')");
  expect((await start()).status).toBe(400);
  const issued = await start("reset",email,"pass");
  expect(issued.status).toBe(200);
  expect((await start("reset",email,"pass")).status).toBe(429);
  expect((await finish(issued,{turnstileToken:""})).status).toBe(400);
  for(let i=0;i<5;i++) expect((await finish(issued,{code:issued.payload.code==="999999"?"000000":"999999"})).status).toBe(400);
  expect((await finish(issued)).status).toBe(400);
  env.d1.sqlite.exec("UPDATE account_challenges SET attempts=0,expires_at=0");
  expect((await finish(issued)).status).toBe(400);
});
it("changing the password rotates the session and invalidates pending recovery grants",async()=>{
  verify();
  const issued = await start();
  expect((await request("user/profile",{oldPassword:"wrong",newPassword},user.cookie,"PUT")).status).toBe(400);
  const saved = await request("user/profile",{oldPassword:"userpassword123",newPassword},user.cookie,"PUT");
  expect(saved.status).toBe(200);
  expect((await finish(issued)).status).toBe(400);
  expect((await state()).status).toBe(401);
  const fresh=saved.headers.get("set-cookie")!.split(";")[0];
  expect((await request("auth/logout-all",{},fresh)).status).toBe(200);
  expect((await request("auth/me",undefined,fresh)).status).toBe(401);
});
it("rechecks opt-in and active email at confirmation, never accepts leaked transport failures", async()=>{
  verify();
  const step=await start();
  await writeEmailConfig(env.env,{...config,recoveryEnabled:false});
  expect((await finish(step)).status).toBe(403);
  await writeEmailConfig(env.env,config);
  env.d1.sqlite.query("UPDATE users SET email='changed@example.com' WHERE id=?").run(user.id);
  expect((await finish(step)).status).toBe(400);
  expect((await state()).data.verified).toBe(false);
});
