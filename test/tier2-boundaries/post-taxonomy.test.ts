import { afterEach, beforeEach, expect, test } from "bun:test";
import { TestEnvironment } from "../helpers/test-env";
import { retryTaxonomy, runTaxonomy, taxonomyPreview } from "../../client/src/utils/post-taxonomy";
let env: TestEnvironment, cookie: string;
beforeEach(async () => {
  env = new TestEnvironment();
  cookie = (await env.createSuperadmin()).cookie;
});
afterEach(() => env.close());
const posts = async () => (await env.requestJson("/api/posts?view=metadata",{headers:{ Cookie: cookie }})).data.data;
const put = (id: number, data: object, account=cookie) => env.requestJson("/api/posts/"+id, {
  method:"PUT", headers: { Cookie: account, "Content-Type": "application/json" }, body:JSON.stringify(data),
});
const save = async (id: number, body: object) => (await put(id,body)).data;
const row = (id: number) => env.d1.sqlite.query("SELECT category,tags,content FROM posts WHERE id=?").get(id) as any;
const versions = (id: number) => env.d1.sqlite.query("SELECT category,tags FROM post_revisions WHERE post_id=? ORDER BY id").all(id);

test("fills only missing categories and tags, retaining newer assignments in a separate tab",async()=>{
  const first=await env.createPost({category:"",tags:"[]"});
  const second=await env.createPost({category:"",tags:"[]",draft:1});
  await put(first.id,{category:""});
  await put(second.id,{category:""});
  const labeled=await env.createPost({category:"Other",tags:'["fixed"]'});
  for(const kind of ["category","tag"] as const) {
    const plan=taxonomyPreview(await posts(),kind,"","New");
    expect(plan.rows).toHaveLength(2);
    expect(plan.rows.map(row=>row.id)).not.toContain(labeled.id);
    await put(second.id,kind==="tag"?{tags:["Existing"]}:{category:"Existing"});
    await runTaxonomy(plan,save,()=>false);
    expect(plan.rows.find(r=>r.id===first.id)?.status).toBe("saved");
    expect(plan.rows.find(r=>r.id===second.id)?.status).toBe("conflict");
    const recheck=retryTaxonomy(plan,await posts());
    expect(recheck.rows.find(r=>r.id===second.id)?.status).toBe("skipped");
  }
  expect(row(first.id)).toMatchObject({category:"New",tags:'["New"]'});
  expect(row(second.id)).toMatchObject({category:"Existing",tags:'["Existing"]'});
});

test("moment classification protects concurrent edits, leaves drafts and uses a separate scope from posts",async()=>{
  const post=await env.createPost({tags:'["rain"]',category:"daily"});
  env.d1.sqlite.exec(`INSERT INTO moments(content,category,tags,draft) VALUES
    ('one','daily','["rain","cloud"]',0),('two','daily','["rain"]',1);`);
  const list=async()=>(await env.requestJson("/api/moments",{headers:{Cookie:cookie}})).data.data;
  const update=async(id:number,body:object)=>(await env.requestJson("/api/moments/"+id,{
    method:"PUT",headers:{Cookie:cookie,"Content-Type":"application/json"},body:JSON.stringify(body),
  })).data;
  const original=await list();
  const plan=taxonomyPreview(original,"tag","rain","cloud");
  expect(plan.rows).toHaveLength(2);
  await update(2,{tags:["rain","night"]});
  await runTaxonomy(plan,update,()=>false);
  expect(plan.rows.find(r=>r.id===2)?.status).toBe("conflict");
  await runTaxonomy(retryTaxonomy(plan,await list()),update,()=>false);
  await runTaxonomy(taxonomyPreview(await list(),"category","daily","photo"),update,()=>false);
  const result=await list();
  expect(result.find((r:any)=>r.id===2)).toMatchObject({content:"two",draft:true,tags:["cloud","night"],category:"photo"});
  expect(result.find((r:any)=>r.id===1)).toMatchObject({content:"one",draft:false,tags:["cloud"],category:"photo"});
  expect(row(post.id)).toMatchObject({category:"daily",tags:'["rain"]'});
  const publicItems=(await env.requestJson("/api/moments")).data.data;
  expect(publicItems).toHaveLength(1);
  expect(publicItems[0].category).toBe("photo");
  const bad=await update(1,{taxonomyOnly:true,previousDraft:false,previousTags:["cloud"],tags:[],content:"overwritten"});
  expect(bad.success).toBe(false);
  expect((await update(1,{content:"old",editToken:original.find((r:any)=>r.id===1).editToken})).code).toBe("MOMENT_CONFLICT");
});

test("merge and retry account for concurrent tag edits and draft publication without touching unrelated posts", async () => {
  const attrs = {tags:'["rain","notes"]', category:"天气"};
  const one = await env.createPost(attrs), two = await env.createPost(attrs), three = await env.createPost({...attrs,draft:1});
  const plan = taxonomyPreview(await posts(),"tag","rain","notes");
  expect(plan.rows.filter(p => p.draft)).toHaveLength(1);
  expect(plan.rows).toHaveLength(3);
  await put(two.id,{tags:["rain","photos"]});
  await put(three.id,{draft:false});
  await runTaxonomy(plan,save,()=>false);
  expect(plan.rows.filter(p=>p.status==="conflict")).toHaveLength(2);
  expect(row(one.id).tags).toBe('["notes"]');
  expect(row(two.id).tags).toBe('["rain","photos"]');
  const late = await env.createPost(attrs);
  const retry = retryTaxonomy(plan,await posts());
  expect(retry.rows.filter(p=>p.status==="ready")).toHaveLength(2);
  await runTaxonomy(retry,save,()=>false);
  expect(versions(one.id)).toHaveLength(1);
  expect(versions(two.id)).toHaveLength(2);
  expect(row(two.id).tags).toBe('["notes","photos"]');
  expect(row(late.id).tags).toBe(attrs.tags);
});

test("pausing and resuming a category migration keeps original revisions and skips changes already made elsewhere", async () => {
  for (let i=0;i<4;i++) await env.createPost({category:"旧分类"});
  const plan = taxonomyPreview(await posts(),"category","旧分类","新分类");
  const [one,two,three,four] = plan.rows;
  let count = 0;
  await runTaxonomy(plan,async (id,body) => { count++; return save(id,body); },()=>count===1);
  expect(count).toBe(1);
  await put(two.id,{category:"已调整"});
  await put(three.id,{content:"新正文"});
  const next = retryTaxonomy(plan,await posts());
  expect(next.rows.map(r=>r.status)).toEqual(["saved","skipped","ready","ready"]);
  await put(four.id,{category:"不同窗口"});
  await runTaxonomy(next,save,()=>false);
  expect(next.rows.at(-1)?.status).toBe("conflict");
  expect(versions(one.id)).toEqual([{category:"旧分类",tags:"[]"}]);
  expect(row(two.id).category).toBe("已调整");
  expect(row(three.id)).toMatchObject({category:"新分类",content:"新正文"});
  expect(row(four.id).category).toBe("不同窗口");
});

test("metadata-only requests scope modifications, enforce staff access and do not return bodies", async () => {
  const post = await env.createPost();
  const data = {taxonomyOnly:true, previousDraft:false,previousCategory:"test",category:""};
  const viewer = await env.createUser();
  env.d1.sqlite.query("UPDATE users SET role='admin',workspace_access='read' WHERE id=?").run(viewer.id);
  expect((await put(post.id,data,viewer.cookie)).status).toBe(403);
  expect((await put(post.id,{...data,content:"wrong"})).status).toBe(400);
  expect((await put(post.id,{...data,previousCategory:[] })).status).toBe(400);
  expect((await put(post.id,data)).data).toEqual({success:true});
  expect(row(post.id).category).toBe("");
  expect((await put(post.id,data)).status).toBe(409);
});
