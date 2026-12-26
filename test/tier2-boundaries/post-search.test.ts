import { afterEach, beforeEach, expect, test } from "bun:test";
import { TestEnvironment } from "../helpers/test-env";

let env: TestEnvironment;
let headers: Record<string, string>;
beforeEach(async () => {
  env = new TestEnvironment();
  env.d1.sqlite.exec("PRAGMA foreign_keys=ON");
  headers = { Cookie: (await env.createSuperadmin()).cookie, "Content-Type": "application/json" };
});
afterEach(() => env.close());

const create = (slug: string, fields: Record<string, unknown>) => env.requestJson("/api/posts", {
  method: "POST", headers, body: JSON.stringify({ slug, title: slug, content: "Hello", ...fields }),
});
const edit = (id: number, fields: Record<string, unknown>) => env.requestJson("/api/posts/" + id, {
  method: "PUT", headers, body: JSON.stringify(fields),
});
async function search(term: string, cookie?: string) {
  const response = await env.requestJson("/api/posts?view=metadata&search=" + encodeURIComponent(term),
    cookie ? { headers: { Cookie: cookie } } : {});
  expect(response.status).toBe(200);
  expect(response.data.data.length).toBe(response.data.pagination.total);
  expect(JSON.stringify(response.data)).not.toContain("秘密片段");
  return response.data.data.map((p: { slug: string }) => p.slug);
}

test("public search includes categories, tags, Chinese and code examples without indexing hidden text or media URLs", async () => {
  const { status, data } = await create("visible", {
    content: "春日散步\n::: login\n秘密片段\n:::\n![湖面](/api/blob/HIDDEN_BLOB_NAME.webp)\n" +
      "```md\n::: login\nVISIBLEEXAMPLE\n:::\n```\n[链接](https://demo.example/opaque_url)",
    tags: ["绣球花", "TestTag"], category: "游记", commentPolicy: "login_required",
  });
  expect(status).toBe(201);
  expect(data.data.password).toBeUndefined();
  const cookie = (await env.createUser()).cookie;
  for (const word of ["春日", "湖面", "visibleexample", "testtag", "游记", "绣球花"]) {
    expect(await search(word)).toEqual(["visible"]);
  }
  for (const word of ["秘密片段", "hidden_blob_name", "opaque_url", "%%", "_%", "unused"]) {
    expect(await search(word)).toEqual([]);
    expect(await search(word, cookie)).toEqual([]);
  }
  const row = await env.d1.prepare("SELECT body FROM post_public_text WHERE post_id=?").bind(data.data.id).first();
  expect(JSON.stringify(row)).not.toMatch(/秘密片段|opaque_url|hidden_blob_name/i);
  expect((await env.requestJson("/api/posts?search=" + "x".repeat(121))).status).toBe(400);
});

test("index and public totals follow edits, visibility changes, deletion and conflict rollbacks", async () => {
  const made = await create("article", { content: "beforeword" });
  const id = made.data.data.id;
  expect(await search("beforeword")).toEqual(["article"]);
  const version = (await env.requestJson("/api/posts/" + id, { headers })).data.data.editToken;
  expect((await edit(id, { content: "afterword", editToken: version })).status).toBe(200);
  expect((await edit(id, { content: "staleversion", editToken: version })).status).toBe(409);
  expect(await search("beforeword")).toEqual([]);
  expect(await search("staleversion")).toEqual([]);
  expect(await search("afterword")).toEqual(["article"]);
  for (const fields of [{ permissionType: "points_required", requiredPoints: 5 }, { draft: true },
    { permissionType: "login_required" }, { permissionType: "password", password: "locked" }]) {
    const locked = await edit(id, fields);
    expect(locked.status).toBe(200);
    expect(locked.data.post).not.toHaveProperty("password");
    expect(await search("afterword")).toEqual([]);
    expect(await env.d1.prepare("SELECT body FROM post_public_text WHERE post_id=?").bind(id).first()).toBeNull();
    expect((await edit(id, { permissionType: "public", draft: false, password: "", encrypted: false })).status).toBe(200);
    expect(await search("afterword")).toEqual(["article"]);
  }
  expect((await env.requestJson("/api/posts/" + id, { method: "DELETE", headers })).status).toBe(200);
  expect(await search("afterword")).toEqual([]);
  expect(await env.d1.prepare("SELECT body FROM post_public_text WHERE post_id=?").bind(id).first()).toBeNull();
});

test("legacy articles work before re-saving and direct imports invalidate derived text", async () => {
  await env.createPost({ slug: "old-plain", content: "老文章测试" });
  await env.createPost({ slug: "old-mixed", content: "老文章测试\n::: login\n秘密片段" });
  expect((await search("老文章测试")).sort()).toEqual(["old-mixed", "old-plain"]);
  expect(await search("秘密片段")).toEqual([]);
  await env.d1.prepare("UPDATE posts SET content=? WHERE slug=?").bind("替换文章\n::: login\n老文章测试", "old-mixed").run();
  expect(await search("老文章测试")).toEqual(["old-plain"]);
  expect(await search("替换文章")).toEqual(["old-mixed"]);
});

test("guest search stays read-only while the dashboard indexes older Markdown in resumable batches", async () => {
  for (let i = 0; i < 29; i++) {
    await env.createPost({ slug: "archive-" + i, content:
      "旧日记 " + i + "\n::: login\n秘密片段\n:::\n[文字](/api/blob/hidden.webp)" });
  }
  await env.createPost({ slug: "unpublished", draft: 1, content: "旧日记" });
  await env.createPost({ slug: "locked", permissionType: "login_required", content: "旧日记" });
  const refresh = async () => (await env.requestJson("/api/admin/stats?activity=1", { headers })).data.overview.inbox.searchPending;
  const next = (cookie?: string) => env.requestJson("/api/admin/editor/search-index", {
    method: "POST", headers: cookie ? { Cookie: cookie } : {},
  });
  const find = async () => (await env.requestJson("/api/posts?view=metadata&search=" + encodeURIComponent("旧日记"))).data;
  const first = await find();
  expect(first.pagination.total).toBe(29);
  expect(first.data.length).toBe(10);
  expect(await search("秘密片段")).toEqual([]);
  expect([401, 403]).toContain((await next()).status);
  expect((await next((await env.createUser()).cookie)).status).toBe(403);
  expect(await refresh()).toBe(29);
  for (const remaining of [17, 5, 0, 0]) {
    const result = await next(headers.Cookie);
    expect(result.status).toBe(200);
    expect(result.data).toEqual({ success: true, remaining });
    expect(await refresh()).toBe(remaining);
    expect(await find()).toEqual(first);
    expect(await search("秘密片段")).toEqual([]);
    expect(await search("hidden.webp")).toEqual([]);
  }
});

test("invalid post fields cannot erase the current document or throw server errors", async () => {
  const saved = await create("kept", { content: "original" });
  const id = saved.data.data.id;
  for (const fields of [{ content: "  " }, { title: "\t" }, { category: false }, { image: 1 },
    { slug: [] }, { slug: "!!" }, { draft: "false" }, { description: null }, { content: [""] }, { tags: {} }]) {
    expect((await create("invalid", fields)).status).toBe(400);
    expect((await edit(id, fields)).status).toBe(400);
  }
  expect(await search("original")).toEqual(["kept"]);
});

test("exact and partial titles outrank pinned mentions on every public results page",async()=>{
  await create("first",{title:"海边日记",content:"旅行手记"});
  await create("second",{title:"我的海边日记"});
  await create("tag",{tags:["海边日记"]});
  await create("summary",{description:"海边日记"});
  for(let i=0;i<12;i++) await create("body"+i,{content:"序".repeat(380)+"海边日记\n::: login\n秘密片段\n:::\n![公开图](/api/blob/DO_NOT_SHARE.webp)",pinned:i===2});
  await create("unpublished",{title:"海边日记",draft:1});
  const listing=async(page:number)=>(await env.requestJson("/api/posts?view=metadata&public=1&snippets=1&pageSize=10&page="+page+"&search="+encodeURIComponent("海边日记"),{headers})).data;
  const first=await listing(1);
  const rest=await listing(2);
  expect(first.pagination.total).toBe(16);
  expect(first.data.slice(0,5).map((x:any)=>x.slug)).toEqual(["first","second","tag","summary","body2"]);
  expect(first.data[4].searchExcerpt).toContain("海边日记");
  expect(JSON.stringify([first,rest])).not.toMatch(/秘密片段|do_not_share/i);
  expect(new Set([...first.data,...rest.data].map((x:any)=>x.id)).size).toBe(16);
  const home=await env.requestJson("/api/posts?view=metadata");
  expect(home.data.data[0].slug).toBe("body2");
  expect(home.data.data[0].searchExcerpt).toBeUndefined();
});

test("a public endpoint cannot match a hidden summary or emit a stale hit after locking a post",async()=>{
  const {data}=await create("topic",{title:"topic",content:"topic words for the public",description:"hidden-note"});
  const find=async(search:string)=>(await env.requestJson("/api/posts?public=1&view=metadata&snippets=1&search="+search,{headers})).data.data;
  expect((await find("topic"))[0].searchExcerpt).toContain("words");
  await edit(data.data.id,{permissionType:"password",password:"private",hideHomeContent:1});
  expect(await find("hidden-note")).toEqual([]);
  expect((await find("topic"))[0].searchExcerpt).toBeUndefined();
});


test("searching a description never counts a private media address or exposes a signed link",async()=>{
  const saved=await create("visible-summary",{title:"summary-test",description:
    "The [guide](https://docs.example/signed-path?signature=opaque) · ![view](/api/blob/private-url.webp)\n::: login\nonly-members\n:::"});
  expect(saved.status).toBe(201);
  for(const q of ["signed-path","private-url","only-members","opaque"]) expect(await search(q)).toEqual([]);
  const results=await env.requestJson("/api/posts?public=1&view=metadata&snippets=1&search=guide");
  expect(results.data.pagination.total).toBe(1);
  expect(results.data.data[0].description).toContain("guide");
  expect(JSON.stringify(results.data.data)).not.toMatch(/signed-path|private-url|only-members|opaque|signature=/i);
  const reader=(await env.createUser()).cookie;
  expect(await search("only-members",reader)).toEqual(["visible-summary"]);
  expect(await search("signed-path",reader)).toEqual([]);
});


test("filtered search counts the entire published result set, not just the current page", async () => {
  for (let i=0;i<19;i++) await create("filter-"+i, {
    title:i===0?"needle":"Entry "+i, category:i%2 ? "Odd" : "Even", tags:["shared",i%3?"Travel":"Photo"],
    pinned:i===4,content:"needle",
  });
  await create("reject-draft",{draft:1, category:"Not public",tags:["hidden"],content:"needle"});
  await create("reject-locked",{permissionType:"login_required",category:"Not public",tags:["hidden"],content:"needle"});
  await create("reject-fragment",{category:"Not public",tags:["hidden"],content:"Hello\n::: login\nneedle\n:::"});
  const listing=async(extra:string)=>(await env.requestJson(
    "/api/posts?public=1&view=metadata&snippets=1&filters=1&search=needle&pageSize=4"+extra,{headers})).data;
  const a=await listing("");
  expect(a.success).toBe(true);
  expect(a.searchFilters.categories).toEqual([{label:"Even",count:10},{label:"Odd",count:9}]);
  expect(a.searchFilters.tags).toEqual([{label:"shared",count:19},{label:"Travel",count:12},{label:"Photo",count:7}]);
  expect(a.data[0].slug).toBe("filter-0");
  expect(a.data[1].slug).toBe("filter-4");
  const b=await listing("&sort=newest&tag=Travel&category=Even");
  expect(b.searchFilters).toEqual(a.searchFilters);
  expect(b.pagination.total).toBe(6);
  expect(b.data.map((r:any)=>r.slug)).toEqual(["filter-16","filter-14","filter-10","filter-8"]);
  const c=await listing("&sort=oldest&tag=Travel&category=Even&page=2");
  expect(c.data.map((r:any)=>r.slug)).toEqual(["filter-14","filter-16"]);
  const empty=await listing("&category=Travel");
  expect(empty.data).toEqual([]);
  expect(empty.searchFilters).toEqual(a.searchFilters);
  expect((await env.requestJson("/api/posts?view=metadata&sort=newest&filters=1")).data.searchFilters).toBeUndefined();
  expect((await env.requestJson("/api/posts?view=metadata&search=needle&filters=1",{headers})).data.searchFilters).toBeUndefined();
});

test("malformed imported tags do not break menus and plain article matches have context before backfill",async()=>{
  await env.createPost({slug:"before-index",title:"Old import",content:"a".repeat(450)+"Visible-Needle"});
  env.d1.sqlite.exec("UPDATE posts SET tags='bad-import' WHERE slug='before-index'");
  const result=await env.requestJson("/api/posts?public=1&view=metadata&snippets=1&filters=1&search=visible-needle");
  expect(result.status).toBe(200);
  expect(result.data.searchFilters.tags).toEqual([]);
  expect(result.data.data[0].searchExcerpt).toContain("Visible-Needle");
  expect(result.data.data[0].searchExcerpt.length).toBeLessThan(200);
});
