import { afterEach, beforeEach, expect, test } from "bun:test";
import { TestEnvironment, type CreatedUser } from "../helpers/test-env";
import { defaultEmailConfig, writeEmailConfig } from "../../server/src/core/email-config";
import { notifyReplies, validBot } from "../../server/src/core/notifications";

let env: TestEnvironment, reader: CreatedUser, other: CreatedUser, admin: CreatedUser;
const original = globalThis.fetch;
const hook = "https://open.feishu.cn/open-apis/bot/v2/hook/0000aa11-0011-0022-0033-1234567890ab";
const output: { to?: string; raw: string }[] = [];
const settings = { ...defaultEmailConfig(), apiKey:"fake", notificationsEnabled:true, sender:"notice@example.com" };
function call(path: string, actor?: CreatedUser, data?: unknown, method=data?"POST":"GET") {
  return env.requestJson("/api/" + path, {
    method, headers:{ Cookie:actor?.cookie || "", "Content-Type":"application/json" }, body:JSON.stringify(data),
  });
}
function verify(user: CreatedUser) {
  env.d1.sqlite.query("UPDATE users SET email=? WHERE id=?").run(user.id+"@example.com",user.id);
  env.d1.sqlite.query("INSERT INTO verified_emails(user_id,email) SELECT id,email FROM users WHERE id=?").run(user.id);
}
const opt = (who: CreatedUser, replies=true, comments=false, friends=false) =>
  call("notifications",who,{ userId:who.id, replies,comments,friends },"PUT");
const comment = (who: CreatedUser, parentId?: number) =>
  call("discussions/post:1",who,{ content:"NOT IN MAIL",parentId,images:["https://cdn.example.com/never.jpg"] });
const inbox = (who: CreatedUser, view="unread") => call("discussions/activity?view="+view,who);
beforeEach(async()=>{
  env=new TestEnvironment();
  env.d1.sqlite.exec("PRAGMA foreign_keys=ON");
  reader=await env.createUser(); other=await env.createUser(); admin=await env.createSuperadmin();
  await env.createPost({slug:"private",title:"PRIVATE TITLE"});
  await writeEmailConfig(env.env,settings);
  output.length=0;
  globalThis.fetch=(async (input: RequestInfo | URL, init?:RequestInit)=>{
    const req=new Request(input,init);
    if(req.url===hook) {
      output.push({raw:await req.text()});return Response.json({code:0});
    }
    if(req.url!=="https://api.resend.com/emails") throw Error("unexpected destination");
    const raw=await req.text();
    output.push({to:JSON.parse(raw).to[0],raw});
    return Response.json({id:"accepted"});
  }) as typeof fetch;
});
afterEach(()=>{globalThis.fetch=original;env.close();});

test("only visible replies count, reads are per recipient, duplicate clicks are safe",async()=>{
  const parent=(await comment(reader)).data.id;
  await comment(reader,parent);
  const id=(await comment(other,parent)).data.id;
  const mark=(u: CreatedUser)=>call("discussions/activity/read",u,{target:"post:1",id},"PUT");
  expect((await inbox(reader)).data.data).toHaveLength(1);
  expect((await inbox(other)).data.data).toHaveLength(0);
  expect((await mark(other)).status).toBe(200);
  const badge=async()=> (await inbox(reader,"unread&badge=1")).data;
  expect(await badge()).toEqual({success:true,unread:true,cursor:null});
  expect((await inbox(reader,"replies")).data.data[0]).toMatchObject({id,unread:true});
  env.d1.sqlite.exec("UPDATE posts SET draft=1");
  expect(await badge()).toMatchObject({unread:false});
  expect((await mark(reader)).status).toBe(403);
  env.d1.sqlite.exec("UPDATE posts SET draft=0");
  await Promise.all([mark(reader),mark(reader)]);
  expect((await inbox(reader)).data.data).toHaveLength(0);
  expect((await inbox(reader,"replies")).data.data[0]).toMatchObject({id,unread:false});
  expect(env.d1.sqlite.query("SELECT count(*) AS total FROM discussion_reads").get()).toEqual({total:1});
  expect(output).toHaveLength(0);
});

test("queued replies wait for approval, never email protected text and cannot be delivered twice",async()=>{
  verify(reader);verify(admin);
  expect((await opt(reader)).status).toBe(200);
  expect((await opt(admin,false,true,true)).status).toBe(200);
  const parent=(await comment(reader)).data.id;
  env.d1.sqlite.exec("INSERT INTO discussion_review VALUES(1,'all')");
  expect((await comment(other,parent)).status).toBe(202);
  expect((await inbox(reader)).data.data).toHaveLength(0);
  expect(output.map(x=>x.to)).toEqual([admin.id+"@example.com"]);
  const approve=()=>call("discussions/moderation/batch",admin,{action:"approve",ids:[1]});
  expect((await approve()).data.affected).toBe(1);
  expect((await approve()).data.affected).toBe(0);
  const id=(await inbox(reader)).data.data[0].id;
  await notifyReplies(env.env,id);
  expect(output.map(x=>x.to)).toEqual([admin.id+"@example.com",reader.id+"@example.com"]);
  expect(JSON.stringify(output)).not.toMatch(/NOT IN MAIL|PRIVATE TITLE|never\.jpg|\/api\/blob|shirine_token/i);
  expect((await call("discussions/moderation/"+id,admin,undefined,"DELETE")).status).toBe(200);
  expect((await inbox(reader)).data.data).toHaveLength(0);
});

test("requires both verified opt-in and current authorization, respects unsubscribe",async()=>{
  expect((await opt(reader)).status).toBe(403);
  verify(reader);
  expect((await opt(reader,true,true)).status).toBe(403);
  expect((await opt(reader)).status).toBe(200);
  const parent=(await comment(reader)).data.id;
  await comment(other,parent);
  expect(output).toHaveLength(1);
  expect((await opt(reader,false)).status).toBe(200);
  await comment(other,parent);
  expect(output).toHaveLength(1);
  await writeEmailConfig(env.env,{...settings,notificationsEnabled:false});
  expect((await opt(reader)).status).toBe(403);
  expect((await inbox(reader)).data.data).toHaveLength(2);
});

test("bot credentials stay sealed and hidden, only a Feishu group endpoint receives the opted-in event",async()=>{
  const data={ hook, secret:"secret-123456",comments:false,friends:true };
  for(const bad of ["http://127.0.0.1",hook+"?token=what",hook+"/test",hook.replace(".cn/",".cn.example.org/")]){
    expect(validBot(bad)).toBe(false);
    expect((await call("notifications/bot",admin,{...data,hook:bad},"PUT")).status).toBe(400);
  }
  expect((await call("notifications/bot",reader,data,"PUT")).status).toBe(403);
  expect((await call("notifications/bot",admin,data,"PUT")).status).toBe(200);
  const shown=(await call("notifications/bot",admin)).data;
  expect(shown).toEqual({success:true,comments:false,friends:true,configured:true,signed:true});
  expect(JSON.stringify(env.d1.sqlite.query("SELECT value FROM system_configs").all())).not.toMatch(/0000aa11|secret-123456/);
  expect((await call("friends/apply",reader,{name:"Secret site",url:"https://secret.example.com",avatar:"https://secret.example.com/avatar"})).status).toBe(200);
  expect(output).toHaveLength(1);
  expect(output[0].raw).not.toMatch(/secret|avatar|0000aa11/i);
  expect(JSON.parse(output[0].raw)).toMatchObject({msg_type:"text",sign:expect.any(String),timestamp:expect.any(String)});
});

function seedSubscriber(index: number, role = "user") {
  const id = 1000 + index;
  const sql = env.d1.sqlite;
  sql.query("INSERT INTO users(id,username,email,role,password_hash,salt) VALUES(?,?,?,?, 'fixture','salt')")
    .run(id,"subscriber-" + id,id+"@example.com",role);
  sql.query("INSERT INTO verified_emails(user_id,email) SELECT id,email FROM users WHERE id=?").run(id);
  sql.query("INSERT INTO notification_preferences(user_id,replies,comments,friends) VALUES(?,1,1,1)").run(id);
  return id;
}

function seedQueue(count: number, distinct: number) {
  const sql = env.d1.sqlite;
  sql.exec("INSERT OR IGNORE INTO discussion_threads(key,post_id) VALUES('post:1',1)");
  const parents = Array.from({length:distinct},(_,i) => {
    const user = seedSubscriber(i);
    return sql.query("INSERT INTO discussion_comments(thread_key,user_id,content) VALUES('post:1',?,'private')").run(user).lastInsertRowid;
  });
  return Array.from({length:count},(_,i)=> Number(sql.query(
    "INSERT INTO discussion_queue(thread_key,user_id,parent_id,content) VALUES('post:1',?,?,'queued reply')"
  ).run(other.id,parents[i % parents.length]).lastInsertRowid));
}

const countBudget = (bucket: string) =>
  env.d1.sqlite.query("SELECT coalesce(sum(attempts),0) AS used FROM sms_rate_limits WHERE bucket LIKE ?")
    .get(bucket + ":%") as { used:number };

test("a full 30-reply approval reserves all three budgets once, without one D1 round-trip per recipient",async()=>{
  const ids = seedQueue(30,30);
  const approval = await call("discussions/moderation/batch",admin,{action:"approve",ids});
  expect(approval.data.affected).toBe(30);
  expect(env.peakD1Queries).toBeLessThan(16);
  expect(new Set(output.map(row => row.to)).size).toBe(30);
  expect(JSON.stringify(output)).not.toContain("queued reply");
  await Promise.all([notifyReplies(env.env,60,30),notifyReplies(env.env,60,30)]);
  expect(output).toHaveLength(30);
  for (const bucket of ["notice-to","notice-total","email-total"]) expect(countBudget(bucket).used).toBe(30);
});

test("duplicate, unsubscribed and over-quota replies leave verification capacity intact",async()=>{
  await writeEmailConfig(env.env,{...settings,recipientDaily:2,totalDaily:10});
  const ids = seedQueue(30,5);
  env.d1.sqlite.exec("UPDATE notification_preferences SET replies=0 WHERE user_id=1001");
  const approval = await call("discussions/moderation/batch",admin,{action:"approve",ids});
  expect(approval.data.affected).toBe(30);
  expect(output).toHaveLength(5);
  expect(output.map(item => item.to)).not.toContain("1001@example.com");
  expect(output.filter(item => item.to==="1000@example.com")).toHaveLength(2);
  await notifyReplies(env.env,35,30);
  expect(output).toHaveLength(5);
  for (const bucket of ["notice-to","notice-total","email-total"]) expect(countBudget(bucket).used).toBe(5);
});

test("simultaneous delivery respects existing site usage and a per-recipient daily ceiling",async()=>{
  await writeEmailConfig(env.env,{...settings,recipientDaily:2,totalDaily:50});
  const ids = seedQueue(30,2);
  const day = Math.floor(Date.now()/86400000);
  const sql = env.d1.sqlite;
  sql.query("INSERT INTO sms_rate_limits(bucket,attempts,expires_at) VALUES(?,47,?)").run("email-total:"+day,(day+1)*86400);
  sql.exec("INSERT INTO discussion_comments(thread_key,user_id,parent_id,content) SELECT thread_key,user_id,parent_id,content FROM discussion_queue ORDER BY id");
  await Promise.all([notifyReplies(env.env,32,ids.length),notifyReplies(env.env,32,ids.length)]);
  expect(output).toHaveLength(3);
  for (const id of [1000,1001]) expect(output.filter(x => x.to===id+"@example.com").length).toBeLessThanOrEqual(2);
  expect(countBudget("notice-to").used).toBe(3);
  expect(countBudget("email-total").used).toBe(50);
});

test("a 20-manager notification batch excludes read-only accounts and keeps delivering after a rejected message",async()=>{
  for (let i=0;i<21;i++) seedSubscriber(i,"admin");
  env.d1.sqlite.exec("UPDATE users SET workspace_access='read' WHERE id=1000");
  const gateway = globalThis.fetch;
  let pending = 0, peak = 0;
  globalThis.fetch=(async (input:RequestInfo | URL, init?: RequestInit) => {
    const reject = !pending && !output.length;
    pending++;
    peak=Math.max(peak,pending);
    try {
      const response=await gateway(input,init);
      if(reject) return Response.json({error:"rejected"},{status:503});
      return response;
    } finally { pending--; }
  }) as typeof fetch;
  expect((await call("friends/apply",reader,{name:"QA",url:"https://example.com",avatar:"https://example.com/avatar"})).status).toBe(200);
  expect(env.peakD1Queries).toBeLessThan(20);
  expect(peak).toBeLessThanOrEqual(4);
  expect(output.map(x => x.to)).not.toContain("1000@example.com");
  expect(output).toHaveLength(20);
  expect(countBudget("notice-total").used).toBe(20);
});
