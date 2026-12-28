import { afterEach, beforeEach, expect, test } from "bun:test";
import { TestEnvironment } from "../helpers/test-env";

let env: TestEnvironment, owner: Awaited<ReturnType<TestEnvironment["createSuperadmin"]>>;
beforeEach(async () => {
  env = new TestEnvironment();
  owner = await env.createSuperadmin();
});
afterEach(() => env.close());

type Account = Pick<typeof owner,"id"|"cookie">;
const read = (path: string, account: Account = owner, shown = account.id) =>
  env.requestJson("/api/admin/" + path, { headers: { Cookie: account.cookie, "X-Shirine-Reader": String(shown) } });
const change = (path: string, body: object, shown = owner.id, method = "PUT") =>
  env.requestJson("/api/" + path, {
    method, headers: { Cookie: owner.cookie, "X-Shirine-Reader": String(shown), "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

test("management lists, editor documents, label suggestions and writes follow the live workspace role", async () => {
  await env.createPost({ draft: 1, content: "a private draft" });
  env.d1.sqlite.exec("INSERT INTO moments(content, draft) VALUES('private note', 1)");
  const staff = await env.createUser();
  for (const path of ["writing/posts", "writing/moments", "editor/document/post/1", "editor/document/moment/1",
      "editor/labels/post", "editor/labels/moment"]) {
    expect((await env.requestJson("/api/admin/" + path)).status).toBe(401);
    expect((await read(path, staff)).status).toBe(403);
    const stale = await read(path, owner, staff.id);
    expect(stale.status).toBe(409);
    expect(stale.data.code).toBe("ACCESS_CHANGED");
    expect(stale.data.data).toBeUndefined();
  }
  env.d1.sqlite.query("UPDATE users SET role='admin',workspace_access='read' WHERE id=?").run(staff.id);
  for (const kind of ["post", "moment"]) {
    expect((await read("writing/"+kind+"s", staff)).status).toBe(200);
    expect((await read("editor/document/"+kind+"/1", staff)).status).toBe(403);
    expect((await read("editor/labels/"+kind, staff)).status).toBe(403);
  }
  env.d1.sqlite.query("UPDATE users SET workspace_access='edit' WHERE id=?").run(staff.id);
  for (const kind of ["post", "moment"]) {
    expect((await read("editor/document/"+kind+"/1", staff)).status).toBe(200);
    expect((await read("editor/labels/"+kind, staff)).status).toBe(200);
    expect((await change(kind+"s/1", { content: "updated" },staff.id)).status).toBe(409);
    expect((await change(kind+"s", { content: "created" },staff.id,"POST")).status).toBe(409);
    expect((await change(kind+"s/1", {},staff.id,"DELETE")).status).toBe(409);
  }
  expect((await change("admin/editor/draft/1", {document:{content:"different"},version:""},staff.id)).status).toBe(409);
  expect((await read("editor/draft/1",owner,staff.id)).status).toBe(409);
  expect((await read("editor/document/post/1")).data.data.content).toBe("a private draft");
  expect((await read("editor/document/moment/1")).data.data.content).toBe("private note");
});

test("editing a post reads a single private revision, omits saved passwords and rejects stale edits", async () => {
  const row = await env.createPost({ slug: "target", title: "小岛", content: "正文\n::: login\n成员段落\n:::",
    category: "随笔", tags: '["一","一","二"]', permissionType: "points_required", requiredPoints: 8,
    encrypted: 1, password: "stored-value", image: "/cover.webp" });
  await env.createPost({ slug: String(row.id), title: "Numeric alias", content: "different" });
  env.d1.sqlite.exec("UPDATE posts SET password_hint='hint', cover_focus='45% 10%', pinned=1 WHERE id=1");
  const opened = await read("editor/document/post/1");
  expect(opened.status).toBe(200);
  expect(opened.headers.get("Cache-Control")).toContain("no-store");
  const post = opened.data.data;
  expect(post).toMatchObject({
    id: 1, kind: "post", content: row.content, tags: ["一","二"], requiresPassword: true,
    pinned: true, passwordHint: "hint", coverFocus: "45% 10%", permissionType: "points_required", requiredPoints: 8,
  });
  expect(Object.keys(opened.data).sort()).toEqual(["data","success"]);
  expect(JSON.stringify(opened.data)).not.toContain("stored-value");
  for (const key of ["prev","next","author","userPoints","interaction","password","uid"])
    expect(post).not.toHaveProperty(key);
  expect(env.peakD1Queries).toBeLessThanOrEqual(4);
  const legacy = await env.requestJson("/api/posts/1?by=id", { headers: { Cookie: owner.cookie } });
  expect(post.editToken).toBe(legacy.data.data.editToken);
  const changeOne = () => change("posts/1?result=receipt", { content:"另一篇不同的正文", editToken: post.editToken });
  expect((await changeOne()).data).toEqual({ success:true, data:{ id:1,slug:row.slug } });
  expect((await changeOne()).status).toBe(409);
  expect((await read("editor/document/post/1")).data.data.editToken).not.toBe(post.editToken);
  expect(env.d1.sqlite.query("SELECT password,required_points FROM posts WHERE id=1").get())
    .toEqual({password:"stored-value",required_points:8});
});

test("editing one moment uses an exact id and preserves legacy pictures, videos, and hidden paragraphs", async () => {
  const content = "note\n::: login\nprivate\n:::";
  const db = env.d1.sqlite;
  const video = { url:"https://youtu.be/abcdefghijk", title:"沿岸", cover:"/still.webp" };
  db.query("INSERT INTO moments(content, images, video, draft) VALUES(?,?,?,1)").run(
    content, JSON.stringify(["/first.webp",{src:"/last.webp",alt:"end"}]), JSON.stringify(video));
  const open = () => read("editor/document/moment/1");
  const {data} = await open();
  expect(data.data).toMatchObject({ kind:"moment", id:1, draft:true, content,
    images:[{src:"/first.webp",alt:""},{src:"/last.webp",alt:"end"}],
    videos:[{title:"沿岸",cover:"/still.webp",after:0}] });
  expect(data.data).not.toHaveProperty("interaction");
  expect(data.data).not.toHaveProperty("publicSummary");
  expect(env.peakD1Queries).toBeLessThanOrEqual(3);
  const legacy = await env.requestJson("/api/moments", { headers: { Cookie: owner.cookie } });
  expect(data.data.editToken).toBe(legacy.data.data[0].editToken);
  expect((await env.requestJson("/api/moments/1", { headers: { Cookie: owner.cookie } })).status).toBe(404);
  const write = () => change("moments/1?result=receipt", { content:"edited", editToken:data.data.editToken });
  expect((await write()).data).toEqual({success:true,data:{id:1}});
  expect((await write()).status).toBe(409);
  expect((await open()).data.data.videos).toEqual(data.data.videos);
  expect((await change("moments?result=receipt", {content:"created"},owner.id,"POST")).data)
    .toEqual({success:true,data:{id:2}});
  expect((await change("posts?result=receipt", {slug:"added",title:"Added",content:"content"},owner.id,"POST")).data)
    .toEqual({success:true,data:{id:1,slug:"added"}});
});

test("editor suggestions include drafts, count repeated labels once per item and exclude trash and invalid arrays", async () => {
  const db=env.d1.sqlite;
  db.exec(`INSERT INTO posts(slug,title,category,content,tags,draft) VALUES
    ('x','X','A','secret one','["z","z","b"]',0),
    ('y','Y',' B ','secret two','["b"," a ",false,null]',1),
    ('z','Z','B','third','not JSON',0),
    ('w','W','trash','removed','["lost"]',1);
    INSERT INTO content_trash(kind,target_id,version) VALUES('post',4,'x');
    INSERT INTO moments(content,category,tags,draft) VALUES ('m','M','["T"]',1),('t','gone','["lost"]',1);
    INSERT INTO content_trash(kind,target_id,version) VALUES('moment',2,'y');`);
  expect((await read("editor/labels/post")).data.data).toEqual({categories:["B","A"],tags:["b","a","z"]});
  expect((await read("editor/labels/moment")).data.data).toEqual({categories:["M"],tags:["T"]});
  expect((await read("editor/document/post/4")).status).toBe(404);
  expect((await read("editor/document/moment/2")).status).toBe(404);
  for (const path of ["editor/document/post/0","editor/document/moment/2x","editor/document/page/1",
      "editor/labels/page","writing/albums","writing/posts?before=0","writing/moments?before=x"])
    expect([path,(await read(path)).status]).toEqual([path,400]);
  expect((await read("editor/document/post/404")).status).toBe(404);
});

test("management windows stay stable when earlier rows change or disappear, without loading reader-only data", async () => {
  const db=env.d1.sqlite;
  db.exec(`WITH RECURSIVE i(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM i WHERE n<503)
    INSERT INTO posts(slug,title,content,created_at) SELECT 'p'||n, 'Post '||n,'body'||n,1 FROM i;
    WITH RECURSIVE i(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM i WHERE n<103)
    INSERT INTO moments(content, created_at) SELECT 'moment '||n,1 FROM i;
    UPDATE posts SET password='private',image='/cover.webp',description='private-text' WHERE id=503;
    INSERT INTO discussion_threads(key,moment_id,policy) VALUES('moment:103',103,'off');
    INSERT INTO discussion_comments(thread_key,guest_name,content) VALUES('moment:103','Reader','query');
    INSERT INTO discussion_threads(key,post_id) VALUES('post:503',503);
    INSERT INTO discussion_comments(thread_key,guest_name,content) VALUES('post:503','Reader','hello');`);
  db.query("INSERT INTO editor_drafts(user_id,slot,post_id,version,document) VALUES(?, '503',503,'v',?)")
    .run(owner.id,JSON.stringify({content:"personal"}));
  for (const tab of ["posts","moments"]) {
    const { data:chunk, status } = await read("writing/"+tab);
    expect(status).toBe(200);
    expect(chunk.data).toHaveLength(tab==="posts"?500:100);
    expect(chunk.before).toBe(4);
    const [item] = chunk.data;
    const refreshed = await read("writing/"+tab+"?item=" + item.id);
    expect(refreshed.data).toEqual({ success:true, item:item.id, data:[item], before:null });
    expect(item.commentCount).toBe(1);
    for (const key of ["editToken","password","image","interaction","description","uid","author","words"])
      expect(item).not.toHaveProperty(key);
    if (tab==="posts") {
      expect(item).not.toHaveProperty("content");
      expect(item).toMatchObject({hasCover:true,requiresPassword:true,unpublishedChanges:true});
    }
    const kind=tab==="posts"?"post":"moment";
    db.exec(`UPDATE ${tab} SET draft=1 WHERE id=4;
      INSERT INTO content_trash(kind,target_id,version) VALUES('${kind}',4,'gone');
      UPDATE ${tab} SET pinned=1 WHERE id=2;`);
    expect((await read("writing/"+tab+"?item=4")).data).toEqual({ success:true, data:[], before:null, item:4 });
    expect((await read("writing/"+tab+"?item=2")).data.data[0].pinned).toBe(true);
    for (const query of ["item=0", "item=1&before=2", "item=x", "item=1.5"])
      expect((await read("writing/"+tab+"?"+query)).status).toBe(400);
    const next = await read("writing/"+tab+"?before="+chunk.before);
    expect(next.data.before).toBeNull();
    expect(next.data.data.map((r: {id:number})=>r.id)).toEqual([3,2,1]);
    expect((await read("writing/"+tab)).data.data.some((r:{id:number})=>r.id===4)).toBe(false);
  }
  expect(env.peakD1Queries).toBeLessThanOrEqual(6);
});

test("large UTF-8 entries keep separate windows, and post body size has no effect on the management list",async()=>{
  const large="花".repeat(450000);
  for (const n of [1,2]) {
    await env.createPost({content:large+n});
    env.d1.sqlite.query("INSERT INTO moments(content) VALUES (?)").run(large+n);
  }
  const posts=await read("writing/posts");
  expect(posts.data.data).toHaveLength(2);
  expect(JSON.stringify(posts.data).length).toBeLessThan(1400);
  const first=await read("writing/moments");
  expect(first.data.data).toHaveLength(1);
  expect(first.data.before).toBe(2);
  expect((await read("writing/moments?before=2")).data.data[0].id).toBe(1);
});

test("an ordinary edit preserves imported paths and taxonomy receipts acknowledge the intended row", async () => {
  env.d1.sqlite.exec("INSERT INTO posts(slug,title,content,category) VALUES('travel/part-1','Journey','Opening','')");
  env.d1.sqlite.exec("INSERT INTO moments(content) VALUES('Trip')");
  const original = (await read("editor/document/post/1")).data.data;
  const saved = await change("posts/1?result=receipt", {
    title:"Morning", content:"Amended", slug:original.slug, editToken:original.editToken,
  });
  expect(saved.data).toEqual({ success:true, data:{ id:1, slug:"travel/part-1" } });
  for (const tab of ["posts", "moments"]) {
    const update = { taxonomyOnly:true, previousTags:[], tags:["First"], previousDraft:false };
    const renamed = await change(tab+"/1?result=receipt", update);
    expect(renamed.data).toMatchObject({ success:true, data:{ id:1 } });
    expect((await change(tab+"/1?result=receipt", update)).status).toBe(409);
    const row = (await read("writing/"+tab+"?item=1")).data.data[0];
    expect(row.tags).toEqual(["First"]);
    const legacy = await change(tab+"/1",{ ...update, previousTags:row.tags, tags:["Second"] });
    expect(legacy.data).toEqual({ success:true });
  }
  const next = (await read("editor/document/post/1")).data.data;
  expect(next.slug).toBe(original.slug);
  expect(next.category).toBe("");
  expect((await change("posts/1?result=receipt", { editToken:next.editToken, slug:"another path" })).data.data.slug)
    .toBe("another-path");
});

test("a stale dashboard cannot change discussion policy under the next account", async () => {
  await env.createPost();
  const key = "discussions/post%3A1/policy";
  const shown = owner.id + 1;
  const response = await env.requestJson("/api/"+key, { headers: { Cookie:owner.cookie, "X-Shirine-Reader":String(shown) } });
  expect(response.status).toBe(409);
  expect((await change(key, { policy:"off" }, shown)).status).toBe(409);
  expect((await change(key, { policy:"login_required" })).status).toBe(200);
  expect((await env.requestJson("/api/"+key, { headers: { Cookie:owner.cookie } })).data.policy).toBe("login_required");
});

test("legacy image addresses survive a round trip and invalid attachments never become empty edits", async () => {
  const photos = ["/first.webp", { url:"/second.webp", alt:"港口" }, { src:"/last.webp", alt:"晚霞" }];
  const video = { url:"https://youtu.be/abcdefghijk", title:"帆船", cover:"", after:2 };
  const db = env.d1.sqlite;
  db.query("INSERT INTO moments(content,images,video) VALUES (?,?,?)")
    .run("At sea", JSON.stringify(photos), JSON.stringify([video]));
  const page = "editor/document/moment/1";
  const original = (await read(page)).data.data;
  expect(original.images).toEqual([{src:"/first.webp",alt:""},{src:"/second.webp",alt:"港口"},{src:"/last.webp",alt:"晚霞"}]);
  expect(original.videos[0].after).toBe(2);
  expect((await change("moments/1?result=receipt", {
    editToken: original.editToken, images: original.images, videos: original.videos, content:"At sea again",
  })).status).toBe(200);
  const saved = (await read(page)).data.data;
  expect(saved.images).toEqual(original.images);
  expect(saved.videos).toEqual(original.videos);
  for (const [images, clip] of [
    ["[",""], [JSON.stringify([...photos,{}]),""], [JSON.stringify([{src:"/photo.webp",alt:[]}]),""],
    ["[]",JSON.stringify([video])], ["[]","broken"], ["[]",JSON.stringify([{url:"invalid",after:0}])],
  ]) {
    db.query("UPDATE moments SET images=?,video=? WHERE id=1").run(images,clip);
    const rejected = await read(page);
    expect(rejected.status).toBe(422);
    expect(rejected.data.code).toBe("INVALID_ATTACHMENTS");
    expect(rejected.data.data).toBeUndefined();
    expect((await read("writing/moments")).data.data[0].id).toBe(1);
    expect(db.query("SELECT images,video FROM moments WHERE id=1").get()).toEqual({images,video:clip});
  }
});
