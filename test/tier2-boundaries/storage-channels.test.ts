import { afterEach, beforeEach, expect, test } from "bun:test";
import { TestEnvironment } from "../helpers/test-env";
import { audioMarkdown, parseAudioLine } from "../../client/src/utils/audio-embed";
import { editorMediaPath } from "../../client/src/utils/media-library";
import { canReadFrom, canUploadTo, managedStorage, validStorageConfig } from "../../client/src/services/storage";
import {
  parseS3List,
  validateStorageEndpoint,
  storageObjectKey,
  parseStorageObjectKey,
} from "../../server/src/core/storage";
let env: TestEnvironment;
const originalFetch = globalThis.fetch;
beforeEach(() => (env = new TestEnvironment()));
afterEach(() => {
  globalThis.fetch = originalFetch;
  env.close();
});
const channel = {
  id: "photos",
  name: "S3 图片",
  provider: "custom",
  endpoint: "https://s3.storage.example",
  bucket: "blog-photos",
  region: "us-east-1",
  pathStyle: true,
  enabled: true,
  accessKeyId: "TEST_ACCESS_KEY",
  secretAccessKey: "TEST_SECRET_KEY",
};
const write = (body: any, cookie: string, method = "PUT"): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json", Cookie: cookie },
  body: JSON.stringify(body),
});

test("streaming audio follows the selected S3 channel, preserving bytes and metadata", async () => {
  const owner=await env.createSuperadmin();
  await env.requestJson("/api/storage", write({ channel, defaultId: "r2" }, owner.cookie));
  const sample=new TextEncoder().encode("OggS0123456789abcdefghijk");
  let received:Uint8Array|undefined;
  let key="";
  globalThis.fetch=(async(input:RequestInfo|URL)=>{
    const req=input as Request;
    expect(req.method).toBe("PUT");
    expect(req.headers.get("Authorization")).toContain("AWS4-HMAC-SHA256");
    expect(req.headers.get("Cookie")).toBeNull();
    expect(req.headers.get("Content-Type")).toBe("audio/ogg");
    expect(req.headers.get("x-amz-meta-original-name")).toBe(encodeURIComponent("试听.ogg"));
    expect(new URL(req.url).hostname).toBe("s3.storage.example");
    key=new URL(req.url).pathname.slice(("/"+channel.bucket+"/").length);
    received=new Uint8Array(await req.arrayBuffer());
    return new Response(null,{status:200});
  }) as typeof fetch;
  const result=await env.requestJson("/api/upload",{method:"POST",headers:{
    Cookie:owner.cookie,"Content-Type":"audio/ogg","X-Shirine-Size":String(sample.length),
    "X-Shirine-Storage":channel.id,"X-Shirine-Filename":encodeURIComponent("试听.ogg"),
  },body:sample});
  expect(result.status).toBe(200);
  expect(received).toEqual(sample);
  expect(result.data.key).toBe("_storage/photos/"+key);
  expect(editorMediaPath(result.data.url)).toBe("/api/blob/"+result.data.key);
  expect((await env.storage.list()).objects).toHaveLength(0);
  expect(env.d1.sqlite.query("SELECT original_name FROM storage_media WHERE key=?").get(result.data.key)).toEqual({original_name:"试听.ogg"});
});

test("seeking protected S3 audio is authorized first and streams just the requested bytes", async () => {
  const admin = await env.createSuperadmin();
  const user = await env.createUser();
  await env.requestJson(
    "/api/storage",
    write({ channel: { ...channel, enabled: false, pathStyle: false } }, admin.cookie),
  );
  const url = "/api/blob/_storage/photos/audio/test.mp3";
  await env.createPost({ content: `[audio](${url})`, permissionType: "login_required" });
  let calls = 0;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    calls++;
    const req = input as Request;
    expect(req.url).toBe("https://blog-photos.s3.storage.example/audio/test.mp3");
    expect(req.headers.get("Cookie")).toBeNull();
    expect(req.headers.get("Authorization")).toContain("AWS4-HMAC-SHA256");
    if (req.headers.get("Range") === "bytes=20-") {
      return new Response("provider error", { status: 416, headers: { "Content-Range": "bytes */9" } });
    }
    expect(req.headers.get("Range")).toBe("bytes=3-5");
    return new Response("def", {
      status: 206,
      headers: {
        "Content-Range": "bytes 3-5/9",
        "Content-Type": "audio/mpeg",
        "X-Amz-Meta-Private": "internal",
      },
    });
  }) as typeof fetch;
  expect((await env.requestMedia(url, { headers: { Range: "bytes=3-5" } })).status).toBe(401);
  expect(calls).toBe(0);
  const result = await env.requestMedia(url, { headers: { Cookie: user.cookie, Range: "bytes=3-5" } });
  expect(result.status).toBe(206);
  expect(result.headers.get("content-range")).toBe("bytes 3-5/9");
  expect(result.headers.get("content-length")).toBe("3");
  expect(result.headers.get("x-amz-meta-private")).toBeNull();
  expect(result.headers.get("cache-control")).toContain("no-store");
  expect(await result.text()).toBe("def");
  const invalid = await env.requestMedia(url, { headers: { Cookie: user.cookie, Range: "bytes=20-" } });
  expect(invalid.status).toBe(416);
  expect(invalid.headers.get("content-range")).toBe("bytes */9");
  expect(await invalid.text()).toBe("");
});

test("the editor can select the default S3 bucket without seeing its connection details, readers can only browse", async () => {
  const owner = await env.createSuperadmin();
  const staff = await env.createUser("catalogEditor");
  const role = env.d1.sqlite.query("UPDATE users SET role='admin', workspace_access=? WHERE id=?");
  const enabled = await env.requestJson("/api/storage", write({ channel, defaultId: channel.id }, owner.cookie));
  expect(enabled.status).toBe(200);
  const disabled = { ...channel, id: "archive", enabled: false };
  expect((await env.requestJson("/api/storage", write({ channel: disabled }, owner.cookie))).status).toBe(200);
  for (const access of ["read", "edit", "manage"]) {
    role.run(access, staff.id);
    const result = await env.requestJson("/api/storage", { headers: { Cookie: staff.cookie } });
    expect(result.status).toBe(200);
    const catalog = result.data.data;
    expect(validStorageConfig(catalog)).toBe(true);
    expect(managedStorage(catalog)).toBe(access === "manage");
    expect(canReadFrom(catalog, "r2")).toBe(true);
    expect(canReadFrom(catalog, "archive")).toBe(true);
    expect(canReadFrom(catalog, "deleted")).toBe(false);
    expect(catalog.defaultId).toBe(channel.id);
    expect(canUploadTo(catalog, catalog.defaultId)).toBe(access !== "read");
    expect(canUploadTo(catalog, "r2")).toBe(access !== "read");
    expect(canUploadTo(catalog, "archive")).toBe(false);
    expect(canUploadTo(catalog, "deleted")).toBe(false);
    expect(JSON.stringify(catalog)).not.toContain(channel.accessKeyId);
    expect(JSON.stringify(catalog)).not.toContain(channel.secretAccessKey);
    if (access !== "manage") {
      for (const choice of catalog.channels)
        expect(Object.keys(choice).sort()).toEqual(["canUpload", "enabled", "id", "name"]);
    } else {
      expect(catalog.channels[0]).toMatchObject({ hasCredentials: true, endpoint: channel.endpoint, accessKeyId: "" });
    }
    expect(validStorageConfig({ ...catalog, channels: [...catalog.channels, catalog.channels[0]] })).toBe(false);
  }
});

test("an editor can publish S3 audio in a moment without exposing the bucket or granting write access to readers", async () => {
  const owner = await env.createSuperadmin();
  const editor = await env.createUser("audioEditor");
  const reader = await env.createUser("audioReader");
  const grant = env.d1.sqlite.query("UPDATE users SET role='admin', workspace_access=? WHERE id=?");
  grant.run("edit", editor.id);
  grant.run("read", reader.id);
  await env.requestJson("/api/storage", write({ channel, defaultId: "r2" }, owner.cookie));
  const file = Bun.file(new URL("../../client/public/assets/audio/Baka.wav", import.meta.url));
  const upload = async (cookie: string) => {
    const body = new FormData();
    body.set("file", new File([await file.arrayBuffer()], "海边.wav", { type: "audio/wav" }));
    body.set("storage", channel.id);
    return env.requestJson("/api/upload", { method: "POST", headers: { Cookie: cookie }, body });
  };
  const requests: string[] = [];
  let key = "";
  let contents: ArrayBuffer | undefined;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const req = input as Request;
    requests.push(req.method);
    const url = new URL(req.url);
    expect(url.host).toBe("s3.storage.example");
    expect(req.headers.get("Cookie")).toBeNull();
    expect(req.headers.get("Authorization")).toContain("AWS4-HMAC-SHA256");
    if (req.method === "PUT") {
      key = url.pathname.slice(("/" + channel.bucket + "/").length);
      contents = await req.arrayBuffer();
      return new Response();
    }
    if (url.searchParams.has("list-type")) {
      return new Response(`<ListBucketResult><Contents><Key>${key}</Key><Size>${file.size}</Size></Contents></ListBucketResult>`);
    }
    expect(url.pathname).toBe("/" + channel.bucket + "/" + key);
    expect(req.headers.get("Range")).toBe("bytes=8-11");
    return new Response(contents!.slice(8, 12), {
      status: 206, headers: { "Content-Range": "bytes 8-11/" + file.size, "Content-Type": "audio/wav" },
    });
  }) as typeof fetch;
  expect((await upload(reader.cookie)).status).toBe(403);
  expect(requests).toHaveLength(0);
  const { data, status } = await upload(editor.cookie);
  expect(status).toBe(200);
  const stable = editorMediaPath(data.url);
  expect(stable).toStartWith("/api/blob/_storage/photos/audio/");
  const catalog = await env.requestJson("/api/upload?storage=photos", { headers: { Cookie: reader.cookie } });
  expect(catalog.status).toBe(200);
  expect(catalog.data.objects[0]).toMatchObject({ originalName: "海边.wav", uploaded: data.uploaded });
  expect(editorMediaPath(catalog.data.objects[0].url)).toBe(stable);
  expect(JSON.stringify(catalog.data)).not.toContain(channel.endpoint);
  expect((await env.request(data.url)).status).toBe(403);
  const content = audioMarkdown({ src: stable, title: "海边" });
  expect((await env.requestJson("/api/moments", write({ content }, editor.cookie, "POST"))).status).toBe(200);
  const feed = (await env.requestJson("/api/moments")).data.data;
  expect(JSON.stringify(feed)).not.toContain(channel.endpoint);
  const src = parseAudioLine(feed[0].content)?.src;
  expect(src).toStartWith(stable + "?expires=");
  const response = await env.request(src!, { headers: { Range: "bytes=8-11" } });
  expect(response.status).toBe(206);
  expect(await response.text()).toBe("WAVE");
  expect(requests).toEqual(["PUT", "GET", "GET"]);
});

test("R2 stays readable when S3 credentials are unavailable and preserves native range responses", async () => {
  await env.d1.prepare("INSERT INTO system_configs(key,value) VALUES('storage_channels_v1','broken')").run();
  const admin = await env.createSuperadmin();
  const url = "/api/blob/audio/sample.mp3";
  await env.createPost({ content: `[audio](${url})` });
  await env.storage.put("audio/sample.mp3", "abcdefghi", { httpMetadata: { contentType: "audio/mpeg" } });
  const full = await env.requestMedia(url);
  expect(full.status).toBe(200);
  expect(full.headers.get("accept-ranges")).toBe("bytes");
  expect(await full.text()).toBe("abcdefghi");
  const config = await env.requestJson("/api/storage", { headers: { Cookie: admin.cookie } });
  expect(config.status).toBe(503);
  expect(JSON.stringify(config.data)).not.toContain("broken");
  const originalGet = env.storage.get.bind(env.storage);
  env.storage.get = async (key: string, options?: { range: Headers }) => {
    if (options?.range.get("Range") === "bytes=20-") throw new Error("unsatisfiable (10039)");
    const item = await originalGet(key);
    if (!item || !options) return item;
    expect(options.range.get("Range")).toBe("bytes=-3");
    Object.defineProperties(item, {
      range: { value: { offset: 6, length: 3 } },
      body: { value: new Response("ghi").body },
    });
    return item;
  };
  const partial = await env.requestMedia(url, { headers: { Range: "bytes=-3" } });
  expect(partial.status).toBe(206);
  expect(partial.headers.get("content-range")).toBe("bytes 6-8/9");
  expect(await partial.text()).toBe("ghi");
  const invalid = await env.requestMedia(url, { headers: { Range: "bytes=20-" } });
  expect(invalid.status).toBe(416);
  expect(invalid.headers.get("content-range")).toBe("bytes */9");
});

test("old R2 media with punctuation has a signed, publishable URL and active documents cannot run inline", async () => {
  const admin = await env.createSuperadmin();
  const key = "album/雪 (2) 'photo'.png";
  await env.storage.put(key, "legacy", { httpMetadata: { contentType: "TEXT/HTML; charset=UTF-8" } });
  const list = await env.requestJson("/api/upload", { headers: { Cookie: admin.cookie } });
  const src = list.data.objects[0].url;
  expect(src).toContain("%282%29");
  expect(src).toContain("%27photo%27");
  await env.createPost({ content: `![photo](${src})` });
  const response = await env.request(src);
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("application/octet-stream");
  expect(response.headers.get("content-disposition")).toBe("attachment");
  expect(response.headers.get("content-security-policy")).toContain("sandbox");
});

test("D1-length limits do not break published long keys and R2 aliases cannot address them", async () => {
  const key = "uploads/" + "a".repeat(40) + "-12345678.png";
  await env.storage.put(key, "content");
  await env.createPost({ image: "/api/blob/" + key });
  const originalPrepare = env.d1.prepare.bind(env.d1);
  env.d1.prepare = (query) => {
    const stmt = originalPrepare(query);
    if (/\blike\b/i.test(query)) {
      const originalBind = stmt.bind.bind(stmt);
      stmt.bind = (...args) => {
        if (args.some((value) => typeof value === "string" && Buffer.byteLength(value) > 50))
          throw new Error("LIKE pattern too long");
        return originalBind(...args);
      };
    }
    return stmt;
  };
  const result = await env.requestMedia("/api/blob/" + key);
  expect(result.status).toBe(200);
  expect(result.headers.get("Content-Type")).toBe("image/png");
  expect(() => parseStorageObjectKey("_storage/r2/" + key)).toThrow();
});

test("storage configuration is encrypted, masked, admin-only and cannot retarget existing media", async () => {
  const admin = await env.createSuperadmin(),
    user = await env.createUser();
  expect((await env.requestJson("/api/storage", write({ channel }, user.cookie))).status).toBe(403);
  expect(
    (await env.requestJson("/api/storage", write({ channel, defaultId: "photos" }, admin.cookie))).data
      .success,
  ).toBe(true);
  const row = await env.d1
    .prepare("SELECT value FROM system_configs WHERE key='storage_channels_v1'")
    .first<any>();
  expect(row.value).not.toContain("TEST_SECRET");
  const read = await env.requestJson("/api/storage", { headers: { Cookie: admin.cookie } });
  expect(JSON.stringify(read.data)).not.toContain("TEST_SECRET");
  expect(JSON.stringify(read.data)).not.toContain("TEST_ACCESS");
  expect((await env.requestJson("/api/storage")).status).toBe(401);
  expect(
    (
      await env.requestJson(
        "/api/storage",
        write({ channel: { ...channel, bucket: "replacement" } }, admin.cookie),
      )
    ).status,
  ).toBe(400);
  expect(
    (await env.requestJson("/api/storage", write({ channel: { ...channel, enabled: false } }, admin.cookie)))
      .status,
  ).toBe(400);
  expect(
    (
      await env.requestJson(
        "/api/storage",
        write({ channel: { ...channel, name: "改名", accessKeyId: "", secretAccessKey: "" } }, admin.cookie),
      )
    ).data.success,
  ).toBe(true);
  expect(JSON.stringify((await env.requestJson("/api/config/system")).data)).not.toContain("TEST_SECRET");
});
test("S3 uploads, catalog, private proxy reads and deletes preserve R2 compatibility", async () => {
  const admin = await env.createSuperadmin();
  await env.requestJson("/api/storage", write({ channel, defaultId: "r2" }, admin.cookie));
  const remote = new Map<string, { body: ArrayBuffer; type: string }>();
  const calls: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = input instanceof Request ? input : new Request(input, init);
    const url = new URL(req.url);
    calls.push(`${req.method} ${url.pathname}`);
    expect(req.headers.get("Authorization")).toContain("AWS4-HMAC-SHA256");
    expect(req.headers.get("Authorization")).toContain("/us-east-1/s3/aws4_request");
    expect(init?.redirect).toBe("manual");
    const key = decodeURIComponent(url.pathname.replace("/blog-photos/", ""));
    if (req.method === "PUT") {
      remote.set(key, { body: await req.arrayBuffer(), type: req.headers.get("content-type")! });
      return new Response(null, { status: 200 });
    }
    if (req.method === "DELETE") {
      remote.delete(key);
      return new Response(null, { status: 204 });
    }
    if (url.searchParams.has("list-type"))
      return new Response(
        `<ListBucketResult><EncodingType>url</EncodingType><IsTruncated>false</IsTruncated>${[...remote.keys()].map((key) => `<Contents><Key>${encodeURIComponent(key)}</Key><Size>68</Size><LastModified>2026-10-04T00:00:00Z</LastModified></Contents>`).join("")}</ListBucketResult>`,
      );
    const obj = remote.get(key);
    return obj
      ? new Response(obj.body, { headers: { "content-type": obj.type, etag: '"test"' } })
      : new Response(null, { status: 404 });
  }) as typeof fetch;
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6wS8AAAAASUVORK5CYII=",
    "base64",
  );
  const body = new FormData();
  body.set("file", new File([png], "博文照片.png", { type: "image/png" }));
  body.set("storage", "photos");
  const result = await env.requestJson("/api/upload", {
    method: "POST",
    headers: { Cookie: admin.cookie },
    body,
  });
  expect(result.status).toBe(200);
  expect(result.data.key).toStartWith("_storage/photos/uploads/");
  expect(result.data.url).toStartWith("/api/blob/");
  expect(result.data.url).not.toContain("s3.storage");
  expect(
    (await env.requestJson("/api/storage", { headers: { Cookie: admin.cookie } })).data.data.defaultId,
  ).toBe("r2");
  const list = await env.requestJson("/api/upload?storage=photos", { headers: { Cookie: admin.cookie } });
  expect(list.data.objects[0].originalName).toBe("博文照片.png");
  const before = calls.length;
  expect((await env.request(result.data.url)).status).toBe(403);
  expect(calls.length).toBe(before);
  // Paste the full library URL into a real post, then read it from a second site origin.
  const local = "/api/blob/" + result.data.key;
  const published = await env.requestJson("https://blog.example.org/api/posts", write({
    title: "Photo from S3", slug: "photo-from-s3", content: `![photo](https://blog.example.org${result.data.url})`,
  }, admin.cookie, "POST"));
  expect(published.status).toBe(201);
  const stored = await env.d1.prepare("SELECT content FROM posts WHERE id=?").bind(published.data.data.id).first();
  expect(stored?.content).toBe(`![photo](${local})`);
  const page = await env.requestJson("https://another.example.org/api/posts/slug/photo-from-s3");
  const url = page.data.data.content.match(/^!\[photo\]\(([^)]+)\)$/)?.[1];
  expect(url).toStartWith(local + "?expires=");
  expect((await env.request(url)).status).toBe(200);
  await env.storage.put("uploads/old.png", png, { httpMetadata: { contentType: "image/png" } });
  expect(
    (await env.requestMedia("/api/blob/uploads/old.png", { headers: { Cookie: admin.cookie } })).status,
  ).toBe(200);
  expect(
    (await env.requestJson("/api/upload?storage=r2", { headers: { Cookie: admin.cookie } })).data.objects[0]
      .key,
  ).toBe("uploads/old.png");
  await env.requestJson("/api/storage", write({ defaultId: "photos" }, admin.cookie));
  body.set("storage", "r2");
  const r2Upload = await env.requestJson("/api/upload", {
    method: "POST",
    headers: { Cookie: admin.cookie },
    body,
  });
  expect(r2Upload.status).toBe(200);
  expect(r2Upload.data.key).toStartWith("uploads/");
  expect(remote.size).toBe(1);
  body.set("storage", "missing");
  expect(
    (await env.requestJson("/api/upload", { method: "POST", headers: { Cookie: admin.cookie }, body }))
      .status,
  ).toBe(503);
  const remove = `/api/upload/${encodeURIComponent(result.data.key)}`;
  const del = { method: "DELETE", headers: { Cookie: admin.cookie } };
  const held = await env.requestJson(remove, del);
  expect(held.status).toBe(409);
  expect(held.data.report.count).toBe(1);
  expect(held.data.report.examples[0].kind).toBe("post");
  expect(remote.size).toBe(1);
  // Do not attach the S3 reference to a same-named file in the default R2 bucket.
  const rawKey = result.data.key.replace("_storage/photos/", "");
  const other = await env.requestJson("/api/upload/references?key=" + encodeURIComponent(rawKey), {
    headers: { Cookie: admin.cookie },
  });
  expect(other.data.report.count).toBe(0);
  expect((await env.requestJson(remove + "?confirmedReferences=" + held.data.report.revision, del)).data.success).toBe(true);
  expect(remote.size).toBe(0);
});
test("endpoint and XML handling reject unsafe inputs while supporting encoded object keys and pagination", () => {
  for (const url of [
    "http://example.com",
    "https://127.0.0.1",
    "https://[::1]",
    "https://2130706433",
    "https://localhost",
    "https://a.internal",
    "https://user:pass@storage.example",
    "https://storage.example/bucket",
    "https://storage.example:9000",
  ])
    expect(() => validateStorageEndpoint(url)).toThrow();
  expect(validateStorageEndpoint("https://s3.eu-central-1.amazonaws.com/")).toBe(
    "https://s3.eu-central-1.amazonaws.com",
  );
  const list = parseS3List(
    "<ListBucketResult><EncodingType>url</EncodingType><Contents><Key>folder%2F%E7%85%A7%E7%89%87%20%231.png</Key><Size>10</Size><LastModified>2026-10-04T00:00:00Z</LastModified></Contents><IsTruncated>true</IsTruncated><NextContinuationToken>abc&amp;def</NextContinuationToken></ListBucketResult>",
  );
  expect(list.objects[0].key).toBe("folder/照片 #1.png");
  expect(list.cursor).toBe("abc&def");
  expect(() =>
    parseS3List('<!DOCTYPE x [<!ENTITY hack SYSTEM "file:///etc/passwd">]><ListBucketResult/>'),
  ).toThrow();
  expect(parseStorageObjectKey(storageObjectKey("photos", "abc.png"))).toEqual({
    id: "photos",
    key: "abc.png",
  });
});
