import {afterEach,beforeEach,expect,test} from "bun:test";
import {TestEnvironment} from "../helpers/test-env";
let env:TestEnvironment;
beforeEach(()=>{env=new TestEnvironment()});afterEach(()=>env.close());
const write=(body:any,cookie="",method="POST"):RequestInit=>({method,headers:{"Content-Type":"application/json",Cookie:cookie},body:JSON.stringify(body)});
const message={name:"访客",content:"你好 😊",images:[]};
test("native comments support replies, pinned order, idempotent likes and safe removal",async()=>{
 const post=await env.createPost(),admin=await env.createSuperadmin();const path=`/api/discussions/post:${post.id}`;
 const first=await env.requestJson(path,write(message));expect(first.status).toBe(201);
 const second=await env.requestJson(path,write({...message,content:"回复",parentId:first.data.id}));expect(second.status).toBe(201);
 for(let i=0;i<2;i++)expect((await env.requestJson(`${path}/likes/${first.data.id}`,write({liked:true},"","PUT"))).data.success).toBe(true);
 expect((await env.requestJson(`${path}/likes/${first.data.id}`,write({liked:"true"},"","PUT"))).status).toBe(400);
 expect((await env.requestJson(`/api/discussions/moderation/${first.data.id}`,write({pinned:true},"","PUT"))).status).toBe(401);
 expect((await env.requestJson(`/api/discussions/moderation/${first.data.id}`,write({pinned:true},admin.cookie,"PUT"))).data.success).toBe(true);
 const list=(await env.requestJson(path)).data.data;expect(list[0].id).toBe(first.data.id);expect(list[0].likes).toBe(1);expect(list[1]).toMatchObject({ role: "guest", replyTo: "", parentId: first.data.id, parentDeleted: false });
 await env.requestJson(`/api/discussions/moderation/${first.data.id}`,{method:"DELETE",headers:{Cookie:admin.cookie}});
 const deleted=(await env.requestJson(path)).data.data.find((x:any)=>x.id===first.data.id);expect(deleted.content).toBe("");expect(deleted.deleted).toBe(true);expect(deleted.likes).toBe(0);
 const reply=(await env.requestJson(path)).data.data.find((x:any)=>x.id===second.data.id);
 expect(reply.parentDeleted).toBe(true);
 expect(reply.replyTo).not.toBe(message.name);
 expect((await env.requestJson(path,write({...message,parentId:first.data.id}))).data.code).toBe("DISCUSSION_CHANGED");
});
test("policy and parent-content permissions apply to reads, comments, replies and likes",async()=>{
 const admin=await env.createSuperadmin(),user=await env.createUser();const p=await env.createPost();const path=`/api/discussions/post:${p.id}`;
 expect((await env.requestJson(path+"/policy",write({policy:"login_required"},admin.cookie,"PUT"))).data.success).toBe(true);
 expect((await env.requestJson(path,write(message))).status).toBe(401);
 const own=await env.requestJson(path,write({...message,name:"冒充站长",userId:admin.id},user.cookie));expect(own.status).toBe(201);
 expect((await env.requestJson(path)).data.data[0].name).not.toBe("冒充站长");
 const other=await env.createPost({slug:"another",title:"another"});expect((await env.requestJson(`/api/discussions/post:${other.id}`,write({...message,parentId:own.data.id},user.cookie))).status).toBe(400);
 await env.requestJson(path+"/policy",write({policy:"off"},admin.cookie,"PUT"));expect((await env.requestJson(path)).data.data).toHaveLength(0);expect((await env.requestJson(path,write(message,user.cookie))).status).toBe(403);
 const secret=await env.createPost({slug:"secret",permissionType:"login_required"});expect((await env.requestJson(`/api/discussions/post:${secret.id}`)).status).toBe(403);
 const draft=await env.createPost({slug:"draft",draft:1});expect((await env.requestJson(`/api/discussions/post:${draft.id}`,{headers:{Cookie:user.cookie}})).status).toBe(403);
 const a=await env.createAlbum({permissionType:"points_required",requiredPoints:10});expect((await env.requestJson(`/api/discussions/album:${a.id}`,{headers:{Cookie:user.cookie}})).status).toBe(403);
});
test("protected post and album threads require both the password grant and a single points purchase", async () => {
  const viewer = await env.createUser("reader", undefined, 40);
  const combo = { permissionType: "points_required", requiredPoints: 10, password: "only", encrypted: 1 } as const;
  const post = await env.createPost(combo);
  const album = await env.createAlbum({ ...combo, photos: [{ url: "/images/test.webp" }] });
  let balance = 40;
  for (const [kind, id] of [["post", post.id], ["album", album.id]] as const) {
    const base = `/api/${kind}s/${id}`;
    const thread = `/api/discussions/${kind}:${id}`;
    const read = (cookie: string) => env.requestJson(thread, { headers: { Cookie: cookie } });
    const verified = await env.requestJson(base + "/password/verify", write({ password: "only" }, viewer.cookie));
    expect(verified.data.isUnlocked).toBe(false);
    const approved = viewer.cookie + "; " + verified.headers.get("set-cookie")!.split(";")[0];
    expect((await read(approved)).status).toBe(403);
    expect((await env.requestJson(thread, write(message, approved))).status).toBe(403);
    balance -= combo.requiredPoints;
    for (let i = 0; i < 2; i++) {
      expect((await env.requestJson(base + "/unlock", write({}, approved))).status).toBe(200);
      const row = await env.d1.prepare("SELECT points FROM users WHERE id=?").bind(viewer.id).first();
      expect(row?.points).toBe(balance);
    }
    expect((await read(approved)).status).toBe(200);
    expect((await env.requestJson(thread, write(message, approved))).status).toBe(201);
    expect((await read(viewer.cookie)).status).toBe(403);
    expect((await env.requestJson(thread, write(message, viewer.cookie))).status).toBe(403);
  }
});

test("comment input is bounded, image URLs safe and Turnstile is enforced",async()=>{
 const p=await env.createPost();const path=`/api/discussions/post:${p.id}`;
 for(const images of [["javascript:alert(1)"],["data:image/svg+xml,x"],["http://example.com/a.png"],["https://user:pass@example.com/a.png"]])expect((await env.requestJson(path,write({...message,images}))).status).toBe(400);
 expect((await env.requestJson(path,write({...message,content:"a".repeat(2001)}))).status).toBe(400);
 await env.d1.prepare("INSERT INTO system_configs(key,value) VALUES('turnstile',?)").bind(JSON.stringify({enabled:true})).run();
 expect((await env.requestJson(path,write(message))).status).toBe(403);
});

test("comment focus finds the page after pinning, even with equal timestamps, and stays within its thread", async () => {
  const admin = await env.createSuperadmin();
  const first = await env.createPost();
  const other = await env.createPost();
  const key = "post:" + first.id;
  const path = "/api/discussions/" + key;
  const foreign = await env.requestJson("/api/discussions/post:" + other.id, write(message));
  const early = await env.requestJson(path, write(message));
  await env.d1.prepare(`WITH RECURSIVE rows(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM rows WHERE n<20)
    INSERT INTO discussion_comments(thread_key,guest_name,content,pinned,created_at)
    SELECT ?, 'Reader', CAST(n AS TEXT), 1, 100 FROM rows`).bind(key).run();
  const newest = await env.requestJson(path, write({ ...message, parentId: early.data.id }));
  expect(newest.status).toBe(201);
  const locate = async (id: number | string, fallback = 1) =>
    (await env.requestJson(`${path}?page=${fallback}&focus=${id}`)).data;
  const front = (await env.requestJson(path)).data;
  expect(front.data).toHaveLength(20);
  expect(front.data.every((c: any) => c.pinned)).toBe(true);
  const page = await locate(newest.data.id);
  expect(page.page).toBe(2);
  expect(page.total).toBe(22);
  expect(page.data.map((c: any) => c.id)).toEqual([newest.data.id, early.data.id]);
  expect((await locate(front.data[19].id, 2)).page).toBe(1);
  for (const id of [foreign.data.id, "0", "123-other", 9999]) {
    expect((await locate(id, 2)).page).toBe(2);
  }
  const pin = "/api/discussions/moderation/" + newest.data.id;
  expect((await env.requestJson(pin, write({ pinned: true }, admin.cookie, "PUT"))).status).toBe(200);
  const moved = await locate(newest.data.id, 2);
  expect(moved.page).toBe(1);
  expect(moved.data[0].id).toBe(newest.data.id);
  expect((await locate(front.data[19].id)).page).toBe(2);
  await env.requestJson(path + "/policy", write({ policy: "off" }, admin.cookie, "PUT"));
  expect(await locate(newest.data.id)).toMatchObject({ policy: "off", total: 0, data: [] });
});

test("moderation returns titles, policies and accurate last-page state without disclosing data to readers", async () => {
  const admin = await env.createSuperadmin();
  const reader = await env.createUser();
  const album = await env.createAlbum({ title: "星空相册" });
  const key = `album:${album.id}`;
  const path = `/api/discussions/${key}`;
  const moderation = "/api/discussions/moderation";
  const staff = { headers: { Cookie: admin.cookie } };
  expect((await env.requestJson(moderation)).status).toBe(401);
  expect((await env.requestJson(path + "/policy", { headers: { Cookie: reader.cookie } })).status).toBe(403);
  expect((await env.requestJson(path + "/policy", staff)).data.policy).toBe("public");
  expect((await env.requestJson(path + "/policy", write({ policy: "login_required" }, admin.cookie, "PUT"))).status).toBe(200);

  await env.d1.prepare(`WITH RECURSIVE numbers(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM numbers WHERE n<30)
    INSERT INTO discussion_comments(thread_key,user_id,content) SELECT ?,?,CAST(n AS TEXT) FROM numbers`)
    .bind(key, reader.id).run();
  const page = await env.requestJson(moderation, staff);
  expect(page.data.data).toHaveLength(30);
  expect(page.data.hasMore).toBe(false);
  expect(page.data.data[0]).toMatchObject({ title: album.title, policy: "login_required", target: key });
  expect((await env.requestJson(path + "/policy", staff)).data).toEqual({ success: true, policy: "login_required" });
  expect((await env.requestJson(path, write(message, reader.cookie))).status).toBe(201);
  expect((await env.requestJson(moderation, staff)).data.hasMore).toBe(true);
  const last = await env.requestJson(moderation + "?page=2", staff);
  expect(last.data.data).toHaveLength(1);
  expect(last.data.hasMore).toBe(false);
  const publicPage = await env.requestJson(path);
  expect(publicPage.data.data).toHaveLength(20);
  expect(publicPage.data.data[0].title).toBeUndefined();
});

test("moment likes return current counts, reject misplaced and deleted targets and respect login policy", async () => {
  const admin = await env.createSuperadmin();
  const reader = await env.createUser();
  const insert = await env.d1.prepare("INSERT INTO moments(content) VALUES(?)").bind("今日心情").run();
  const path = `/api/discussions/moment:${insert.meta.last_row_id}`;
  const comment = await env.requestJson(path, write(message));
  expect(comment.status).toBe(201);
  const id = comment.data.id;
  const like = (liked: boolean, cookie = "") => env.requestJson(path + "/likes/" + id, write({ liked }, cookie, "PUT"));
  expect((await like(true)).data).toMatchObject({ liked: true, likes: 1 });
  expect((await like(true)).data).toMatchObject({ liked: true, likes: 1 });
  expect((await like(true, reader.cookie)).data).toMatchObject({ liked: true, likes: 2 });
  const post = await env.createPost();
  expect((await env.requestJson(`/api/discussions/post:${post.id}/likes/${id}`, write({ liked: false }, "", "PUT"))).status).toBe(404);
  await env.requestJson(path + "/policy", write({ policy: "login_required" }, admin.cookie, "PUT"));
  expect((await like(false)).status).toBe(401);
  expect((await like(false, reader.cookie)).data).toMatchObject({ liked: false, likes: 1 });
  const remove = { method: "DELETE", headers: { Cookie: admin.cookie } };
  expect((await env.requestJson("/api/discussions/moderation/" + id, remove)).status).toBe(200);
  expect((await like(true, reader.cookie)).status).toBe(404);
  expect((await env.requestJson("/api/discussions/moderation/999", remove)).status).toBe(404);
  await env.d1.prepare("UPDATE moments SET draft=1").run();
  expect((await env.requestJson(path)).status).toBe(403);
});

test("invalid JSON, non-numeric parents, cross-site writes and unsafe media paths are rejected", async () => {
  const post = await env.createPost();
  const path = `/api/discussions/post:${post.id}`;
  const crossSite = { ...write(message), headers: { "Sec-Fetch-Site": "cross-site", "Content-Type": "application/json" } };
  expect((await env.requestJson(path, crossSite)).status).toBe(403);
  expect((await env.requestJson(path, { ...write(message), body: "{" })).status).toBe(400);
  expect((await env.requestJson(path, write(null))).status).toBe(400);
  expect((await env.requestJson(path, write({ ...message, parentId: true }))).status).toBe(400);
  for (const src of ["/api/blob/../users", "/api/blob/uploads/%2e%2e%2f%2e%2e%2fsettings", "https://127.0.0.1/a"]) {
    expect((await env.requestJson(path, write({ ...message, images: [src] }))).status).toBe(400);
  }
  expect((await env.requestJson(path)).data.total).toBe(0);
});

test("inline moderation details stay private and inbox location respects the exact source",async()=>{
  const owner=await env.createSuperadmin(),member=await env.createUser();
  const post=await env.createPost();
  const key="post:"+post.id;
  const path="/api/discussions/"+key;
  const id=(await env.requestJson(path,write(message,member.cookie))).data.id;
  expect(id).toBeGreaterThan(0);
  for(let i=0;i<35;i++) env.d1.sqlite.query("INSERT INTO discussion_comments(thread_key,parent_id,content,images) VALUES(?,?,?,'[]')")
    .run(key,id,"followup "+i);
  for(const cookie of ["",member.cookie,owner.cookie]){
    const row=(await env.requestJson(path+"?focus="+id,{headers:{Cookie:cookie}})).data.data.find((r:any)=>r.id===id);
    if(cookie===owner.cookie) expect(row).toMatchObject({replyCount:35,memberId:member.id,handled:0,answered:0});
    else for(const k of ["replyCount","memberId","handled","mutedUntil","answered"]) expect(row).not.toHaveProperty(k);
  }
  const locate=(target:string,cookie:string)=>env.requestJson("/api/discussions/moderation?view=published&target="+target+"&locate="+id,{headers:{Cookie:cookie}});
  expect((await locate(key,member.cookie)).status).toBe(403);
  expect((await locate("moment:"+post.id,owner.cookie)).status).toBe(404);
  const page=await locate(key,owner.cookie);
  expect(page.data.page).toBe(2);
  expect(page.data.data.at(-1).id).toBe(id);
});
