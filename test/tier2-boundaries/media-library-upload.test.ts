import { afterEach, beforeEach, expect, setSystemTime, test } from "bun:test";
import { TestEnvironment } from "../helpers/test-env";
import { collectMediaPages, editorMediaLines, editorMediaPath, mergeMediaFiles, missingPresets, runMediaBatch, type MediaFile, type PresetFile } from "../../client/src/utils/media-library";
import { ownerPreviews, presetMedia } from "../../client/public-assets.mjs";
import { statSync } from "node:fs";
import { join } from "node:path";

let env: TestEnvironment;
beforeEach(() => { env = new TestEnvironment(); });
afterEach(() => env.close());

test("the preset catalog matches all real public audio and image files and skips existing copies per bucket", () => {
  const files = presetMedia() as PresetFile[];
  expect(new Set(files.map(f => f.key)).size).toBe(17);
  const music = files.filter(f => f.key.endsWith(".mp3"));
  expect(music).toHaveLength(4);
  for (const file of music) expect(file.url).toStartWith("/assets/music/url/");
  for (const file of files) {
    expect(file.size).toBe(statSync(join(import.meta.dir, "../../client/public", file.url)).size);
    expect(file.size).toBeGreaterThan(0);
    expect(file.fingerprint).toMatch(/^[0-9a-f]{40}$/);
  }
  const copy = { ...music[0], key: `_storage/my-bucket/audio/${music[0].fingerprint}-00000001.mp3`, isPreset: false };
  expect(missingPresets(files, files)).toEqual(files);
  expect(missingPresets(files, [{ ...copy, size: 1 }])).toEqual(files);
  expect(missingPresets(files, [copy])).toEqual(files.filter(f => f !== music[0]));
  const fullId = { ...copy, key:copy.key.replace("00000001.mp3",crypto.randomUUID()+".mp3") };
  expect(missingPresets(files,[fullId])).toEqual(files.filter(f => f !== music[0]));
  expect(ownerPreviews(false).manifest).toEqual([]);
  const variants = ownerPreviews(true).manifest;
  expect(variants.map(v => v.width)).toEqual([64, 96, 192, 256, 384]);
  for (const v of variants) expect(v.src).toMatch(/^\/assets\/images\/owner\/[a-f0-9]+-\d+\.webp$/);
});

test("batch retries keep only failed files and pass the original destination through each upload", async () => {
  const files = ["a.png", "b.png", "c.png"].map(name => new File(["picture"], name));
  const uploaded: string[] = [];
  const progress: number[] = [];
  let selection = "albums";
  const failed = await runMediaBatch(files, selection, async (file, bucket) => {
    uploaded.push(bucket + ":" + file.name);
    selection = "r2";
    if (file === files[1]) throw new Error("timeout");
    return file === files[2] ? { success: false, error: "unavailable" } : { success: true };
  }, index => progress.push(index));
  expect(progress).toEqual([1, 2, 3]);
  expect(uploaded).toEqual(["albums:a.png", "albums:b.png", "albums:c.png"]);
  expect(failed.map(f => f.error)).toEqual(["timeout", "unavailable"]);
  expect(failed[0].source).toBe(files[1]);
  expect(failed[1].source).toBe(files[2]);
  expect(await runMediaBatch(failed.map(f => f.source), "albums", async (file, bucket) => {
    uploaded.push(bucket + ":" + file.name);
    return { success: true };
  }, () => {})).toEqual([]);
  expect(uploaded.slice(3)).toEqual(["albums:b.png", "albums:c.png"]);
});

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6wS8AAAAASUVORK5CYII=", "base64");
async function upload(name: string, cookie: string) {
  const body = new FormData();
  body.set("file", new File([png], name, { type: "image/png" }));
  return env.requestJson("/api/upload", { method: "POST", headers: { Cookie: cookie }, body });
}
const json = (body: unknown, cookie: string): RequestInit => ({ method: "POST", headers: { Cookie: cookie, "Content-Type": "application/json" }, body: JSON.stringify(body) });

test("post, moment, album and site uploads share the media library before and after publication", async () => {
  const admin = await env.createSuperadmin();
  const names = ["博文封面.png", "动态照片.png", "相册照片.png", "横幅.png", "站长头像.png", "音乐封面.png"];
  const files = [];
  for (const name of names) {
    const result = await upload(name, admin.cookie);
    expect(result.status).toBe(200);
    files.push(result.data);
  }
  const list = await env.requestJson("/api/upload", { headers: { Cookie: admin.cookie } });
  expect(list.data.objects.map((file: MediaFile) => file.originalName).sort()).toEqual([...names].sort());
  for (const file of files) {
    const listed = list.data.objects.find((item: MediaFile) => item.key === file.key);
    expect(listed.httpMetadata.contentType).toBe("image/png");
    expect(listed.uploaded).toBe(file.uploaded);
    expect(listed.url).toStartWith("/api/blob/");
    expect((await env.request(listed.url, { headers: { Cookie: admin.cookie } })).status).toBe(200);
    expect((await env.request(listed.url)).status).toBe(403);
  }
  expect((await env.requestJson("/api/posts", json({ title:"Uploaded post",slug:"uploaded-post",content:`![正文](${files[0].url})`,image:files[0].url },admin.cookie))).status).toBe(201);
  expect((await env.requestJson("/api/moments", json({ content:"Uploaded moment",images:[files[1].url] },admin.cookie))).data.success).toBe(true);
  expect((await env.requestJson("/api/albums", json({ title:"Uploaded album",photos:[files[2].url] },admin.cookie))).data.success).toBe(true);
  expect((await env.requestJson("/api/config/site", { ...json({ avatar:files[4].url,bannerDesktop:[files[3].url],musicTracks:[{title:"Test",source:"/assets/music/test.mp3",cover:files[5].url}] },admin.cookie),method:"PUT" })).data.success).toBe(true);
  for (const [index, file] of files.entries()) {
    expect((await env.request(file.url)).status).toBe(200);
    const where = await env.requestJson("/api/upload/references?key=" + encodeURIComponent(file.key), { headers: { Cookie: admin.cookie } });
    expect(where.status).toBe(200);
    expect(where.data.report.examples.map((x: any) => x.kind)).toContain(["post", "moment", "album"][index] ?? "site");
    if (index === 0) expect(where.data.report.count).toBe(1);
  }
  expect((await env.requestJson("/api/upload", { headers: { Cookie: admin.cookie } })).data.objects).toHaveLength(names.length);
});

test("missing or failed R2 storage never reports a successful upload, list or delete", async () => {
  const admin = await env.createSuperadmin();
  env.env.STORAGE = undefined as any;
  for (const result of [
    await upload("未保存.png",admin.cookie),
    await env.requestJson("/api/upload",{headers:{Cookie:admin.cookie}}),
    await env.requestJson("/api/upload/uploads%2Fmissing.png",{method:"DELETE",headers:{Cookie:admin.cookie}}),
  ]) { expect(result.status).toBe(503); expect(result.data.success).toBe(false); expect(result.data.url).toBeUndefined(); }
  env.env.STORAGE = env.storage as any;
  env.storage.put = async () => { throw new Error("Simulated storage outage"); };
  expect((await upload("失败.png", admin.cookie)).data.success).toBe(false);
});

test("media catalog follows every page, preserves original names and puts the newest upload first", async () => {
  const admin = await env.createSuperadmin();
  setSystemTime(new Date("2020-01-01T00:00:00Z"));
  try {
    for (let i=0;i<205;i++) await env.storage.put(`archive/${String(i).padStart(3,"0")}.png`,png,{httpMetadata:{contentType:"image/png"},customMetadata:{originalName:`旧照片${i}.png`}});
  } finally { setSystemTime(); }
  const uploaded = (await upload("最新博文照片.png",admin.cookie)).data;
  const visited: (string|undefined)[] = [];
  let catalog: MediaFile[] = [];
  await collectMediaPages(async cursor => {
    visited.push(cursor);
    return (await env.requestJson(`/api/upload${cursor?`?cursor=${encodeURIComponent(cursor)}`:""}`,{headers:{Cookie:admin.cookie}})).data;
  }, files => { catalog = mergeMediaFiles(files,[]); },new AbortController().signal);
  expect(visited).toEqual([undefined,"100","200"]);
  expect(catalog).toHaveLength(206);
  expect(catalog[0].key).toBe(uploaded.key);
  expect(catalog.find(file=>file.originalName==="最新博文照片.png")?.key).toBe(uploaded.key);
});

test("deleting an uploaded object requires admin and removes it from the catalog", async () => {
  const admin = await env.createSuperadmin();
  const user = await env.createUser();
  const file = (await upload("删除测试.png",admin.cookie)).data;
  const path = `/api/upload/${encodeURIComponent(file.key)}`;
  expect((await env.requestJson(path,{method:"DELETE",headers:{Cookie:user.cookie}})).status).toBe(403);
  expect((await env.requestJson("/api/upload",{headers:{Cookie:user.cookie}})).status).toBe(403);
  expect((await env.requestJson(path,{method:"DELETE",headers:{Cookie:admin.cookie}})).data.success).toBe(true);
  expect((await env.requestJson("/api/upload",{headers:{Cookie:admin.cookie}})).data.objects).toHaveLength(0);
});

test("media reports include drafts and require fresh confirmation when references change", async () => {
  const admin = await env.createSuperadmin();
  const user = await env.createUser();
  const file = (await upload("参考照片.png", admin.cookie)).data;
  const path = "/api/upload/" + encodeURIComponent(file.key);
  const report = "/api/upload/references?key=" + encodeURIComponent(file.key);
  const headers = { Cookie: admin.cookie };
  const del = { method: "DELETE", headers };
  const lookup = () => env.requestJson(report, { headers });
  expect((await env.requestJson(report)).status).toBe(401);
  expect((await env.requestJson(report, { headers: { Cookie: user.cookie } })).status).toBe(403);
  expect((await env.requestJson("/api/upload/references", { headers })).status).toBe(400);
  await env.createPost({ title: "Longer key", content: "/api/blob/" + file.key + ".backup" });
  await env.createPost({ title: "Remote copy", content: "https://outside.example/api/blob/" + file.key });
  expect((await lookup()).data.report.count).toBe(0);
  const post = await env.createPost({ title: "草稿", draft: 1, content: "PRIVATE_MARKER\n![](" + file.url + ")" });
  const first = (await lookup()).data.report;
  expect(first.count).toBe(1);
  expect(first.examples[0]).toEqual({ kind: "post", id: String(post.id), title: "草稿", draft: true });
  expect(JSON.stringify(first)).not.toContain("PRIVATE_MARKER");
  expect((await env.requestJson(path, del)).status).toBe(409);
  await env.createAlbum({ title: "旅行", hidden: 1, cover: file.url, photos: [{ url: file.url }] });
  await env.d1.prepare("INSERT INTO pages(title,slug,content) VALUES ('FAQ','faq',?)").bind("/api/upload/blob/" + file.key).run();
  await env.d1.prepare("INSERT INTO discussion_threads(key,post_id) VALUES (?,?)").bind("post:" + post.id, post.id).run();
  await env.d1.prepare("INSERT INTO discussion_comments(thread_key,images,content) VALUES (?,?,'')")
    .bind("post:" + post.id, JSON.stringify([file.url])).run();
  const stale = await env.requestJson(path + "?confirmedReferences=" + first.revision, del);
  expect(stale.status).toBe(409);
  expect(stale.data.code).toBe("MEDIA_IN_USE");
  expect(stale.data.report.count).toBe(4);
  expect(stale.data.report.examples.map((x: any) => x.kind)).toEqual(["album", "comment", "page", "post"]);
  expect(stale.data.report.revision).not.toBe(first.revision);
  const confirmed = path + "?confirmedReferences=" + stale.data.report.revision;
  expect((await env.requestJson(confirmed, { method: "DELETE", headers: { Cookie: user.cookie } })).status).toBe(403);
  expect((await env.request(file.url, { headers })).status).toBe(200);
  expect((await env.requestJson(confirmed, del)).data.success).toBe(true);
  expect((await env.request(file.url, { headers })).status).toBe(404);
});

test("the reference preview is bounded but the revision covers every record", async () => {
  const admin = await env.createSuperadmin();
  const headers = { Cookie: admin.cookie };
  const file = (await upload("reused.png", admin.cookie)).data;
  const path = "/api/upload/references?key=" + encodeURIComponent(file.key);
  for (let n = 0; n < 26; n++) await env.createPost({ title: "Post " + n, image: file.url });
  const before = (await env.requestJson(path, { headers })).data.report;
  expect(before.count).toBe(26);
  expect(before.examples).toHaveLength(25);
  await env.d1.prepare("UPDATE users SET avatar=? WHERE id=?").bind(file.url, admin.id).run();
  const after = (await env.requestJson(path, { headers })).data.report;
  expect(after.count).toBe(27);
  expect(after.examples).toHaveLength(25);
  expect(after.revision).not.toBe(before.revision);
  expect((await env.requestJson("/api/upload/" + encodeURIComponent(file.key) + "?confirmedReferences=" + before.revision, {
    headers, method: "DELETE",
  })).status).toBe(409);
  expect((await env.request(file.url, { headers })).status).toBe(200);
});

test("the editor strips only local presentation signatures and leaves external links untouched", () => {
  const path = "/api/blob/_storage/photos/album/hello%20world%3F.webp";
  const url = path + "?expires=123&signature=" + "a".repeat(64);
  expect(editorMediaPath(url)).toBe(path);
  expect(editorMediaPath(url.replace("&", "&amp;"))).toBe(path);
  expect(editorMediaPath(url.replace("/api/blob/", "/api/upload/blob/"))).toBe(path.replace("/api/blob/", "/api/upload/blob/"));
  expect(editorMediaPath("https://example.com" + url)).toBe("https://example.com" + url);
  expect(editorMediaPath(path + "?width=70")).toBe(path + "?width=70");
  expect(editorMediaPath(path)).toBe(path);
  const external = "https://example.com" + url;
  expect(editorMediaLines([url, external], "")).toBe(path + "\n" + external);
  expect(editorMediaLines(url + "\r\n" + url, "")).toBe(path + "\n" + path);
  expect(editorMediaLines(undefined, url)).toBe(path);
  expect(editorMediaLines([], url)).toBe("");
});

test("existing media keys containing spaces and URL punctuation remain previewable", async () => {
  const admin = await env.createSuperadmin();
  const key = "archive/旅行 #1?.png";
  await env.storage.put(key, png, { httpMetadata: { contentType: "image/png" } });
  const list = await env.requestJson("/api/upload", { headers: { Cookie: admin.cookie } });
  const file = list.data.objects[0];
  expect(file.originalName).toBe("旅行 #1?.png");
  await env.createPost({ content: "![照片](" + editorMediaPath(file.url).replace(/%[A-F0-9]{2}/g, m => m.toLowerCase()) + ")", draft: 1 });
  const report = await env.requestJson("/api/upload/references?key=" + encodeURIComponent(key), { headers: { Cookie: admin.cookie } });
  expect(report.data.report.count).toBe(1);
  expect(new URL(file.url, "https://shirine.example").pathname).toBe(`/api/blob/archive/${encodeURIComponent("旅行 #1?.png")}`);
  expect((await env.request(file.url, { headers: { Cookie: admin.cookie } })).status).toBe(200);
  expect((await env.request(file.url)).status).toBe(403);
});

test("cancelled catalog loads never publish stale data and repeated cursors stop", async () => {
  const controller = new AbortController();
  let release!: (value: any) => void;
  const published: MediaFile[][] = [];
  const work = collectMediaPages(() => new Promise(resolve => {release=resolve;}),files=>published.push(files),controller.signal);
  controller.abort();
  release({success:true,objects:[]});
  await work;
  expect(published).toEqual([]);
  let calls=0;
  await expect(collectMediaPages(async()=>{calls++;return {success:true,objects:[],cursor:"same"};},()=>{},new AbortController().signal)).rejects.toThrow("重复游标");
  expect(calls).toBe(2);
});
