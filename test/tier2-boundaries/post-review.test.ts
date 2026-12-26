import { beforeEach, afterEach, test, expect } from "bun:test";
import { ensureD1Schema } from "../../server/src/db/migrate";
import { TestEnvironment } from "../helpers/test-env";
import { mediaReferences } from "../../server/src/core/media-references";
import { updateWithRevision } from "../../server/src/core/editor";
import { filterWriting } from "../../client/src/utils/admin-writing-list";

let env:TestEnvironment;
let admin:string, editor:string, reader:string, member:string, path:string, live:string, editToken:string;
const call=(url:string,Cookie=admin,method="GET",data?:object) => env.requestJson("/api/"+url,{
  method,headers:{Cookie,"Content-Type":"application/json"},body:data && JSON.stringify(data),
});
const doc={title:"新标题",description:"新的摘要",content:"新版本 sharedword",category:"相机",tags:"一,二, 一",image:"/api/blob/review.webp",coverFocus:"22% 33%"};
const submit=(version="",document:object=doc,user=editor)=>call(path,user,"PUT",{version,document,editToken});
const accept=(version:string,who=admin,confirmPrivacy=false)=>call(path+"/approve",who,"POST",{editToken,version,confirmPrivacy});
beforeEach(async()=>{
  env=new TestEnvironment();
  env.d1.sqlite.exec("PRAGMA foreign_keys=ON");
  admin=(await env.createSuperadmin()).cookie;
  editor=(await env.createUser("editor")).cookie;
  reader=(await env.createUser("reader")).cookie;
  member=(await env.createUser("member")).cookie;
  env.d1.sqlite.exec("UPDATE users SET role='admin', workspace_access=CASE WHEN username='editor' THEN 'edit' ELSE 'read' END WHERE username IN ('editor','reader')");
  const p=await env.createPost({title:"old",slug:"same",content:"liveword"});
  path="admin/editor/reviews/"+p.id;
  live="posts/"+p.id;
  editToken=(await call(live,editor)).data.data.editToken;
});
afterEach(()=>env.close());

test("handoff is opt-in and publication changes the article, search and revision together",async()=>{
  const old=await call("admin/editor/draft/1",editor,"PUT",{version:"",document:{...doc,content:"private"}});expect(old.status).toBe(200);
  expect((await call(path)).data.review).toBeNull();
  const res=await submit("",{...doc,password:"never",permissionType:"public",slug:"oops",pinned:true});
  expect(res.status).toBe(200);
  const v=res.data.version;
  expect((await submit()).status).toBe(409);
  expect((await call(path)).data.review).toMatchObject({mine:false,state:"pending",stale:false,version:v});
  expect((await call(path,editor)).data.review.mine).toBe(true);
  expect(JSON.stringify((await call(path)).data)).not.toMatch(/never|private|oops/);
  expect((await call(live,"")).data.data.title).toBe("old");
  expect((await call(live,member)).data.data.reviewState).toBeUndefined();
  const list=(await call("posts?view=metadata",editor)).data.data;
  expect(list[0].reviewState).toBe("pending");
  expect(filterWriting([{...list[0],kind:"post"}],{status:"review",search:"",category:"",tag:"",order:"",day:null})).toHaveLength(1);
  expect((await call("posts?view=metadata&public=1",admin)).data.data[0].reviewState).toBeUndefined();
  expect((await call("posts?search=sharedword","")).data.data).toHaveLength(0);
  const report=await mediaReferences(env.env,"https://shirine.test","review.webp");
  expect(report.examples.some(e=>e.kind==="editorDraft" && e.id==="review-1")).toBe(true);
  expect((await accept(v,editor)).status).toBe(403);
  expect((await accept(v)).status).toBe(200);
  expect((await accept(v)).status).toBe(409);
  expect((await call(live,"")).data.data).toMatchObject({slug:"same",title:"新标题",pinned:false,content:doc.content,category:doc.category,tags:["一","二"]});
  expect((await call("posts?search=sharedword","")).data.data).toHaveLength(1);
  expect((await call("admin/editor/history/1")).data.versions[0].title).toBe("old");
  expect((await call(path)).data.review).toBeNull();
  expect((await call("admin/editor/draft/1",editor)).data.draft.document.content).toBe("private");
});

test("return/resubmit use explicit versions and require authorization without exposing working text",async()=>{
  for(const who of ["",member,reader]) {
    expect([401,403]).toContain((await call(path,who)).status);
    expect([401,403]).toContain((await submit("",doc,who)).status);
  }
  const v=(await submit()).data.version;
  expect((await call(path+"/return",editor,"POST",{version:v,note:"test"})).status).toBe(403);
  expect((await call(path+"/return",admin,"POST",{version:v,note:"请补上背景"})).status).toBe(200);
  const row=(await call(path,editor)).data.review;
  expect(row).toMatchObject({state:"returned",note:"请补上背景"});
  expect((await submit(v)).status).toBe(409);
  expect((await accept(v)).status).toBe(409);
  expect((await accept(row.version)).status).toBe(409);
  const w=await submit(row.version,{...doc,title:"第三版"});
  expect(w.status).toBe(200);
  expect((await call(path+"?version="+v,editor,"DELETE")).status).toBe(409);
  expect((await call(path+"?version="+w.data.version,editor,"DELETE")).status).toBe(200);
  expect((await call(live,"")).data.data.title).toBe("old");
});

test("changed live content or replaced proposals cannot be silently overwritten",async()=>{
  const v=(await submit()).data.version;
  const before=await env.db.query.posts.findFirst();
  expect(await updateWithRevision(env.env.DB,env.db,before!,{content:"should not publish"},"invalidated")).toBeNull();
  expect((await call("admin/editor/history/1")).data.versions).toHaveLength(0);
  expect((await call(live,admin,"PUT",{title:"v3"})).status).toBe(200);
  expect((await call(path)).data.review.stale).toBe(true);
  expect((await accept(v)).status).toBe(409);
  expect((await submit(v)).status).toBe(409);
  expect((await call(live,"")).data.data.title).toBe("v3");
});

test("access is preserved on approval, member text changes require a separate confirmation",async()=>{
  await call(live,admin,"PUT",{permissionType:"points_required",requiredPoints:3,content:"公开\n::: login\n正文\n:::"});
  editToken=(await call(live)).data.data.editToken;
  const v=(await submit("",{...doc,requiredPoints:0,permissionType:"public",password:"123"})).data.version;
  expect((await accept(v)).data.code).toBe("PRIVACY_CHECK");
  expect((await accept(v,admin,true)).status).toBe(200);
  expect((await call(live,"")).data.data).toMatchObject({requiredPoints:3,permissionType:"points_required",content:null});
  expect((await call("posts?search=sharedword","")).data.data).toHaveLength(0);
  expect((await submit("",{...doc,content:""})).status).toBe(400);
  expect((await submit("",{...doc,content:"文".repeat(340000)})).status).toBe(413);
});

async function managerAccount(username:string) {
  const person=await env.createUser(username);
  await env.env.DB.prepare("UPDATE users SET role='admin',workspace_access='manage' WHERE id=?").bind(person.id).run();
  return person;
}
const deliveredDoc={...doc,image:expect.stringMatching(/^\/api\/blob\/review\.webp\?expires=\d+&signature=[a-f0-9]+$/)};
const savedDoc=async()=>JSON.parse((await env.env.DB.prepare("SELECT document FROM post_reviews WHERE post_id=1").first<string>("document"))!);
const offer=(reviewerId:unknown, version="", author=editor)=>
  call(path,author,"PUT",{version,document:doc,editToken,reviewerId});
const reassign=(version:string,reviewerId:unknown,who=editor)=>call(path+"/assign",who,"POST",{version,reviewerId});
const inbox=async(who:string)=>(await call("admin/stats?activity=1",who)).data.overview.inbox;
const marker=async(who:string)=>(await call("posts?view=metadata",who)).data.data[0];
function filtered(row:any,status:string) {
  return filterWriting([{...row,kind:"post"}],{status,search:"",category:"",tag:"",order:"",day:null});
}

test("directed review markers, details, inbox and decisions agree for each role",async()=>{
  const a=await managerAccount("chosen");
  const b=await managerAccount("outside");
  const v=(await offer(a.id)).data.version;
  expect(v).toBeTruthy();
  for(const who of [b.cookie,reader,member,""]) {
    expect([401,403]).toContain((await call(path,who)).status);
    expect((await marker(who)).reviewState).toBeUndefined();
    expect((await call(live,who)).data.data.reviewState).toBeUndefined();
  }
  for(const who of [admin,editor,a.cookie]) {
    const review=(await call(path,who)).data.review;
    expect(review).toMatchObject({reviewerId:a.id,canAssign:who!==a.cookie,canDecide:who===a.cookie,canReplace:who!==a.cookie});
    expect((await call(live+"?public=1",who)).data.data.reviewState).toBeUndefined();
    expect((await call("posts?view=metadata&public=1",who)).data.data[0].reviewTask).toBeUndefined();
  }
  expect((await call(path,b.cookie)).data.code).toBe("REVIEW_ASSIGNED");
  expect((await offer(b.id,v,a.cookie)).status).toBe(403);
  expect((await reassign(v,b.id,a.cookie)).status).toBe(403);
  expect((await reassign(v,null,b.cookie)).status).toBe(403);
  expect((await call(path+"?version="+v,a.cookie,"DELETE")).status).toBe(409);
  expect((await call(path+"/return",admin,"POST",{version:v,note:"blocked"})).status).toBe(403);
  expect((await accept(v)).status).toBe(403);
  expect((await accept(v,b.cookie)).status).toBe(403);
  const before=await env.db.query.posts.findFirst();
  expect(await updateWithRevision(env.env.DB,env.db,before!,{content:"must stay hidden"},v,b.id)).toBeNull();
  expect((await call("admin/editor/history/1")).data.versions).toHaveLength(0);
  expect((await call(live,"")).data.data.content).toBe("liveword");
  for(const who of [admin,editor,a.cookie,b.cookie,reader]) {
    expect(await inbox(who)).toMatchObject({assigned:who===a.cookie?1:0,returned:0});
    const row=await marker(who);
    expect(filtered(row,"assigned")).toHaveLength(who===a.cookie?1:0);
    expect(filtered(row,"submitted")).toHaveLength(who===editor?1:0);
    expect(filtered(row,"review")).toHaveLength([admin,editor,a.cookie].includes(who)?1:0);
    expect(JSON.stringify(row)).not.toMatch(/reviewerId|sharedword/);
  }
  expect((await call(path+"/return",a.cookie,"POST",{version:v,note:"补充来源"})).status).toBe(200);
  expect((await inbox(a.cookie)).assigned).toBe(0);
  expect((await inbox(editor)).returned).toBe(1);
  expect(filtered(await marker(editor),"returned")).toHaveLength(1);
  expect(filtered(await marker(a.cookie),"returned")).toHaveLength(0);
  const returned=(await call(path,editor)).data.review;
  const w=await reassign(returned.version,b.id,admin);
  expect(w.status).toBe(200);
  expect((await call(path,a.cookie)).status).toBe(403);
  expect((await call(path,b.cookie)).data.review).toMatchObject({state:"returned",reviewerId:b.id,note:"补充来源",document:deliveredDoc,author:returned.author});
  expect(await savedDoc()).toEqual(doc);
  expect((await inbox(editor)).returned).toBe(1);
  expect((await submit(returned.version)).status).toBe(409);
  const amended=await submit(w.data.version,{...doc,title:"修订 2"});
  expect(amended.status).toBe(200);
  expect((await call(path,editor)).data.review).toMatchObject({reviewerId:b.id,note:"",state:"pending"});
  expect((await inbox(editor)).returned).toBe(0);
  expect((await inbox(b.cookie)).assigned).toBe(1);
  expect((await accept(amended.data.version,b.cookie)).status).toBe(200);
  expect((await inbox(b.cookie)).assigned).toBe(0);
  expect((await call(live,"")).data.data.title).toBe("修订 2");
});

test("reassignment invalidates open tabs, preserves authorship and leaves no unassigned interval",async()=>{
  const a=await managerAccount("oldReviewer");
  const b=await managerAccount("newReviewer");
  const v=(await offer(a.id)).data.version;
  const t=await reassign(v,b.id);
  expect(t.status).toBe(200);
  expect((await reassign(v,null)).status).toBe(409);
  expect((await accept(v,a.cookie)).status).toBe(409);
  expect((await call(path+"/return",a.cookie,"POST",{version:v,note:"outdated"})).status).toBe(409);
  expect((await submit(v)).status).toBe(409);
  expect((await call(path,editor)).data.review).toMatchObject({mine:true,note:"",state:"pending",reviewerId:b.id});
  expect((await call(live,"")).data.data.content).toBe("liveword");
  const open=await reassign(t.data.version,null);
  expect(open.status).toBe(200);
  for(const who of [a.cookie,b.cookie,admin]) {
    expect((await inbox(who)).assigned).toBe(1);
    expect(filtered(await marker(who),"assigned")).toHaveLength(1);
  }
  expect((await accept(open.data.version)).status).toBe(200);
});

test("disabled, downgraded or removed reviewers never silently release a directed review",async()=>{
  const a=await managerAccount("reviewer");
  const b=await managerAccount("standby");
  const denied=env.d1.sqlite.query("SELECT id FROM users WHERE username IN ('reader','member','editor')").all() as {id:number}[];
  env.d1.sqlite.exec("UPDATE users SET nickname='contact@invalid.test' WHERE username IN ('editor','reviewer')");
  const roster=(await call(path,editor)).data.reviewers;
  expect(roster).toHaveLength(3);
  expect(roster.find((p:{id:number})=>p.id===a.id)).toEqual({id:a.id,name:"#"+a.id,owner:false});
  for(const value of [...denied.map(row=>row.id),-1,0,1.5,"1",{},[],999]) {
    expect((await offer(value)).data.code).toBe("REVIEWER_UNAVAILABLE");
  }
  const v=(await offer(a.id)).data.version;
  expect((await call(path,editor)).data.review.author).not.toContain("@");
  expect((await reassign(v,a.id)).status).toBe(400);
  env.d1.sqlite.exec("UPDATE users SET status='banned' WHERE username='reviewer'");
  expect((await reassign(v,a.id)).status).toBe(400);
  expect((await submit(v)).status).toBe(400);
  expect((await call(path,admin)).data.reviewers.some((p:{id:number})=>p.id===a.id)).toBe(false);
  expect((await call(path,b.cookie)).status).toBe(403);
  env.d1.sqlite.exec("UPDATE users SET status='active',workspace_access='edit' WHERE username='reviewer'");
  expect((await call(path,a.cookie)).status).toBe(403);
  expect((await accept(v,a.cookie)).status).toBe(403);
  expect((await marker(a.cookie)).reviewState).toBeUndefined();
  const before=await env.db.query.posts.findFirst();
  expect(await updateWithRevision(env.env.DB,env.db,before!,{content:"no"},v,a.id)).toBeNull();
  env.d1.sqlite.exec("DELETE FROM users WHERE username='reviewer'");
  expect((await call(path,editor)).data.review.reviewerId).toBe(a.id);
  expect((await call(path,b.cookie)).status).toBe(403);
  expect((await accept(v)).status).toBe(403);
  const transfer=await reassign(v,b.id);
  expect(transfer.status).toBe(200);
  expect((await accept(transfer.data.version,b.cookie)).status).toBe(200);
});

test("old reviews survive repeat schema upgrade and preserve open review behavior",async()=>{
  const v=(await submit()).data.version;
  env.d1.sqlite.exec("ALTER TABLE post_reviews DROP COLUMN reviewer_id");
  await ensureD1Schema(env.env.DB);
  await ensureD1Schema(env.env.DB);
  expect((await call(path,editor)).data.review).toMatchObject({reviewerId:null,version:v,mine:true,document:deliveredDoc});
  expect(await savedDoc()).toEqual(doc);
  expect((await inbox(admin)).assigned).toBe(1);
  expect((await accept(v)).status).toBe(200);
});
