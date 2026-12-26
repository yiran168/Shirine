import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { TestEnvironment, type CreatedUser } from "../helpers/test-env";
import { ensureD1Schema } from "../../server/src/db/migrate";
import { initialPolicy } from "../../shared/workbench";

let env: TestEnvironment;
let manager: CreatedUser, user: CreatedUser;
const path="/api/admin/workbench";
const service={aiApiUrl:"https://ai.example/v1",aiApiKey:"sample-private-test",aiModel:"qa-model",aiEnabled:true};
const policy={...initialPolicy,enabled:true,model:service.aiModel,origin:"https://ai.example"};
const sample={title:"A reading list",description:"Summer notes",content:"## Books\n\nOne day near the sea.",tags:["memo","memo"],category:"Life"};
const article={kind:"article",prompt:"Write a short reading journal",publish:true};
const blocked={reason:"spam",confidence:99};
let reply:unknown;
let beforeReply:(()=>void|Promise<void>)|null;
let requests:string[];
let restoreFetch:()=>void;
beforeEach(async()=>{
  env=new TestEnvironment();
  env.d1.sqlite.exec("PRAGMA foreign_keys=ON");
  manager=await env.createSuperadmin();
  user=await env.createUser("reader");
  reply=sample;
  requests=[];
  beforeReply=null;
  const mock=spyOn(globalThis,"fetch").mockImplementation(async(url,init)=>{
    expect(String(url)).toBe("https://ai.example/v1/chat/completions");
    requests.push(String(init?.body));
    await beforeReply?.();
    return reply instanceof Response ? reply : Response.json({
      choices:[{message:{content:JSON.stringify(reply)},finish_reason:"stop"}],
    });
  });
  restoreFetch=()=>mock.mockRestore();
});
afterEach(()=>{restoreFetch();env.close();});
const one=(query:string)=>env.d1.sqlite.query(query).get() as any;
const send=(url:string,body?:unknown,method=body?"POST":"GET",Cookie=manager.cookie)=>env.requestJson(url,{
  method,headers:{Cookie,"Content-Type":"application/json"},body:body?JSON.stringify(body):undefined,
});
const api=(route:string,body?:unknown,method?:string,cookie?:string)=>send(path+route,body,method,cookie);
const rules=(override={})=>api("/rules",{...policy,...override},"PUT");
async function setup(override={}) {
  expect((await send("/api/config/system",service,"PUT")).status).toBe(200);
  const flags={...policy,...override};
  const mode=flags.members||flags.articles?"full":flags.comments?"review":"confirm";
  expect((await rules({mode,...override})).status).toBe(200);
}
const submit=(input={},direct=false,key=crypto.randomUUID())=>
  api("/jobs",{...input,version:1,requestId:key,direct});
const confirm=(id:number,action="approve")=>api("/jobs/"+id+"/"+action,{});
const member=(action:string,amount=0,targetId=user.id)=>({kind:"member",targetId,action,amount,prompt:"moderator instruction"});
const comment=(id:number,content:string,cookie=user.cookie)=>send("/api/discussions/post:"+id,{content}, "POST",cookie);

test("only management can access the workbench, including under the legacy admin router",async()=>{
  expect((await api("/status",undefined,"GET","")).status).toBe(401);
  const set=(role:string,access:string)=>env.d1.sqlite.query("UPDATE users SET role=?,workspace_access=? WHERE id=?").run(role,access,user.id);
  for(const [role,access] of [["user","manage"],["admin","read"],["admin","edit"]]){
    set(role,access);
    for(const [route,method] of [["/status","GET"],["/progress/test-request-000000","GET"],["/rules","PUT"],["/targets?kind=member","GET"],["/jobs","POST"],["/review-pending","POST"],["/jobs/1/approve","POST"]])
      expect((await api(route,method==="GET"?undefined:{},method,user.cookie)).status).toBe(403);
  }
  set("admin","manage");
  expect((await api("/status",undefined,"GET",user.cookie)).status).toBe(200);
  expect(requests).toHaveLength(0);
});

test("the workspace is opt-in, versioned, provider-bound and does not return the configuration",async()=>{
  expect((await api("/status")).data.data).toMatchObject({policy:initialPolicy,configured:false,used:0});
  expect((await rules()).data.code).toBe("configure");
  await setup();
  const res=await api("/status");
  expect(res.data.data).toMatchObject({configured:true,matched:true,policy:{enabled:true,version:1}});
  expect(JSON.stringify(res.data)).not.toContain(service.aiApiKey);
  expect((await rules()).status).toBe(409);
  expect((await rules({version:1,threshold:79})).status).toBe(400);
  expect((await submit(article,true)).data.code).toBe("manual");
  expect((await send("/api/config/system",{aiModel:"different"},"PUT")).status).toBe(200);
  expect((await submit(article)).data.code).toBe("paused");
  expect(requests).toHaveLength(0);
});

test("legacy AI endpoints are normalized for transport while writes stay bound to the approved configuration",async()=>{
  const original={apiUrl:service.aiApiUrl+"/chat/completions/",apiKey:service.aiApiKey,model:" qa-model "};
  env.d1.sqlite.query("INSERT INTO system_configs(key,value) VALUES ('ai_config',?)").run(JSON.stringify(original));
  expect((await rules()).status).toBe(200);
  const generated=await submit(article);
  expect(generated.status).toBe(200);
  expect(generated.data.data.job.state).toBe("ready");
  expect(requests).toHaveLength(1);
  env.d1.sqlite.query("UPDATE system_configs SET value=? WHERE key='ai_config'").run(JSON.stringify({...original,apiUrl:"https://ai.example/new"}));
  expect((await confirm(generated.data.data.job.id)).status).toBe(409);
  expect((await submit(article)).data.code).toBe("paused");
  expect(requests).toHaveLength(1);
});

test("one article after parallel confirmations, with the public index, calendar and discussion",async()=>{
  await setup();
  const requestId=crypto.randomUUID();
  const first=await submit(article,false,requestId);
  expect(first.data).toMatchObject({success:true,data:{job:{state:"ready",action:"publish"},article:{...sample,tags:["memo"]}}});
  const id=first.data.data.job.id;
  expect((await submit(article,false,requestId)).data.data.job.id).toBe(id);
  expect(requests.length).toBe(1);
  expect(one("SELECT count(*) n FROM posts").n).toBe(0);
  const results=await Promise.all([confirm(id),confirm(id)]);
  expect(results.map(x=>x.status).sort()).toEqual([200,409]);
  const item=one("SELECT * FROM posts");
  expect(item).toMatchObject({draft:0,uid:manager.id,title:sample.title,content:sample.content});
  expect(item.published_at).toBeGreaterThan(0);
  expect(one("SELECT count(*) n FROM posts").n).toBe(1);
  expect(one("SELECT body FROM post_public_text").body).toContain("sea");
  expect(one("SELECT key,policy FROM discussion_threads")).toEqual({key:"post:"+item.id,policy:"public"});
  expect((await send("/api/posts/"+item.slug,undefined,"GET","")).data.post.content).toBe(sample.content);
  expect((await api("/jobs")).data.data.items[0]).toMatchObject({state:"done",title:sample.title,targetId:item.id});
  expect(one("SELECT payload FROM workbench_jobs").payload).toBe("");
});

test("draft fallback never publishes and an explicit auto publish creates a second public article",async()=>{
  await setup({articles:true});
  const plan=await submit(article);
  expect((await confirm(plan.data.data.job.id,"draft")).data.data.job).toMatchObject({state:"done",action:"draft"});
  expect(one("SELECT draft,published_at FROM posts")).toEqual({draft:1,published_at:null});
  expect(one("SELECT count(*) n FROM post_public_text").n).toBe(0);
  expect((await submit(article,true)).data.data.job).toMatchObject({state:"done",auto:true,action:"publish"});
  expect(one("SELECT count(*) n FROM post_public_text").n).toBe(1);
});

test("automatic removal redacts public text, preserves the reply and restores the original comment",async()=>{
  await setup({comments:true});
  const p=await env.createPost();
  reply=blocked;
  const created=await comment(p.id,"ad https://example.org/image.jpg literal@test.example");
  expect(created.status).toBe(201);
  expect(requests).toHaveLength(1);
  expect(requests[0]).not.toContain("example.org");
  expect(requests[0]).not.toContain("literal@");
  expect(requests[0]).not.toContain(user.username);
  const listing=async()=> (await send("/api/discussions/post:"+p.id,undefined,"GET","")).data;
  expect((await listing()).data[0]).toMatchObject({deleted:true,content:"",images:[],name:""});
  const job=(await api("/jobs?view=trash")).data.data.items[0];
  expect(job).toMatchObject({state:"done",recoverable:true,kind:"comment",action:"remove",auto:true});
  expect((await api("/jobs/"+job.id)).data.data.comment.content).toContain("literal@");
  await rules({enabled:false,version:1});
  const other=await env.createUser("second-manager");
  env.d1.sqlite.exec("UPDATE users SET role='admin',workspace_access='manage' WHERE username='second-manager'");
  const restored=await api("/jobs/"+job.id+"/restore",{},"POST",other.cookie);
  expect(restored.status).toBe(200);
  expect(restored.data.data.job).toMatchObject({operator:job.operator,finishedAt:job.finishedAt,state:"restored"});
  expect(restored.data.data.reversal.operator).toBe("User second-manager");
  expect(restored.data.data.effect).toEqual({field:"moderation",before:"comment",after:"trash"});
  expect(JSON.stringify(restored.data.data)).not.toContain("literal@");
  expect((await confirm(job.id,"restore")).status).toBe(409);
  expect((await listing()).data[0].content).toContain("literal@");
  expect(one("SELECT count(*) n FROM workbench_trash").n).toBe(0);
});

test("inbox review visits a fixed selection, shows advice and never publishes or removes a pending item",async()=>{
  await setup();
  const p=await env.createPost(), other=await env.createPost({title:"Other",slug:"other"});
  const base="/api/discussions/moderation";
  await send(base+"/settings",{mode:"all"},"PUT");
  for (const id of [p.id,other.id,p.id]) expect((await comment(id,"Check "+id)).status).toBe(202);
  const target="post:"+p.id;
  const snapshot={through:(await send(base+"/badge")).data.data.pending,version:1,target};
  expect((await comment(p.id,"Too new")).status).toBe(202);
  reply=blocked;
  const review=(fields={})=>api("/review-pending",{...snapshot,...fields});
  for(const value of [{direct:true},{before:50},{through:0},{target:"x"},{version:"1"}])
    expect((await review(value)).status).toBe(400);
  expect((await review({version:2})).status).toBe(409);
  expect(requests).toHaveLength(0);
  const first=(await review()).data.data;
  expect(first).toMatchObject({targetId:3,state:"ready",reason:"spam",more:true});
  reply={reason:"ordinary",confidence:95};
  expect((await review({before:first.targetId})).data.data)
    .toMatchObject({targetId:1,state:"skipped",reason:"ordinary",more:false});
  expect((await review()).data.data).toEqual({targetId:null,more:false});
  expect(requests).toHaveLength(2);
  expect(requests.join("")).not.toContain("Too new");
  const page=(await send(base+"?view=pending&target="+target)).data.data;
  expect(page[0].aiReason).toBeNull();
  expect(page[1]).toMatchObject({aiReason:"spam",aiConfidence:99,aiAction:"remove"});
  const advice=async(cookie?:string)=>(await send(base+"/groups?view=pending",undefined,"GET",cookie)).data.data;
  expect((await advice())[0]).toMatchObject({target,flagged:1});
  expect((await advice())[1].flagged).toBe(0);
  for (const view of ["sources","unread"]) {
    const groups=(await send(base+"/groups?view="+view)).data.data;
    expect(groups[0]).toMatchObject({target,flagged:1});
    expect(groups[1].flagged).toBe(0);
  }
  expect(page[2]).toMatchObject({aiReason:"ordinary",aiAction:"keep"});
  expect(one("SELECT count(*) n FROM discussion_queue").n).toBe(4);
  expect(one("SELECT count(*) n FROM discussion_comments").n).toBe(0);
  expect((await review({target:""})).data.data).toMatchObject({targetId:2,more:false});
  expect((await send(base+"/batch",{action:"approve",ids:[3]})).data.affected).toBe(1);
  expect(one("SELECT state FROM workbench_jobs WHERE target_id=3").state).toBe("canceled");
  expect((await advice()).map((g:any)=>g.flagged)).toEqual([0,0]);
  expect((await confirm(1)).status).toBe(409);
  expect((await send("/api/discussions/"+target)).data.data[0]).not.toHaveProperty("aiReason");
  env.d1.sqlite.query("UPDATE users SET role='admin', workspace_access='edit' WHERE id=?").run(user.id);
  expect((await send(base+"?view=pending",undefined,"GET",user.cookie)).data.data[0]).not.toHaveProperty("aiReason");
  expect((await advice(user.cookie))[0]).not.toHaveProperty("flagged");
  for(const level of ["read","edit"]){
    env.d1.sqlite.query("UPDATE users SET workspace_access=? WHERE id=?").run(level,user.id);
    expect((await send(base+"/summary?target="+target,undefined,"GET",user.cookie)).data).not.toHaveProperty("review");
    for(const route of ["","/groups"])
      expect((await send(base+route+"?view=pending&focus=flagged",undefined,"GET",user.cookie)).status).toBe(403);
  }
});

test("flagged advice is filterable before pagination and review counts use the same eligibility as the next batch",async()=>{
  await setup();
  const base="/api/discussions/moderation";
  const p=await env.createPost(), target="post:"+p.id;
  const other=await env.createPost({title:"Unrelated",slug:"unrelated"});
  const summary=async(thread="")=>(await send(base+"/summary"+(thread ? "?target="+thread : ""))).data.review;
  const list=async(path="",extra="")=>(await send(base+path+"?view=pending&focus=flagged"+extra)).data;
  await send(base+"/settings",{mode:"all"},"PUT");
  await comment(p.id,"Remove this");
  await comment(other.id,"Different thread");
  const review=()=>api("/review-pending",{version:1,target,through:100});
  reply=blocked;
  expect((await review()).data.data.targetId).toBe(1);
  const push=env.d1.sqlite.query("INSERT INTO discussion_queue(thread_key,content) VALUES(?,?)");
  for(let i=0;i<35;i++) push.run(target,"Newer "+i);
  push.run(target,"");
  expect(await summary()).toEqual({eligible:36,flagged:1});
  expect(await summary(target)).toEqual({eligible:35,flagged:1});
  expect(await summary("post:"+other.id)).toEqual({eligible:1,flagged:0});
  expect((await list("/groups")).data).toHaveLength(1);
  expect((await list("/groups")).data[0]).toMatchObject({target,excerpt:"Remove this",pending:1,flagged:1});
  expect((await list("/groups","&q=newer")).data).toHaveLength(0);
  expect((await list("","&target="+target)).data.map((r:any)=>r.id)).toEqual([1]);
  expect((await list("","&target="+target)).hasMore).toBeFalse();
  expect((await list("","&q=newer")).data).toHaveLength(0);
  expect((await send(base+"/groups?view=sources&focus=flagged")).status).toBe(400);
  env.d1.sqlite.exec("UPDATE workbench_jobs SET created_at=unixepoch()-90000");
  expect(await summary(target)).toEqual({eligible:36,flagged:0});
  expect((await list()).data).toHaveLength(0);
  expect((await list("/groups")).data).toHaveLength(0);
  for(const [state,eligible] of [["running",35],["restored",35],["canceled",35],["failed",36],["expired",36]]){
    env.d1.sqlite.query("UPDATE workbench_jobs SET state=?,created_at=unixepoch()").run(state);
    expect(await summary(target)).toEqual({eligible,flagged:0});
  }
  env.d1.sqlite.exec("UPDATE workbench_jobs SET state='running',created_at=unixepoch()-200");
  expect(await summary(target)).toEqual({eligible:36,flagged:0});
  expect((await review()).data.data.targetId).toBe(37);
  expect(await summary(target)).toEqual({eligible:35,flagged:1});
  await rules({version:1});
  expect(await summary(target)).toEqual({eligible:36,flagged:0});
  expect((await list()).data).toHaveLength(0);
  expect(requests).toHaveLength(2);
});

test("repeated pending review shares one reservation, handles retries, skips image-only content and respects the quota",async()=>{
  await setup({dailyLimit:3});
  const p=await env.createPost();
  await send("/api/discussions/moderation/settings",{mode:"all"},"PUT");
  expect((await comment(p.id,"Queued")).status).toBe(202);
  env.d1.sqlite.query("INSERT INTO discussion_queue(thread_key,images,content) VALUES(?,?,'')")
    .run("post:"+p.id,'["https://example.org/sample.png"]');
  const review=()=>api("/review-pending",{version:1,through:10});
  reply=new Response("later",{status:500});
  expect((await review()).data.data).toMatchObject({state:"failed",more:false});
  reply={reason:"uncertain",confidence:41};
  const both=await Promise.all([review(),review()]);
  expect(both.some(r=>r.data.data?.reason==="uncertain")).toBeTrue();
  expect(requests).toHaveLength(2);
  expect(requests.join("")).not.toContain("sample.png");
  expect((await review()).data.data.targetId).toBeNull();
  await comment(p.id,"One");
  await comment(p.id,"Two");
  reply=blocked;
  expect((await review()).data.data.state).toBe("ready");
  expect((await review()).status).toBe(429);
  expect(requests).toHaveLength(3);
  expect(one("SELECT count(*) n FROM discussion_queue").n).toBe(4);
  expect((await send("/api/discussions/moderation/batch",{action:"reject",ids:[4]})).data.affected).toBe(1);
  expect(one("SELECT state FROM workbench_jobs WHERE target_id=4").state).toBe("canceled");
});

test("queue items never become public through AI, even when restored",async()=>{
  await setup({comments:true});
  const p=await env.createPost();
  reply=blocked;
  expect((await send("/api/discussions/moderation/settings",{mode:"all"},"PUT")).status).toBe(200);
  expect((await comment(p.id,"spam in review")).status).toBe(202);
  expect(one("SELECT count(*) n FROM discussion_queue").n).toBe(0);
  const job=one("SELECT id,kind FROM workbench_jobs");
  expect(job.kind).toBe("queue");
  expect((await confirm(job.id,"restore")).status).toBe(200);
  expect(one("SELECT count(*) n FROM discussion_comments").n).toBe(0);
  expect(one("SELECT content FROM discussion_queue").content).toBe("spam in review");
});

test("low confidence stays in review and cancellation, human pinning or a policy change wins",async()=>{
  await setup({comments:true});
  const p=await env.createPost();
  reply={reason:"abuse",confidence:88};
  await comment(p.id,"ambiguous");
  let job=(await api("/jobs?view=ready")).data.data.items[0];
  expect(job).toMatchObject({state:"ready",auto:false});
  env.d1.sqlite.exec("UPDATE discussion_comments SET pinned=1");
  expect((await confirm(job.id)).status).toBe(409);
  expect((await confirm(job.id,"cancel")).status).toBe(200);
  expect((await confirm(job.id)).status).toBe(409);
  expect(one("SELECT deleted FROM discussion_comments").deleted).toBe(0);
  await comment(p.id,"ambiguous two");
  job=(await api("/jobs?view=ready")).data.data.items[0];
  expect((await api("/status")).data.data.pending).toBe(1);
  await rules({version:1,enabled:false});
  expect((await api("/status")).data.data.pending).toBe(0);
  expect((await api("/jobs?view=ready")).data.data.items).toHaveLength(0);
  expect((await api("/jobs?view=all")).data.data.items[0]).toMatchObject({id:job.id,stale:true});
  expect((await confirm(job.id)).status).toBe(409);
  expect((await api("/jobs/"+job.id)).data.data.job.stale).toBe(true);
  expect(requests).toHaveLength(2);
});

test("a single-use member adjustment and its ledger are atomic",async()=>{
  await setup({members:true});
  reply={action:"points",amount:15};
  const r=await submit(member("points",15),true);
  expect(r.data).toMatchObject({success:true,data:{job:{state:"done",amount:15},member:{points:15}}});
  expect((await confirm(r.data.data.job.id)).status).toBe(409);
  expect(one("SELECT type,amount,balance_after FROM point_transactions")).toEqual({type:"admin_adjust",amount:15,balance_after:15});
  expect((await submit(member("points",15,manager.id),true)).status).toBe(409);
  expect((await submit(member("points",-25),true)).status).toBe(409);
  expect((await submit(member("points",1200),true)).status).toBe(400);
  expect(requests).toHaveLength(1);
});

test("a manager must name the action for direct execution and decisions cannot retarget or increase amounts",async()=>{
  await setup({members:true});
  reply={action:"points",amount:100};
  expect((await submit(member("points",10),true)).data.data.job.reason).toBe("conflict");
  expect((await submit(member("suggest"),true)).status).toBe(409);
  reply={action:"ban",amount:0,targetId:manager.id};
  expect((await submit(member("ban"),true)).data.data.job.reason).toBe("invalid");
  reply={action:"ban",amount:0};
  const preview=(await submit(member("suggest"))).data.data;
  env.d1.sqlite.query("UPDATE users SET role='admin' WHERE id=?").run(user.id);
  expect((await confirm(preview.job.id)).status).toBe(409);
  expect(one("SELECT count(*) n FROM users WHERE status='banned'").n).toBe(0);
});

test("ban, unban, mute and unmute use the normal account and discussion states",async()=>{
  await setup({members:true});
  for (const [action,amount] of [["mute",7],["unmute",0],["ban",0],["unban",0]] as const) {
    reply={action,amount};
    const result=await submit(member(action,amount),true);
    expect(result.data.data.job.state).toBe("done");
    const account=result.data.data.member;
    if (action==="mute") expect(account.mutedUntil).toBeGreaterThan(Date.now()/1000);
    else expect(account.mutedUntil).toBe(0);
    expect(account.status).toBe(action==="ban"?"banned":"active");
  }
  expect(one("SELECT session_version FROM users WHERE role='user'").session_version).toBe(3);
});

test("pausing in flight prevents a write, and exhausted daily quota does not call the service",async()=>{
  await setup({articles:true,dailyLimit:1});
  beforeReply=()=>env.d1.sqlite.exec("UPDATE workbench_rules SET enabled=0,version=version+1");
  expect((await submit(article,true)).data.data.job.reason).toBe("paused");
  expect(one("SELECT count(*) n FROM posts").n).toBe(0);
  await rules({version:2,dailyLimit:1});
  expect((await submit({...article,version:3})).status).toBe(409);
  expect((await api("/jobs",{...article,version:3,direct:false,requestId:crypto.randomUUID()})).status).toBe(429);
  expect(requests.length).toBe(1);
});

const update={kind:"moment",publish:true,prompt:"Share an evening observation"};
const sampleUpdate={content:"街灯亮了起来。",category:"街拍",tags:["摄影","#摄影","夜色"],mood:"🌙"};

test("server enforces the three modes including disabled scopes and disallows inconsistent flags",async()=>{
  await setup({comments:true});
  expect((await api("/status")).data.data.policy.mode).toBe("review");
  for (const input of [article,update,member("points",1)]) {
    expect((await submit(input,true)).data.code).toBe("manual");
  }
  for (const bad of [{mode:"invalid"},{mode:"review"},{mode:"confirm",comments:true},
      {mode:"review",comments:true,members:true},{mode:"confirm",articles:true}]) {
    expect((await rules({version:1,...bad})).status).toBe(400);
  }
  expect((await rules({version:1,mode:"full",members:true})).status).toBe(200);
  const run=(input:object)=>api("/jobs",{...input,version:2,direct:true,requestId:crypto.randomUUID()});
  expect((await run(update)).data.code).toBe("manual");
  expect((await run({kind:"comment",targetId:5})).data.code).toBe("manual");
  expect(requests).toHaveLength(0);
});

test("publishing a moment keeps metadata, calendar, editing, public DTO and comments together",async()=>{
  await setup({articles:true});
  reply=sampleUpdate;
  const result=await submit(update);
  const id=result.data.data.job.id;
  const fields={...sampleUpdate,tags:["摄影","夜色"]};
  expect(result.data.data).toMatchObject({job:{state:"ready",kind:"moment",action:"publish"},moment:fields});
  expect(one("SELECT count(*) n FROM moments").n).toBe(0);
  const pair=await Promise.all([confirm(id),confirm(id)]);
  expect(pair.map(item=>item.status).sort()).toEqual([200,409]);
  const row=one("SELECT * FROM moments");
  expect(row).toMatchObject({...fields,tags:JSON.stringify(fields.tags),uid:manager.id,draft:0,location:""});
  expect(row.published_at).toBeGreaterThan(0);
  expect(one("SELECT * FROM discussion_threads")).toMatchObject({moment_id:row.id,key:"moment:"+row.id,policy:"public"});
  expect((await send("/api/moments",undefined,"GET","")).data.data[0]).toMatchObject({...fields,draft:false});
  expect((await api("/jobs/"+id)).data.data.job).toMatchObject({state:"done",targetId:row.id,title:fields.content});
  expect((await submit(update,true)).data.data.job.state).toBe("failed");
  expect(one("SELECT count(*) n FROM moments").n).toBe(1);
  reply={...sampleUpdate,content:"雨歇了。"};
  const draft=await submit(update);
  expect((await confirm(draft.data.data.job.id,"draft")).data.data.job.action).toBe("draft");
  expect(one("SELECT published_at FROM moments WHERE draft=1").published_at).toBeNull();
  expect((await send("/api/moments",undefined,"GET","")).data.data.length).toBe(1);
  reply={...sampleUpdate,content:"街边的晚风。"};
  expect((await submit(update,true)).data.data.job).toMatchObject({state:"done",auto:true,action:"publish"});
});

test("public examples are scope-specific, reuse spelling and never include private metadata or body",async()=>{
  await setup({articles:true});
  env.d1.sqlite.exec(`INSERT INTO posts(slug,title,content,category,tags,permission_type,draft,encrypted,password) VALUES
    ('one','private-title','private-body','Life','["Memo","test@example.org"]','public',0,0,''),
    ('two','two','b','hidden1','[]','login_required',0,0,''),
    ('three','three','c','hidden2','[]','public',1,0,''),
    ('four','four','d','hidden3','[]','public',0,1,''),
    ('five','five','e','hidden4','[]','public',0,0,'password');
    INSERT INTO moments(content,category,tags,draft) VALUES ('private-moment','旅行','["风景"]',0),('not-ready','hidden5','[]',1);`);
  reply={...sample,category:" lＩFe ",tags:["#memo","MEMO","Music"]};
  const res=await submit(article);
  expect(res.data.data.article).toMatchObject({category:"Life",tags:["Memo","Music"]});
  const data=(index:number)=>JSON.parse(JSON.parse(requests[index]).messages[1].content);
  expect(data(0).labels).toEqual({categories:["Life"],tags:["Memo"]});
  reply=sampleUpdate;
  await submit(update);
  expect(data(1).labels).toEqual({categories:["旅行"],tags:["风景"]});
  expect(requests.join("")).not.toMatch(/private-|hidden\d|test@example/);
});

test("autonomous writing rejects incomplete metadata and does not reveal expired previews",async()=>{
  await setup({articles:true});
  for(const bad of [{...sample,description:" "},{...sample,tags:["#"]},{...sample,category:""},
      {...sampleUpdate,mood:"smile"},{...sampleUpdate,category:"https://example.org"},{...sampleUpdate,tags:[]}]) {
    reply=bad;
    const result=await submit("mood" in bad ? update : article,true);
    expect(result.data.data.job).toMatchObject({state:"failed",reason:"invalid"});
  }
  expect(one("SELECT count(*) n FROM posts").n).toBe(0);
  expect(one("SELECT count(*) n FROM moments").n).toBe(0);
  reply=sampleUpdate;
  const {id}=(await submit(update)).data.data.job;
  env.d1.sqlite.exec("UPDATE workbench_jobs SET created_at=unixepoch()-86401");
  expect((await api("/jobs?view=ready")).data.data.items).toHaveLength(0);
  const old=(await api("/jobs/"+id)).data.data;
  expect(old.job).toMatchObject({state:"expired",title:""});
  expect(old.moment).toBeUndefined();
  expect((await confirm(id)).status).toBe(409);
  await api("/status");
  expect(one("SELECT count(*) n FROM workbench_jobs WHERE payload<>''").n).toBe(0);
});

test("unsupported output and provider failure leave the site unchanged",async()=>{
  await setup({articles:true,comments:true});
  const p=await env.createPost();
  for (const content of ["<img src='hello'>","[video](https://example.org)","::: login\nsecret", ""]) {
    reply={...sample,content};
    expect((await submit(article,true)).data.data.job.state).toBe("failed");
  }
  reply=new Response("unavailable",{status:503});
  expect((await comment(p.id,"reader comment")).status).toBe(201);
  expect((await comment(p.id,"staff message",manager.cookie)).status).toBe(201);
  expect(one("SELECT count(*) n FROM discussion_comments WHERE deleted=0").n).toBe(2);
  expect(one("SELECT count(*) n FROM posts").n).toBe(1);
  expect(requests).toHaveLength(5);
  expect((await api("/status")).data.data.failed).toBe(5);
});

const undo=(id:number)=>api("/jobs/"+id+"/undo",{confirm:true});

test("published writing can be withdrawn once, preserving authorship and clearing public search",async()=>{
  await setup({articles:true});
  const {job}= (await submit(article,true)).data.data;
  expect(job.undoUntil).toBeGreaterThan(job.finishedAt);
  expect((await api("/jobs?view=undo")).data.data.items.map((j:any)=>j.id)).toEqual([job.id]);
  expect((await confirm(job.id,"undo")).status).toBe(400);
  expect((await api("/jobs/"+job.id+"/undo",{confirm:true},"POST",user.cookie)).status).toBe(403);
  const outcomes=await Promise.all([undo(job.id),undo(job.id)]);
  expect(outcomes.map(r=>r.status).sort()).toEqual([200,409]);
  const result=(await api("/jobs/"+job.id)).data.data;
  expect(result.job).toMatchObject({state:"restored",finishedAt:job.finishedAt,published:false,undoUntil:null});
  expect(result.reversal.operator).toBe(job.operator);
  expect(one("SELECT draft,title FROM posts WHERE id="+job.targetId)).toMatchObject({draft:1,title:sample.title});
  expect(one("SELECT count(*) n FROM post_public_text WHERE post_id="+job.targetId).n).toBe(0);
  expect((await api("/jobs?view=undo")).data.data.items).toEqual([]);
  reply=sampleUpdate;
  const moment=(await submit(update,true)).data.data.job;
  expect((await undo(moment.id)).status).toBe(200);
  expect(one("SELECT draft FROM moments WHERE id="+moment.targetId).draft).toBe(1);
});

test("writing edits invalidate undo even with the original timestamp, and expired operations stay closed",async()=>{
  await setup({articles:true});
  const {job}= (await submit(article,true)).data.data;
  env.d1.sqlite.exec("UPDATE posts SET title='hand edited' WHERE id="+job.targetId);
  expect((await undo(job.id)).status).toBe(409);
  expect(one("SELECT draft FROM posts WHERE id="+job.targetId).draft).toBe(0);
  reply=sampleUpdate;
  const moment=(await submit(update,true)).data.data.job;
  env.d1.sqlite.exec("UPDATE workbench_undo SET expires_at=unixepoch()");
  expect((await undo(moment.id)).status).toBe(409);
});

test("points use a reversing transaction only once and never overwrite later balance changes",async()=>{
  await setup({members:true});
  reply={action:"points",amount:15};
  const {id}=(await submit(member("points",15),true)).data.data.job;
  expect((await undo(id)).status).toBe(200);
  expect((await undo(id)).status).toBe(409);
  expect(one("SELECT amount,balance_after FROM point_transactions WHERE idempotency_key='workbench-undo-"+id+"'"))
    .toMatchObject({amount:-15,balance_after:0});
  const other=(await submit(member("points",15),true)).data.data.job;
  env.d1.sqlite.exec("UPDATE users SET points=points+1 WHERE id="+user.id);
  expect((await undo(other.id)).status).toBe(409);
  expect(one("SELECT points FROM users WHERE id="+user.id).points).toBe(16);
});

test("reversals never revive old sessions, extend a mute or touch a promoted member", async()=>{
  await setup({members:true});
  const act=async(action:string,amount=0)=>{
    reply={action,amount};
    return (await submit(member(action,amount),true)).data.data.job;
  };
  const ban=await act("ban");
  expect((await undo(ban.id)).status).toBe(200);
  expect(one("SELECT status,session_version FROM users WHERE id="+user.id)).toMatchObject({status:"active",session_version:3});
  const mute=await act("mute",7);
  const deadline=one("SELECT until_at FROM discussion_mutes").until_at;
  const unmute=await act("unmute");
  expect((await undo(mute.id)).status).toBe(409);
  expect((await undo(unmute.id)).status).toBe(200);
  expect(one("SELECT until_at FROM discussion_mutes").until_at).toBe(deadline);
  const final=await act("ban");
  env.d1.sqlite.exec("UPDATE users SET role='admin' WHERE id="+user.id);
  expect((await undo(final.id)).status).toBe(409);
});

test("live status is author-scoped and cancellation while the model is responding cannot publish or run twice",async()=>{
  await setup({articles:true});
  const other=await env.createSuperadmin("other-manager");
  const key=crypto.randomUUID();
  const poll=async(cookie=manager.cookie)=>(await api("/progress/"+key,undefined,"GET",cookie)).data.data.task;
  expect(await poll()).toBeNull();
  expect((await api("/progress/short")).status).toBe(400);
  let finish!:()=>void,started!:()=>void;
  const hold=new Promise<void>(resolve=>finish=resolve);
  const contacted=new Promise<void>(resolve=>started=resolve);
  beforeReply=async()=>{started();await hold;};
  const pending=submit(article,true,key);
  await contacted;
  try {
    const during=await poll();
    expect(during).toMatchObject({state:"running",preparedAt:null,auto:true});
    expect(Object.keys(during).sort()).toEqual(["auto","createdAt","id","preparedAt","state"]);
    expect(await poll(other.cookie)).toBeNull();
    expect((await api("/jobs?view=running&kind=article")).data.data.items[0].id).toBe(during.id);
    expect((await api("/jobs?view=running&kind=member")).data.data.items).toHaveLength(0);
    expect((await api("/jobs?kind=unknown")).status).toBe(400);
    expect((await confirm(during.id,"cancel")).status).toBe(200);
    expect((await poll()).state).toBe("canceled");
    expect((await api("/jobs?view=running")).data.data.items).toHaveLength(0);
  } finally {finish();}
  const output=(await pending).data.data;
  expect(output.job.state).toBe("canceled");
  expect(output.effect).toBeUndefined();
  expect((await submit(article,true,key)).data.data.job.state).toBe("canceled");
  expect((await api("/status")).data.data.used).toBe(1);
  expect(requests).toHaveLength(1);
  expect(one("SELECT count(*) n FROM posts").n).toBe(0);
});

test("past effects keep only the executed changes after later edits, without storing instructions or writing bodies",async()=>{
  await setup({members:true,articles:true});
  const first=(await submit(article,true)).data.data;
  expect(first.job.preparedAt).toBeGreaterThanOrEqual(first.job.createdAt);
  expect(first.job.finishedAt).toBeGreaterThanOrEqual(first.job.preparedAt);
  expect(first.effect).toEqual({field:"publication",title:sample.title,category:sample.category,tags:["memo"],after:"publish"});
  env.d1.sqlite.exec("UPDATE posts SET title='New title',category='Changed',tags='[]'");
  const detail=(await api("/jobs/"+first.job.id)).data.data;
  expect(detail.job).toMatchObject({title:"New title",undoUntil:null});
  expect(detail.effect).toEqual(first.effect);
  expect(detail.taxonomy.category).toBe("Changed");
  reply=sampleUpdate;
  const second=(await submit(update,false)).data.data;
  const draft=(await confirm(second.job.id,"draft")).data.data;
  expect(draft.effect).toEqual({field:"publication",category:"街拍",tags:["摄影","夜色"],after:"draft"});
  reply={action:"points",amount:23};
  const points=(await submit(member("points",23),true)).data.data;
  expect(points.effect).toEqual({field:"points",before:0,after:23});
  const other=await env.createUser("admin-with-access");
  env.d1.sqlite.exec("UPDATE users SET role='admin',workspace_access='manage' WHERE username='admin-with-access'");
  const reversal=await api("/jobs/"+points.job.id+"/undo",{confirm:true},"POST",other.cookie);
  expect(reversal.data.data).toMatchObject({effect:points.effect,member:{points:0},reversal:{operator:"User admin-with-access"}});
  const history=JSON.stringify(env.d1.sqlite.query("SELECT payload,stamp,effect FROM workbench_jobs").all());
  for (const text of [article.prompt,sample.content,sample.description,sampleUpdate.content,"moderator instruction","sample-private-test"])
    expect(history).not.toContain(text);
  expect((await api("/jobs?kind=member")).data.data.items[0].effect).toBeUndefined();
  expect((await api("/jobs?kind=article&before="+points.job.id)).data.data.items.map((r:any)=>r.id)).toEqual([first.job.id]);
  env.d1.sqlite.exec("UPDATE users SET role='admin' WHERE username='reader'");
  expect((await api("/jobs/"+points.job.id)).data.data.effect).toBeUndefined();
});

test("actual mute and account transitions retain only their original values",async()=>{
  await setup({members:true});
  const act=async(action:string,amount=0)=>{
    reply={action,amount};
    return (await submit(member(action,amount),true)).data.data.effect;
  };
  expect(await act("ban")).toEqual({field:"status",before:"active",after:"banned"});
  expect(await act("unban")).toEqual({field:"status",before:"banned",after:"active"});
  const mute=await act("mute",1);
  expect(mute).toEqual({field:"mute",before:0,after:one("SELECT until_at FROM discussion_mutes").until_at});
  expect(await act("unmute")).toEqual({field:"mute",before:mute.after,after:0});
});

test("a changed model, removed key or revoked authorizer no longer counts as a pending decision",async()=>{
  await setup();
  const {id}=(await submit(article)).data.data.job;
  const waiting=async(expected:number)=>{
    expect((await api("/status")).data.data.pending).toBe(expected);
    expect((await api("/jobs?view=ready&kind=article")).data.data.items).toHaveLength(expected);
    expect((await api("/jobs/"+id)).data.data.job.stale).toBe(!expected);
  };
  await waiting(1);
  env.d1.sqlite.exec("UPDATE system_configs SET value=json_set(value,'$.model','other') WHERE key='ai_config'");
  await waiting(0);
  env.d1.sqlite.exec("UPDATE system_configs SET value=json_set(value,'$.model','qa-model') WHERE key='ai_config'");
  await waiting(1);
  env.d1.sqlite.exec("UPDATE workbench_rules SET owner_id=NULL");
  await waiting(0);
  env.d1.sqlite.exec("UPDATE workbench_rules SET owner_id="+manager.id+"; UPDATE system_configs SET value=json_remove(value,'$.apiKey','$.encryptedKey') WHERE key='ai_config'");
  await waiting(0);
  expect((await confirm(id)).status).toBe(409);
  expect(one("SELECT count(*) n FROM posts").n).toBe(0);
});

test("interrupted jobs expire in the progress, detail and filtered log before periodic cleanup",async()=>{
  await setup({articles:true});
  const requestId=crypto.randomUUID();
  beforeReply=async()=>{
    env.d1.sqlite.exec("UPDATE workbench_jobs SET created_at=unixepoch()-181");
    const task=(await api("/progress/"+requestId)).data.data.task;
    expect(task.state).toBe("expired");
    expect((await api("/jobs/"+task.id)).data.data.job).toMatchObject({state:"expired",reason:"timeout"});
    expect((await api("/jobs?view=running")).data.data.items).toHaveLength(0);
    expect((await api("/jobs?view=failed")).data.data.items[0].id).toBe(task.id);
  };
  const result=await submit(article,true,requestId);
  expect(result.data.data.job).toMatchObject({state:"expired",reason:"timeout"});
  expect(one("SELECT count(*) n FROM posts").n).toBe(0);
  expect(one("SELECT state FROM workbench_jobs").state).toBe("expired");
});

test("history does not expose publication data after the target was removed",async()=>{
  await setup({articles:true});
  const job=(await submit(article,true)).data.data.job;
  env.d1.sqlite.query("DELETE FROM posts WHERE id=?").run(job.targetId);
  const history=(await api("/jobs/"+job.id)).data.data;
  expect(history.effect).toBeUndefined();
  expect(history.job.title).toBe("");
});

test("a repeated upgrade keeps legacy previews, execution records and reversal rights intact",async()=>{
  await setup({articles:true,members:true});
  const written=(await submit(article,true)).data.data.job;
  reply={action:"points",amount:7};
  const waiting=(await submit(member("points",7),false)).data.data.job;
  env.d1.sqlite.exec("ALTER TABLE workbench_jobs DROP COLUMN prepared_at; ALTER TABLE workbench_jobs DROP COLUMN effect;");
  await ensureD1Schema(env.env.DB);
  await ensureD1Schema(env.env.DB);
  const old=(await api("/jobs/"+written.id)).data.data;
  expect(old.job).toMatchObject({state:"done",preparedAt:null,title:sample.title});
  expect(old.effect).toBeUndefined();
  expect(old.job.undoUntil).toBe(written.undoUntil);
  expect((await undo(written.id)).data.data.job.state).toBe("restored");
  expect(one("SELECT draft FROM posts").draft).toBe(1);
  expect((await api("/jobs/"+waiting.id)).data.data.job).toMatchObject({state:"ready",preparedAt:null});
  expect((await confirm(waiting.id)).data.data.effect).toEqual({field:"points",before:0,after:7});
  expect((await undo(waiting.id)).data.data.member.points).toBe(0);
  expect(requests).toHaveLength(2);
});
