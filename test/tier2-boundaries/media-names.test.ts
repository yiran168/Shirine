import { afterEach, beforeEach, expect, test } from "bun:test";
import { TestEnvironment } from "../helpers/test-env";
import { matchesMedia, mediaName, mergeMediaFiles, namedPresets, orderMedia, type MediaFile } from "../../client/src/utils/media-library";
import { presetMedia } from "../../client/public-assets.mjs";

let env: TestEnvironment;
const originalFetch = globalThis.fetch;
beforeEach(() => { env = new TestEnvironment(); });
afterEach(() => { globalThis.fetch = originalFetch; env.close(); });
const request = (cookie: string, path: string, body?: object) =>
  env.requestJson("/api/upload" + path, {
    method: body ? "PUT" : "GET", headers: { Cookie: cookie, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
const rename = (cookie: string, key: string, name: string, previous = "", preset = false) =>
  request(cookie, "/name", { key, name, previous, preset });

async function staff(level: "read" | "edit") {
  const account = await env.createUser("staff_" + level);
  env.d1.sqlite.query("UPDATE users SET role='admin',workspace_access=? WHERE id=?").run(level, account.id);
  return account;
}

test("names are shared by editors and readers, preserve original names and never change public media", async () => {
  const owner = await env.createSuperadmin(), reader = await staff("read"), editor = await staff("edit");
  const key = "uploads/test.webp";
  await env.env.STORAGE.put(key, "untouched", { customMetadata: { originalName: "photo.webp" } });
  expect((await rename(reader.cookie, key, "雨夜图册")).status).toBe(403);
  expect((await request((await env.createUser()).cookie, "/preset-names")).status).toBe(403);
  expect((await rename(editor.cookie, key, " 雨夜图册 ")).data.name).toBe("雨夜图册");
  const list = await request(reader.cookie, "?storage=r2");
  const file = list.data.objects[0] as MediaFile;
  expect(mediaName(file)).toBe("雨夜图册");
  expect(file.originalName).toBe("photo.webp");
  expect(matchesMedia(file, "雨夜")).toBe(true);
  expect(matchesMedia(file, "photo")).toBe(true);
  expect(matchesMedia(file, "test")).toBe(true);
  expect(file.url).toStartWith("/api/blob/" + key);
  expect((await env.request(file.url)).status).toBe(403);
  expect((await env.env.STORAGE.head(key))?.customMetadata?.originalName).toBe("photo.webp");
  const stale = await rename(owner.cookie, key, "旧名称");
  expect(stale.status).toBe(409);
  expect(stale.data.name).toBe("雨夜图册");
  expect((await rename(owner.cookie, key, "新名称", "雨夜图册")).status).toBe(200);
  expect((await rename(owner.cookie, key, "", "雨夜图册")).status).toBe(409);
  expect((await rename(owner.cookie, key, "", "新名称")).status).toBe(200);
  expect(mediaName((await request(reader.cookie, "")).data.objects[0])).toBe("photo.webp");
  for (const invalid of ["A".repeat(121), "x\nname", "https://site.test/private", "/api/blob/secret"]) {
    expect((await rename(owner.cookie, key, invalid)).status).toBe(400);
  }
  expect((await rename(owner.cookie, "missing", "missing")).status).toBe(400);
  expect((await rename(owner.cookie, key, "final")).status).toBe(200);
  const deleted = await env.request("/api/upload/" + encodeURIComponent(key), { method: "DELETE", headers: { Cookie: owner.cookie } });
  expect(deleted.status).toBe(200);
  expect(env.d1.sqlite.query("SELECT COUNT(*) AS n FROM media_names").get()).toEqual({ n: 0 });
});

test("same raw name in R2, S3 and packaged clips keeps independent aliases", async () => {
  const owner = await env.createSuperadmin();
  const key = "audio/Ehe.wav";
  await env.env.STORAGE.put(key, "file");
  const channel = { id:"other", name:"S3", provider:"custom", endpoint:"https://s3.storage.example", bucket:"blog-photos",
    region:"us-east-1", pathStyle:true, enabled:true, accessKeyId:"TEST_ACCESS_KEY", secretAccessKey:"TEST_SECRET_KEY" };
  expect((await env.requestJson("/api/storage",{method:"PUT", headers:{Cookie:owner.cookie,"Content-Type":"application/json"},body:JSON.stringify({channel})})).data.success).toBe(true);
  const calls: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const req = input as Request;
    calls.push(req.method);
    if (req.method === "HEAD") return new Response(null, { status: req.url.endsWith(key) ? 200 : 404 });
    return new Response("<ListBucketResult><Contents><Key>" + key + "</Key></Contents></ListBucketResult>");
  }) as typeof fetch;
  expect((await rename(owner.cookie, key, "Cloud")).status).toBe(200);
  expect((await rename(owner.cookie, key, "Bundled", "", true)).status).toBe(200);
  expect((await rename(owner.cookie, "unknown.wav", "X", "", true)).status).toBe(400);
  expect((await rename(owner.cookie, "_storage/other/" + key, "Ocean")).status).toBe(200);
  const s3 = (await request(owner.cookie,"?storage=other")).data.objects;
  const r2 = (await request(owner.cookie,"?storage=r2")).data.objects;
  const presets = namedPresets(presetMedia(), (await request(owner.cookie, "/preset-names")).data.names);
  const clip = presets.find(f=>f.key === key)!;
  const merged = mergeMediaFiles([...s3,...r2], [clip]);
  expect(merged).toHaveLength(3);
  expect(orderMedia(merged,"name").map(mediaName)).toEqual(["Bundled","Cloud","Ocean"]);
  expect(mediaName(s3[0])).toBe("Ocean");
  expect(mediaName(r2[0])).toBe("Cloud");
  expect(calls).toEqual(["HEAD","GET"]);
});
