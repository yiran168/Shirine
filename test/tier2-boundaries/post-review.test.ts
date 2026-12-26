import { beforeEach, afterEach, test, expect } from "bun:test";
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
