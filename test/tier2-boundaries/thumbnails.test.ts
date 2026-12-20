import { afterEach, beforeEach, expect, test } from "bun:test";
import { TestEnvironment } from "../helpers/test-env";

let env: TestEnvironment;
const original = globalThis.fetch;
beforeEach(() => { env = new TestEnvironment(); });
afterEach(() => { globalThis.fetch = original; env.close(); });
const auth = (Cookie: string) => ({ headers: { Cookie } });
const json = (Cookie: string, body: object, method = "POST") => ({
  method, headers: { Cookie, "Content-Type": "application/json" }, body: JSON.stringify(body),
});
async function upload(cookie: string, storage = "r2", invalid = false) {
  const body = new FormData();
  const file = Bun.file(new URL("../../client/public/assets/avatars/serie-thumb.webp", import.meta.url));
  body.set("file", file, "test.webp");
  body.set("storage", storage);
  body.set("thumbnail", invalid ? new Blob(["invalid"], {type:"image/webp"}) : file, "preview.webp");
  return env.requestJson("/api/upload", { ...auth(cookie), method: "POST", body });
}

test("a thumbnail is private to the same album, requires its own signature, and is removed with its original", async () => {
  const owner = await env.createSuperadmin();
  const user = await env.createUser();
  expect((await upload(owner.cookie, "r2", true)).status).toBe(400);
  const { data: item, status } = await upload(owner.cookie);
  expect(status).toBe(200);
  expect(item.thumbnail).toContain("/_shirine-preview/v1/");
  const list = (await env.requestJson("/api/upload?storage=r2", auth(owner.cookie))).data.objects;
  expect(list.length).toBe(1);
  expect(list[0].thumbnailBytes).toBeGreaterThan(0);
  expect(list[0].key).toBe(item.key);
  const { url, thumbnail } = item;
  const raw = (s: string) => s.split("?")[0];
  const key = raw(thumbnail).slice("/api/blob/".length);
  const album = await env.createAlbum({ slug: "cloud", requiredPoints: 2, permissionType: "points_required", photos: [{url: raw(url)}] });
  await env.createPost({ content: "![preview](" + raw(thumbnail) + ")" });
  expect((await env.requestJson("/api/albums/cloud")).data.data.photos).toEqual([]);
  for (const path of [url,thumbnail]) {
    expect((await env.requestMedia(path)).status).toBe(401);
    expect((await env.requestMedia(path, auth(user.cookie))).status).toBe(403);
  }
  env.d1.sqlite.query("INSERT INTO album_unlocks(user_id,album_id,points_spent) VALUES(?,?,2)").run(user.id,album.id);
  const photo = (await env.requestJson("/api/albums/cloud", auth(user.cookie))).data.data.photos[0];
  expect(raw(photo.thumbnail)).toBe(raw(thumbnail));
  for (const path of [photo.src, photo.thumbnail]) {
    expect((await env.request(raw(path), auth(user.cookie))).status).toBe(403);
    const permitted = await env.request(path, auth(user.cookie));
    expect(permitted.status).toBe(200);
    expect(permitted.headers.get("cache-control")).toContain("no-store");
    expect((await permitted.arrayBuffer()).byteLength).toBeGreaterThan(0);
  }
  env.d1.sqlite.query("DELETE FROM album_unlocks").run();
  expect((await env.request(photo.thumbnail, auth(user.cookie))).status).toBe(403);
  const remove = (k: string, suffix = "") => env.requestJson("/api/upload/" + encodeURIComponent(k) + suffix, { ...auth(owner.cookie), method: "DELETE" });
  expect((await remove(key)).status).toBe(400);
  const warning = await remove(item.key);
  expect(warning.status).toBe(409);
  expect((await remove(item.key, "?confirmedReferences=" + warning.data.report.revision)).status).toBe(200);
  expect((await env.env.STORAGE.list()).objects.length).toBe(0);
  await env.env.STORAGE.put(key, "orphan");
  expect((await env.requestMedia(photo.thumbnail, auth(owner.cookie))).status).toBe(404);
});

test("S3 keeps the variant in the selected private bucket and signs reads without sharing credentials", async () => {
  const admin = await env.createSuperadmin();
  const channel = {
    id: "library", name: "S3", provider: "custom", endpoint: "https://storage.example.com",
    bucket: "blog", region: "us-east-1", pathStyle: true, enabled: true, accessKeyId: "KEY_FOR_TEST", secretAccessKey: "PRIVATE_FOR_TEST",
  };
  expect((await env.requestJson("/api/storage", json(admin.cookie, { channel }, "PUT"))).status).toBe(200);
  const stored = new Map<string,ArrayBuffer>();
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const req = input as Request;
    const path = new URL(req.url).pathname;
    expect(path.startsWith("/blog/")).toBe(true);
    expect(req.headers.get("Authorization")).toContain("AWS4-HMAC-SHA256");
    if (req.method === "PUT") stored.set(path, await req.arrayBuffer());
    if (req.method === "DELETE") stored.delete(path);
    const bytes = stored.get(path);
    return bytes ? new Response(bytes, { headers: { "Content-Type":"image/webp", "Content-Length": String(bytes.byteLength) } }) : new Response(null,{status:204});
  }) as typeof fetch;
  const item = (await upload(admin.cookie, channel.id)).data;
  expect(stored.size).toBe(2);
  expect(item.thumbnail).toContain("/api/blob/_storage/library/_shirine-preview/");
  expect(JSON.stringify(item)).not.toContain(channel.endpoint);
  expect((await env.requestMedia(item.thumbnail)).status).not.toBe(200);
  await env.createPost({content: "![photo](" + item.url.split("?")[0] + ")"});
  expect((await env.requestMedia(item.thumbnail)).status).toBe(200);
  expect((await env.env.STORAGE.list()).objects).toHaveLength(0);
});

test("a per-bucket, manager-only scan accounts for personal drafts, revisions, site settings and exact URLs", async () => {
  const owner = await env.createSuperadmin();
  const editor = await env.createUser();
  env.d1.sqlite.query("UPDATE users SET role='admin',workspace_access='edit' WHERE id=?").run(editor.id);
  const post = await env.createPost({ content: "![file](/api/blob/uploads/ab.webp)" });
  env.d1.sqlite.query("INSERT INTO editor_drafts(user_id,slot,version,document) VALUES(?,?,?,?)")
    .run(editor.id,"new","one",JSON.stringify({text:"![only draft](/api/blob/uploads/rain%20day.webp)"}));
  env.d1.sqlite.query("INSERT INTO site_configs(key,value) VALUES(?,?)").run("banner","/api/blob/uploads/site.webp");
  env.d1.sqlite.query("INSERT INTO post_revisions(post_id,title,content,description,category,tags,image) VALUES(?,?,?,'','','[]','')").run(post.id,"old","/api/blob/uploads/history.webp");
  const keys = ["uploads/rain day.webp", "uploads/ab.webp","uploads/b.webp","uploads/site.webp","uploads/history.webp"];
  const scan = (Cookie: string, storage="r2", files=keys) => env.requestJson("/api/upload/usage", json(Cookie,{storage, keys: files}));
  expect((await scan(editor.cookie)).status).toBe(403);
  const result = await scan(owner.cookie);
  expect(result.data.unused).toEqual(["uploads/b.webp"]);
  expect(JSON.stringify(result.data)).not.toContain("only draft");
  const other = "_storage/photos/uploads/ab.webp";
  expect((await scan(owner.cookie, "photos", [other])).data.unused).toEqual([other]);
  expect((await scan(owner.cookie, "r2", [other])).status).toBe(400);
  expect((await scan(owner.cookie, "r2", ["_shirine-preview/v1/x.webp"])).status).toBe(400);
  expect((await scan(owner.cookie, "r2", Array(31).fill("abc"))).status).toBe(400);
});
