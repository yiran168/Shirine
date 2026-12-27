import { afterEach, beforeEach, expect, test } from "bun:test";
import { TestEnvironment, type CreatedUser } from "../helpers/test-env";
import { defaultEmailConfig, writeEmailConfig } from "../../server/src/core/email-config";
import { reportIncident } from "../../server/src/core/operations";
import { notifyReplies, validBot, writeBot } from "../../server/src/core/notifications";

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

test("incident notifications are opt-in, redacted, deduplicated and bound to verified managers",async()=>{
  const configure=(actor:CreatedUser,email:boolean,feishu:boolean)=>
    call("admin/editions/incidents",actor,{email,feishu},"PUT");
  const status=async(category:string)=>(await call("admin/editions/incidents",admin)).data.data
    .find((row:{category:string})=>row.category===category);
  await reportIncident(env.env,"storage");
  expect(output).toHaveLength(0);
  expect((await status("storage")).delivery).toBe("local");
  expect((await configure(reader,true,true)).status).toBe(403);
  expect((await configure(admin,true,false)).status).toBe(400);
  verify(admin);
  expect((await configure(admin,true,true)).status).toBe(400);
  await writeBot(env.env,{hook,secret:"",comments:false,friends:false});
  expect((await configure(admin,true,true)).status).toBe(200);
  await Promise.all([reportIncident(env.env,"schedule"),reportIncident(env.env,"schedule")]);
  expect(output).toHaveLength(2);
  expect(output.find(mail=>mail.to)?.to).toBe(admin.id+"@example.com");
  for (const entry of output) {
    expect(entry.raw).toContain("定时发布失败");
    expect(entry.raw).not.toContain("PRIVATE TITLE");
    expect(entry.raw).not.toContain(hook);
  }
  expect(await status("schedule")).toMatchObject({count:2,delivery:"sent"});
  env.d1.sqlite.query("UPDATE users SET email='new@example.com' WHERE id=?").run(admin.id);
  expect((await call("admin/editions/incidents",admin)).data.email).toBe(false);
  await reportIncident(env.env,"upload");
  expect(output).toHaveLength(3);
  expect(output[2].to).toBeUndefined();
  globalThis.fetch=(async()=>Response.json({code:1})) as typeof fetch;
  await reportIncident(env.env,"maintenance");
  expect((await status("maintenance")).delivery).toBe("failed");
});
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

const deliveries="notifications/deliveries";
const tryAgain=(id:number,actor=admin)=>call(deliveries+"/retry",actor,{confirm:true,id});
test("notification preview test uses verified manager only and returns no recipient or message in history",async()=>{
  const test={confirm:true,channel:"email",kind:"comments",to:"somebody@example.com",text:"arbitrary"};
  expect((await call(deliveries,reader)).status).toBe(403);
  expect((await call(deliveries+"/test",reader,test)).status).toBe(403);
  expect((await call(deliveries+"/test",admin,test)).status).toBe(409);
  verify(admin);
  expect((await call(deliveries+"/test",admin,{...test,confirm:false})).status).toBe(400);
  expect((await call(deliveries+"/test",admin,test)).data.result).toBe("accepted");
  expect(output).toHaveLength(1);
  expect(output[0].to).toBe(admin.id+"@example.com");
  expect(output[0].raw).not.toContain("arbitrary");
  const report=(await call(deliveries,admin)).data;
  expect(report.items[0]).toMatchObject({result:"accepted",test:true,attempt:1});
  expect(JSON.stringify(report)).not.toMatch(/example.com|测试通知|secret|destination|event|userId/);
  expect((await tryAgain(report.items[0].id)).status).toBe(409);
});
test("only one retry can reserve the failed delivery and it uses the existing mail budgets",async()=>{
  verify(reader);await opt(reader);
  const first=(await comment(reader)).data.id;
  const ok=globalThis.fetch;
  globalThis.fetch=(async()=>Response.json({reason:"a private reason"},{status:503})) as typeof fetch;
  await comment(other,first);
  globalThis.fetch=ok;
  const failed=(await call(deliveries+"?failed=1",admin)).data.items[0];
  expect(failed.result).toBe("rejected");
  expect((await tryAgain(failed.id,reader)).status).toBe(403);
  const tries=await Promise.all([tryAgain(failed.id),tryAgain(failed.id)]);
  expect(tries.map(item=>item.status).sort()).toEqual([200,409]);
  expect(output).toHaveLength(1);
  expect((await call(deliveries+"?failed=1",admin)).data.items).toHaveLength(0);
  expect((await call(deliveries,admin)).data.items[0]).toMatchObject({attempt:2,result:"accepted"});
  expect(countBudget("email-total").used).toBe(2);
});
test("a failed reply never follows an address change, read receipt or unsubscribe",async()=>{
  verify(reader);await opt(reader);
  const first=(await comment(reader)).data.id;
  const ok=globalThis.fetch;
  globalThis.fetch=(async()=>{throw new Error("a private reason");}) as typeof fetch;
  const reply=(await comment(other,first)).data.id;
  globalThis.fetch=ok;
  const failed=(await call(deliveries+"?failed=1",admin)).data.items[0];
  expect(failed.result).toBe("unconfirmed");
  await opt(reader,false);
  expect((await tryAgain(failed.id)).status).toBe(409);
  await opt(reader,true);
  env.d1.sqlite.query("INSERT INTO discussion_reads(user_id,comment_id) VALUES(?,?)").run(reader.id,reply);
  expect((await tryAgain(failed.id)).status).toBe(409);
  env.d1.sqlite.exec("DELETE FROM discussion_reads");
  for(const table of ["users","verified_emails"])env.d1.sqlite.exec("UPDATE "+table+" SET email='new@example.com' WHERE email='"+reader.id+"@example.com'");
  expect((await tryAgain(failed.id)).status).toBe(409);
  expect(output).toHaveLength(0);
});
test("Feishu retries stay bound to the original destination and stop after three attempts",async()=>{
  const data={hook,secret:"secret-123456",comments:true,friends:true};
  await call("notifications/bot",admin,data,"PUT");
  globalThis.fetch=(async()=>Response.json({code:403,secret:"private"})) as typeof fetch;
  const sample=await call(deliveries+"/test",admin,{channel:"feishu",kind:"comments",confirm:true});
  expect(sample.data.result).toBe("rejected");
  const latest=async()=>(await call(deliveries,admin)).data.items[0];
  const first=await latest();
  await call("notifications/bot",admin,{...data,hook:hook.replace("aa11","bb22")},"PUT");
  expect((await tryAgain(first.id)).status).toBe(409);
  await call("notifications/bot",admin,data,"PUT");
  expect((await tryAgain(first.id)).status).toBe(200);
  expect((await tryAgain((await latest()).id)).status).toBe(200);
  expect((await latest()).attempt).toBe(3);
  expect((await tryAgain((await latest()).id)).status).toBe(409);
});
