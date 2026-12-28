import { test, expect, beforeEach, afterEach } from "bun:test";
import { TestEnvironment } from "../helpers/test-env";
import { partBytes, digest } from "../../shared/transfer";
import { fileManifest, resumeFile } from "../../client/src/services/resumable";
import { duplicateImages, localImageIdentity, imageIdentity } from "../../client/src/utils/media-duplicates";
import { stagingKey, sweepUploads } from "../../server/src/core/upload-session";
import { saveStorageConfig } from "../../server/src/core/storage";

let env: TestEnvironment, cookie: string;
const nativeFetch = globalThis.fetch;
beforeEach(async () => {
  env = new TestEnvironment();
  cookie = (await env.createSuperadmin()).cookie;
});
afterEach(() => {
  globalThis.fetch = nativeFetch;
  env.close();
});

function sample(audio = false) {
  const bytes = new Uint8Array(audio ? partBytes * 3 + 123 : partBytes + 123);
  bytes.set(audio ? [73, 68, 51, 4] : [71, 73, 70, 56, 57, 97]);
  bytes[bytes.length - 1] = 17;
  return new File([bytes], audio ? "音频.mp3" : "演示.gif", { type: audio ? "audio/mpeg" : "image/gif" });
}
const request = (part: string, body: BodyInit | null = null, actor = cookie) =>
  env.requestJson("/api/upload/resume" + part, {
    method: "POST",
    body,
    headers: { Cookie: actor, ...(typeof body === "string" ? { "Content-Type": "application/json" } : {}) },
  });
const setup = async (file: File, storage = "r2") => ({
  ...(await fileManifest(file)),
  ticket: crypto.randomUUID(),
  storage,
});
const open = (data: object, actor = cookie) => request("", JSON.stringify(data), actor);
const part = (id: string, i: number, file: File, actor = cookie) =>
  request("/" + id + "/" + i, file.slice(i * partBytes, (i + 1) * partBytes), actor);
const finish = (id: string, actor = cookie) => request("/" + id + "/finish", null, actor);

test("interrupted images resume only with a matching manifest, previous actor, bucket and ticket", async () => {
  const file = sample(),
    input = await setup(file),
    viewer = await env.createUser("normal_account");
  expect((await open(input, "")).status).toBe(401);
  expect((await open(input, viewer.cookie)).status).toBe(403);
  for (const overrides of [
    { hashes: [] },
    { size: 1 },
    { name: "../fail" },
    { size: 14 * 1024 * 1024 },
    { storage: "" },
    { type: "image/svg+xml" },
  ])
    expect((await open({ ...input, ...overrides })).status).toBe(400);
  const {
    data: { id, received },
  } = await open(input);
  expect(id).toBeTruthy();
  expect(received).toBe(0);
  expect((await part(id, 0, file)).status).toBe(200);
  expect((await open({ ...input, name: "other.gif" })).status).toBe(409);
  expect((await finish(id)).status).toBe(409);
  const other = (await env.createSuperadmin("second_admin")).cookie;
  expect((await open(input, other)).data.id).not.toBe(id);
  expect((await part(id, 0, file, other)).status).toBe(404);
  expect((await finish(id, other)).status).toBe(404);
  expect((await request("/" + id + "/1", new Uint8Array(123))).status).toBe(400);
  expect((await open(input)).data).toMatchObject({ id, received: 1 });
  expect((await env.requestJson("/api/upload?storage=r2", { headers: { Cookie: cookie } })).data.objects).toEqual(
    [],
  );
  for (const Cookie of [cookie, ""])
    expect((await env.requestMedia("/api/blob/" + stagingKey(id, 0), { headers: { Cookie } })).status).toBe(404);
  expect((await part(id, 1, file)).status).toBe(200);
  await env.storage.delete(stagingKey(id, 0));
  expect((await finish(id)).status).toBe(400);
  expect((await open(input)).data.received).toBe(2);
  await part(id, 0, file);
  const response = await finish(id);
  expect(response.status).toBe(200);
  const { key } = response.data;
  expect((await finish(id)).data.key).toBe(key);
  expect((await open(input)).data.key).toBe(key);
  expect((await env.storage.list()).objects).toHaveLength(1);
  expect((await env.storage.get(key))?.size).toBe(file.size);
  expect(imageIdentity(response.data)).toBe(await localImageIdentity(file));
  const otherUpload = await open({ ...input, ticket: crypto.randomUUID() });
  expect(otherUpload.data.id).not.toBe(id);
  const listed = duplicateImages([response.data, { ...response.data, key: key.replace(id, crypto.randomUUID()) }]);
  expect(listed.count).toBe(1);
  expect(listed.index.size).toBe(2);
  expect(listed.extra).toBe(file.size);
});

test("client retry after lost part acknowledgement and lost commit returns a single streamed audio object", async () => {
  const file = sample(true),
    parts: number[] = [];
  const original = Object.getOwnPropertyDescriptor(globalThis, "window");
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      localStorage: {
        setItem: (key: string, value: string) => store.set(key, value),
        getItem: (key: string) => store.get(key) ?? null,
      },
    },
  });
  let fail = true,
    drop = true;
  globalThis.fetch = (async (path: string, options: RequestInit) => {
    expect(new Headers(options.headers).get("X-Shirine-Reader")).toBe("1");
    const match = /\/(\d+)$/.exec(path);
    if (match) parts.push(+match[1]);
    const result = await env.request(path, { ...options, headers: { ...options.headers, Cookie: cookie } });
    if (fail && path.endsWith("/1")) {
      fail = false;
      throw new Error("offline");
    }
    if (drop && path.endsWith("/finish")) {
      drop = false;
      throw new Error("connection reset");
    }
    return result;
  }) as any;
  const run = () => resumeFile("/api/upload", file, "r2", null, { actor: 1 });
  try {
    await expect(run()).rejects.toThrow("offline");
    expect(Array.from(store.values()).join("")).not.toContain(file.name);
    await expect(run()).rejects.toThrow("connection reset");
    const response = await run(),
      result = await response.json();
    expect(result.success).toBe(true);
    expect(parts).toEqual([0, 1, 2, 3]);
    expect((await env.storage.list()).objects).toHaveLength(1);
    expect(await digest(await (await env.storage.get(result.key))!.arrayBuffer())).toBe(
      await digest(await file.arrayBuffer()),
    );
    expect(Array.from(store.values())).toEqual(["{}"]);
  } finally {
    if (original) Object.defineProperty(globalThis, "window", original);
    else Reflect.deleteProperty(globalThis, "window");
  }
});

test("simultaneous independent uploads of one file cannot share a protected object key", async () => {
  const file = sample(),
    store = new Map<string, string>();
  const original = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      localStorage: {
        setItem: (key: string, value: string) => store.set(key, value),
        getItem: (key: string) => store.get(key) ?? null,
      },
    },
  });
  globalThis.fetch = (async (path: string, options: RequestInit) =>
    env.request(path, {
      ...options,
      headers: { ...options.headers, Cookie: cookie },
    })) as any;
  try {
    const upload = async () => (await resumeFile("/api/upload", file, "r2", null, { actor: 1 })).json();
    const results = await Promise.all([upload(), upload()]);
    for (const r of results) expect(r.success).toBe(true);
    expect(results[0].key).not.toBe(results[1].key);
    expect((await env.storage.list()).objects).toHaveLength(2);
  } finally {
    if (original) Object.defineProperty(globalThis, "window", original);
    else Reflect.deleteProperty(globalThis, "window");
  }
});

test("temporary parts expire and are deleted even if only one part reached storage", async () => {
  const file = sample(),
    input = await setup(file);
  const {
    data: { id },
  } = await open(input);
  await part(id, 1, file);
  await sweepUploads(env.env);
  expect((await env.storage.list()).objects).toHaveLength(1);
  env.d1.sqlite.exec("UPDATE upload_sessions SET expires_at=0");
  expect((await part(id, 0, file)).status).toBe(404);
  await sweepUploads(env.env);
  expect((await env.storage.list()).objects).toHaveLength(0);
  await sweepUploads(env.env);
  expect(env.d1.sqlite.query("SELECT id FROM upload_sessions").get()).toBeNull();
});

test("S3 multipart staging and cleanup use the selected bucket and never return the storage origin", async () => {
  await saveStorageConfig(env.env, {
    defaultId: "r2",
    channels: [
      {
        id: "photos",
        name: "Photos",
        provider: "s3",
        region: "auto",
        endpoint: "https://s3.example.com",
        bucket: "my-private-store",
        pathStyle: true,
        accessKeyId: "local-key",
        secretAccessKey: "local-secret",
        enabled: true,
      },
    ],
  });
  const data = new Map<string, ArrayBuffer>();
  globalThis.fetch = (async (request: Request) => {
    const key = new URL(request.url).pathname;
    if (!key.startsWith("/my-private-store/")) throw Error("wrong bucket");
    if (request.method === "GET") return new Response(data.get(key), { status: data.has(key) ? 200 : 404 });
    if (request.method === "PUT") data.set(key, await request.arrayBuffer());
    if (request.method === "DELETE") data.delete(key);
    return new Response(null, { status: 200 });
  }) as any;
  const file = sample(),
    input = await setup(file, "photos");
  const {
    data: { id },
  } = await open(input);
  expect((await part(id, 0, file)).status).toBe(200);
  expect((await open({ ...input, storage: "r2" })).data.received).toBe(0);
  expect((await part(id, 1, file)).status).toBe(200);
  const response = await finish(id);
  expect(response.status).toBe(200);
  expect(response.data.key).toStartWith("_storage/photos/uploads/");
  expect(JSON.stringify(response.data)).not.toContain("s3.example.com");
  expect(data.size).toBe(1);
  expect((await env.storage.list()).objects).toHaveLength(0);
});
