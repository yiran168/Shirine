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
