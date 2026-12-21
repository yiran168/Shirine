import { afterEach, beforeEach, expect, test } from "bun:test";
import { TestEnvironment, type CreatedUser } from "../helpers/test-env";
import { inboxSchema } from "../../server/src/db/inbox-schema";

const base="/api/discussions", desk=base+"/moderation";
let env:TestEnvironment, owner:CreatedUser, editor:CreatedUser, reader:CreatedUser, member:CreatedUser, post:string;
async function staff(level:"read"|"edit"){
  const user=await env.createUser("inbox_"+level);
  env.d1.sqlite.query("UPDATE users SET role='admin',workspace_access=? WHERE id=?").run(level,user.id);
  return user;
}
beforeEach(async()=>{
  env=new TestEnvironment();
  env.d1.sqlite.exec("PRAGMA foreign_keys=ON");
  owner=await env.createSuperadmin();
  editor=await staff("edit");
  reader=await staff("read");
  member=await env.createUser("reader");
  post="post:"+(await env.createPost({title:"Summer West Lake",slug:"test-lake"})).id;
});
afterEach(()=>env.close());
const call=(url:string,user?:CreatedUser,data?:object,method=data?"POST":"GET")=>env.requestJson(url,{
  method,headers:{"Content-Type":"application/json",Cookie:user?.cookie??""},body:data&&JSON.stringify(data)
});
const add=(key:string,content="A reader",user?:CreatedUser)=>call(base+"/"+key,user,{content});
const groups=async(filter="",user=owner)=>(await call(desk+"/groups"+filter,user)).data;
const badge=async(user=owner)=>(await call(desk+"/badge",user)).data.data;
const mark=async(scope:string,snapshot:any,user=owner)=>call(desk+"/read",user,{scope,published:snapshot.lastPublished??snapshot.published,pending:snapshot.lastPending??snapshot.pending},"PUT");
const review=(mode:string)=>call(desk+"/settings",owner,{mode},"PUT");
const approve=(ids:number[])=>call(desk+"/batch",owner,{action:"approve",ids});

test("only authenticated editors and managers can use the dashboard reply route with verification enabled",async()=>{
  const root=(await add(post)).data.id;
  const save=await call("/api/config/system",owner,{commentTurnstileEnabled:true,turnstileSiteKey:"local"},"PUT");
  expect(save.status).toBe(200);
  const body={content:"Staff reply",parentId:root,expectedAuthor:owner.id};
  const api=desk+"/reply/"+post;
  expect((await call(api,undefined,body)).status).toBe(401);
  for(const user of [member,reader]) expect((await call(api,user,{...body,expectedAuthor:user.id})).status).toBe(403);
  for(const actor of [owner,editor]){
    const reply={...body,expectedAuthor:actor.id};
    expect((await call(api,actor,reply)).status).toBe(201);
    expect((await call(base+"/"+post,actor,{...reply,staffReply:true})).data.code).toBe("VERIFICATION_REQUIRED");
  }
  expect((await call(api,owner,{content:"missing",expectedAuthor:owner.id})).status).toBe(400);
  expect((await call(api,owner,{...body,expectedAuthor:member.id})).status).toBe(409);
  expect((await call(api,owner,{...body,parentId:10000})).status).toBe(400);
  expect((await call(api,owner,{...body,images:["https://media.example/i"]})).status).toBe(400);
  const denied=await env.requestJson(api,{method:"POST",headers:{Cookie:owner.cookie,"Content-Type":"application/json","Sec-Fetch-Site":"cross-site"},body:JSON.stringify(body)});
  expect(denied.status).toBe(403);
  expect((await badge()).unread).toBe(1);
  const details=(await call(desk+"?target="+post,owner)).data.data;
  expect(details.map((r:any)=>r.unread)).toEqual([false,false,true]);
  expect(details.at(-1).answered).toBe(true);
  await call(base+"/"+post+"/policy",owner,{policy:"off"},"PUT");
  expect((await call(api,owner,body)).status).toBe(403);
});

test("unread previews, searches and pages follow the reader's message even below a full page of staff replies",async()=>{
  await add(post,"Earlier");
  await mark("*",await badge());
  await add(post,"Need an answer");
  const push=env.d1.sqlite.query("INSERT INTO discussion_comments(thread_key,user_id,content,created_at) VALUES(?,?,?,unixepoch()+5)");
  for(let i=0;i<35;i++) push.run(post,owner.id,"Review "+i);
  const normal=(await groups()).data[0], latest=(await groups("?view=unread")).data[0];
  expect(normal).toMatchObject({excerpt:"Review 34",published:37,unread:1});
  expect(latest).toMatchObject({excerpt:"Need an answer",published:37,unread:1});
  expect(normal.latest).toBeGreaterThan(latest.latest);
  const detail="?view=published&target="+post+"&focus=unread";
  const list=async(filter="",person=owner)=>(await call(desk+detail+filter,person)).data;
  expect((await list()).data.map((r:any)=>r.content)).toEqual(["Need an answer"]);
  expect((await list("&q=review")).data).toHaveLength(0);
  expect((await list("&q=answer")).hasMore).toBeFalse();
  expect((await list("",editor)).data).toHaveLength(2);
  await review("all");
  await add(post,"Queued");
  const queue=await call(desk+detail.replace("published","pending"),owner);
  expect(queue.data.data.map((r:any)=>r.content)).toEqual(["Queued"]);
  await mark(post,await badge());
  expect((await list()).data).toHaveLength(0);
  expect((await groups("?view=unread")).data).toHaveLength(0);
  expect((await groups()).data[0]).toMatchObject({published:37,pending:1});
  for(const query of ["?focus=unread","?focus=unknown","?view=pinned&target="+post+"&focus=unread","?view=published&focus=flagged"])
    expect((await call(desk+query,owner)).status).toBe(400);
});

test("groups include posts, albums and moments with filters, titles and per-user checkpoints",async()=>{
  const album="album:"+(await env.createAlbum()).id;
  const moment="moment:"+env.d1.sqlite.query("INSERT INTO moments(content) VALUES('Rain at night')").run().lastInsertRowid;
  for(const key of [post,moment,album,post]) expect((await add(key,"Hello "+key)).status).toBe(201);
  const list=(await groups()).data;
  expect(list).toHaveLength(3);
  const first=list.find((g:any)=>g.target===post);
  expect(first).toMatchObject({title:"Summer West Lake",published:2,pending:0,unread:2,excerpt:"Hello "+post});
  const detail=(await call(desk+"/summary?target="+post,owner)).data.thread;
  expect(detail).toMatchObject({published:2,pending:0,unreadPublished:2,unreadQueue:0,pinned:0,unanswered:2});
  expect((await call(desk+"/summary?target=oops",owner)).status).toBe(400);
  expect((await groups("?kind=moment")).data[0].title).toBe("Rain at night");
  expect((await groups("?q=WEST")).data).toHaveLength(1);
  expect((await groups("?view=unanswered")).data).toHaveLength(3);
  expect((await badge()).unread).toBe(4);
  expect((await mark(post,first)).data.data.unread).toBe(2);
  expect((await groups("?view=unread")).data).toHaveLength(2);
  expect((await badge(reader)).unread).toBe(4);
  const snapshot=await badge();
  expect((await add(post,"Still new")).status).toBe(201);
  expect((await mark("*",snapshot)).data.data.unread).toBe(1);
  expect((await groups()).data[0]).toMatchObject({target:post,unread:1,excerpt:"Still new"});
  expect((await mark("*",{published:0,pending:0})).data.data.unread).toBe(1);
  expect((await mark("*",await badge())).data.data.unread).toBe(0);
  expect((await badge(editor)).unread).toBe(5);
  expect((await mark("*",await badge(reader),reader)).data.data.unread).toBe(0);
  expect((await call("/api/admin/stats?activity=1",editor)).data.overview.inbox.unread).toBe(5);
  expect((await call(desk+"/summary",owner)).data.summary.unanswered).toBe(5);
});

test("group paging keeps same-second ties stable and moves a newly active source to the front",async()=>{
  env.d1.sqlite.exec(`WITH RECURSIVE n(id) AS (SELECT 1 UNION ALL SELECT id+1 FROM n WHERE id<39)
    INSERT INTO moments(id,content) SELECT id,'Travel '||id FROM n;
    INSERT INTO discussion_threads(key,moment_id) SELECT 'moment:'||id,id FROM moments;
    INSERT INTO discussion_comments(thread_key,content,created_at)
      SELECT key,'Welcome',1700000000 FROM discussion_threads WHERE moment_id IS NOT NULL;`);
  const batch=await Promise.all([1,2,3].map(page=>groups("?page="+page)));
  expect(batch.map(p=>[p.page,p.data.length,p.hasMore])).toEqual([[1,18,true],[2,18,true],[3,3,false]]);
  const keys=batch.flatMap(p=>p.data.map((g:any)=>g.target));
  expect(new Set(keys).size).toBe(39);
  expect(keys).toEqual([...keys].sort());
  const snapshot=await badge();
  expect(snapshot.unread).toBe(39);
  expect((await mark("*",snapshot)).data.data.unread).toBe(0);
  const last=keys.at(-1);
  expect((await add(last,"New arrival")).status).toBe(201);
  expect((await groups()).data[0]).toMatchObject({target:last,unread:1,published:2,excerpt:"New arrival"});
  expect((await groups("?view=unread")).data).toHaveLength(1);
});

test("a filtered group receipt covers both channels of that source but preserves later arrivals",async()=>{
  const other="album:"+(await env.createAlbum()).id;
  await add(other,"Other public");
  await add(post,"Public");
  await review("all");
  await add(post,"Awaiting");
  await add(other,"Other pending");
  const checkpoint=await badge();
  expect(checkpoint.unread).toBe(4);
  await add(post,"After");
  expect((await mark(post,checkpoint)).data.data.unread).toBe(3);
  const list=(await groups("?view=unread")).data;
  expect(list.find((g:any)=>g.target===post)).toMatchObject({unread:1,unreadQueue:1});
  expect(list.find((g:any)=>g.target===other)).toMatchObject({unread:2,unreadQueue:1});
  const pending=(await call(desk+"?view=pending",owner)).data.data;
  expect((await approve(pending.map((row:any)=>row.id))).data.affected).toBe(3);
  expect((await badge()).unread).toBe(3);
  expect((await badge(editor)).unread).toBe(5);
  expect((await mark("*",{published:(await badge()).published,pending:0})).data.data.unread).toBe(2);
  expect((await groups()).data.map((g:any)=>g.unread)).toEqual([1,1]);
});

test("read state follows the original queue item after approval, deletion and concurrent arrivals",async()=>{
  await review("all");
  await add(post,"first");
  const checkpoint=await badge();
  await add(post,"second");
  const pending=(await groups("?view=pending")).data[0];
  expect(pending).toMatchObject({pending:2,published:0,unread:2,unreadQueue:2});
  expect((await mark("*",checkpoint)).data.data.unread).toBe(1);
  const queue=(await call(desk+"?view=pending",owner)).data.data;
  expect(queue.map((r:any)=>r.unread)).toEqual([true,false]);
  expect((await call(desk+"/summary?target="+post,owner)).data.thread)
    .toMatchObject({published:0,pending:2,unreadPublished:0,unreadQueue:1});
  expect((await approve(queue.map((r:any)=>r.id))).data.affected).toBe(2);
  const live=(await call(desk+"?view=published",owner)).data.data;
  expect(live.map((r:any)=>[r.content,r.unread])).toEqual([["second",true],["first",false]]);
  expect((await badge()).unread).toBe(1);
  expect((await badge(editor)).unread).toBe(2);
  expect((await mark(post,(await groups()).data[0])).data.data.unread).toBe(0);
  await call(desk+"/"+live[0].id,owner,undefined,"DELETE");
  expect((await badge(editor)).unread).toBe(1);
  expect((await groups("?view=deleted")).data[0].unread).toBe(0);
  await add(post,"Third");
  expect((await badge()).unread).toBe(1);
  expect((await groups()).data[0]).toMatchObject({published:1,pending:1,unread:1});
});

test("migration keeps old discussions readable without a flood of alerts and repeated installs leave new arrivals unread",async()=>{
  await add(post);
  await review("all");
  await add(post);
  env.d1.sqlite.exec("DELETE FROM discussion_inbox_start");
  for(const stmt of inboxSchema) env.d1.sqlite.exec(stmt);
  expect((await badge()).unread).toBe(0);
  await add(post,"New");
  for(const stmt of inboxSchema) env.d1.sqlite.exec(stmt);
  expect((await badge()).unread).toBe(1);
  expect((await groups()).data[0]).toMatchObject({published:1,pending:2,unread:1});
});

test("private groups have bounded inputs and a receipt cannot mark future IDs or mutate other accounts",async()=>{
  for(const path of ["/groups","/badge"]) {
    expect((await call(desk+path)).status).toBe(401);
    expect((await call(desk+path,member)).status).toBe(403);
  }
  for(const query of ["?view=wrong","?kind=wrong","?q="+"x".repeat(101)])expect((await call(desk+"/groups"+query,owner)).status).toBe(400);
  const checkpoint={published:900,pending:900};
  expect((await mark("*",checkpoint,member)).status).toBe(403);
  expect((await mark("",checkpoint)).status).toBe(400);
  expect((await mark("post:100",checkpoint)).status).toBe(404);
  expect((await mark("*",checkpoint)).status).toBe(200);
  await add(post);
  await review("all");
  await add(post);
  expect((await badge()).unread).toBe(2);
  expect((await badge(member))).toBeUndefined();
});
