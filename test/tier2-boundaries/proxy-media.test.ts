import { afterEach, beforeEach, expect, test } from "bun:test";
import { ALL as proxy } from "../../client/src/pages/api/[...path]";
import { canonicalizeMediaInput, protectMediaUrls, signedMediaUrl, verifyMediaSignature } from "../../server/src/core/media-access";
import { getPublicR2Url } from "../../server/src/core/r2-config";
import { TestEnvironment } from "../helpers/test-env";

let env: TestEnvironment;
beforeEach(() => { env = new TestEnvironment(); });
afterEach(() => env.close());

test("HTTP fallback avoids double decompression and preserves binary range metadata", async () => {
  const originalFetch = globalThis.fetch;
  try {
    for (const compressed of [true, false]) {
      let acceptEncoding = "";
      globalThis.fetch = (async (_url: RequestInfo | URL, init?: RequestInit) => {
        acceptEncoding = new Headers(init?.headers).get("accept-encoding") || "";
        return compressed
          ? new Response('{"needsSetup":true}', { headers: {
              "Content-Type": "application/json", "Content-Encoding": "gzip", "Content-Length": "38",
              "Cache-Control": "private, no-store", "Set-Cookie": "session=mock; HttpOnly",
            } })
          : new Response(new Uint8Array([0, 255]), { status: 206,
              headers: { "Content-Length": "2", "Content-Range": "bytes 1-2/10" } });
      }) as typeof fetch;
      const path = compressed ? "auth/setup/status" : "blob/demo.webp";
      const response = await proxy({
        request: new Request("http://127.0.0.1:4321/api/" + path, { headers: { "Accept-Encoding": "gzip, deflate, br" } }),
        params: { path }, locals: { runtime: { env: { PUBLIC_API_URL: "http://127.0.0.1:11498/api" } } },
      } as any);
      expect(acceptEncoding).toBe("identity");
      if (compressed) {
        expect(response.headers.has("Content-Encoding")).toBe(false);
        expect(response.headers.has("Content-Length")).toBe(false);
        expect(response.headers.get("Cache-Control")).toBe("private, no-store");
        expect(response.headers.get("Set-Cookie")).toContain("HttpOnly");
        expect(await response.json()).toEqual({ needsSetup: true });
      } else {
        expect(response.status).toBe(206);
        expect(response.headers.get("Content-Length")).toBe("2");
        expect(response.headers.get("Content-Range")).toBe("bytes 1-2/10");
        expect(Array.from(new Uint8Array(await response.arrayBuffer()))).toEqual([0, 255]);
      }
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Pages keeps escaped media paths, range requests, cancellations and binary responses intact", async () => {
  const path = "/api/blob/_storage/photos/%23%3F%25%2F%E6%B5%B7.png?signature=123&expires=456";
  for (const method of ["GET", "DELETE"]) {
    const request = new Request("https://example.org" + path, {
      method, headers: { Range: "bytes=1-3", Host: "example.org" },
    });
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const binding = {
      fetch(url: string, init: RequestInit) {
        calls.push({ url, init });
        return new Response(new Uint8Array([0, 255, 12]), {
          status: 206, headers: { "Content-Range": "bytes 1-3/10" },
        });
      },
    };
    const response = await proxy({
      request, params: { path: "already-decoded" },
      locals: { runtime: { env: { PUBLIC_API_URL: "https://api.example.org", SHIRINE_SERVER: binding } } },
    } as any);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(request.url);
    expect(calls[0].init.method).toBe(method);
    expect(calls[0].init.signal).toBe(request.signal);
    const headers = new Headers(calls[0].init.headers);
    expect(headers.get("Range")).toBe("bytes=1-3");
    expect(headers.has("host")).toBe(false);
    expect(response.status).toBe(206);
    expect(response.headers.get("Content-Range")).toBe("bytes 1-3/10");
    expect(Array.from(new Uint8Array(await response.arrayBuffer()))).toEqual([0, 255, 12]);
  }
});

test("photo lists and flat banner fields save stable paths while unrelated fields stay intact", async () => {
  const path = "/api/blob/_storage/photos/uploads/one.png";
  const link = await signedMediaUrl("_storage/photos/uploads/one.png", env.env);
  const other = "https://images.example.com/file.webp?size=640";
  const saved = canonicalizeMediaInput({
    photos: [link, { src: link, url: link, title: "图" }, other],
    bannerDesktop: [link], bannerMobile: link,
    banner: { src: { light: [link], mobile: [link] } },
    password: link, nickname: link,
  });
  expect(saved.photos).toEqual([path, { src: path, url: path, title: "图" }, other]);
  expect(saved.bannerDesktop).toEqual([path]);
  expect(saved.bannerMobile).toBe(path);
  expect(saved.banner.src).toEqual({ light: [path], mobile: [path] });
  expect(saved.password).toBe(link);
  expect(saved.nickname).toBe(link);
});

test("repeated markdown media and prefix-sharing keys sign and save without leaking an origin", async () => {
  const base = "https://media.example.org/assets";
  const content = "![a](/api/blob/a.jpg) ![b](/api/blob/a.jpg.webp) ![a](" + base + "/a.jpg)";
  const raw = { publicR2Url: base, content, password: "/api/blob/a.jpg" };
  const result = await protectMediaUrls(raw, [base], env.env) as typeof raw;
  expect(result.publicR2Url).toBe("");
  expect(result.password).toBe(raw.password);
  expect(result.content).not.toContain(base);
  const urls = [...result.content.matchAll(/\]\(([^)]+)\)/g)].map(match => match[1]);
  expect(urls).toHaveLength(3);
  expect(urls[0]).toBe(urls[2]);
  for (const [i, url] of urls.entries()) {
    expect(url.match(/signature=/g)).toHaveLength(1);
    expect(await verifyMediaSignature(i === 1 ? "a.jpg.webp" : "a.jpg", new URL(url, base), env.env)).toBe(true);
  }
  expect(canonicalizeMediaInput(result).content).toBe(content.replace(base, "/api/blob"));
});

test("local media rewrites leave unrelated URLs and non-media fields intact", async () => {
  const origins = ["https://blog.example.org"];
  const signed = await signedMediaUrl("folder/name (1).webp", env.env);
  const local = origins[0] + signed.replace("&", "&amp;");
  const other = [
    "https://other.example.org" + signed, "https://blog.example.org:8080" + signed,
    "//cdn.example.org" + signed, "https://blog.example.org/pages" + signed,
    "https://blog.example.org/search?next=" + signed,
  ];
  const saved = canonicalizeMediaInput({
    content: `![photo](${local})`, photos: [local, ...other], nickname: local, password: local,
  }, origins);
  const clean = signed.split("?")[0];
  expect(saved).toEqual({
    content: `![photo](${clean})`, photos: [clean, ...other], nickname: local, password: local,
  });
  const view = await protectMediaUrls({ photos: saved.photos, password: local }, [], env.env, false, origins) as any;
  expect(view.photos[0]).toStartWith(clean + "?expires=");
  expect(view.photos.slice(1)).toEqual(other);
  expect(view.password).toBe(local);
});

test("only a signed same-origin media refresh succeeds and malformed requests fail safely", async () => {
  const link = await signedMediaUrl("图片/one #1?.webp", env.env);
  const refresh = (url: string, site = "same-origin") => env.requestJson("/api/media/refresh?url=" + encodeURIComponent(url), {
    method: "POST", headers: { "Sec-Fetch-Site": site },
  });
  expect((await refresh(link, "cross-site")).status).toBe(403);
  expect((await refresh("/api/blob/a")).status).toBe(403);
  expect((await refresh("/api/blob/%ZZ")).status).toBe(400);
  expect((await refresh("https://[")).status).toBe(400);
  // A signature by itself cannot renew an unpublished file.
  expect((await refresh(link)).status).toBe(403);
  await env.createPost({ image: link.split("?")[0] });
  const response = await refresh(link);
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toContain("no-store");
  expect(await verifyMediaSignature("图片/one #1?.webp", new URL(response.data.url, "https://example.org"), env.env)).toBe(true);
});

test("R2 configuration resolves standalone, nested, system and explicitly cleared overrides", async () => {
  const resolve = () => getPublicR2Url(env.env);
  expect(await resolve()).toBe(env.env.PUBLIC_R2_URL!);
  await env.d1.prepare("INSERT INTO system_configs VALUES ('publicR2Url',?,0)").bind("https://old.example.org/").run();
  expect(await resolve()).toBe("https://old.example.org");
  await env.d1.prepare("INSERT INTO site_configs VALUES ('site',?,0)").bind(JSON.stringify({ publicR2Url: "site.example.org" })).run();
  expect(await resolve()).toBe("https://site.example.org");
  await env.d1.prepare("INSERT INTO site_configs VALUES ('publicR2Url',?,0)").bind(JSON.stringify({ url: "override.example.org" })).run();
  expect(await resolve()).toBe("https://override.example.org");
  await env.d1.prepare("UPDATE site_configs SET value='' WHERE key='publicR2Url'").run();
  expect(await resolve()).toBe(env.env.PUBLIC_R2_URL!);
});

test("private managed and custom legacy R2 URLs both get same-origin links and ACL checks", async () => {
  env.env.PUBLIC_R2_URL = "https://cdn.example.org";
  env.env.MANAGED_R2_ORIGIN = "https://pub-demo.r2.dev";
  await env.d1.prepare("INSERT INTO site_configs VALUES ('publicR2Url',?,0)").bind("https://older.example.org").run();
  const origins = [env.env.PUBLIC_R2_URL, env.env.MANAGED_R2_ORIGIN, "https://older.example.org"];
  for (const [i, base] of origins.entries()) {
    const key = `uploads/image${i}.png`;
    await env.storage.put(key, new Uint8Array([1, 2, 3]));
    const post = await env.createPost({ slug: "photo-" + i, image: base + "/" + key });
    const result = await env.requestJson("/api/posts/" + post.slug);
    expect(result.status).toBe(200);
    expect(JSON.stringify(result.data)).not.toContain(base);
    const url = result.data.data.image;
    expect(url).toStartWith("/api/blob/" + key + "?expires=");
    expect((await env.request(url)).status).toBe(200);
    expect((await env.request(url, { headers: { "Sec-Fetch-Site": "cross-site" } })).status).toBe(403);
  }
  const guestConfig = JSON.stringify((await env.requestJson("/api/config/site")).data);
  for (const base of origins) expect(guestConfig).not.toContain(base);
});

test("published absolute media links keep working after a pasted signature expires", async () => {
  env.env.PUBLIC_R2_URL = "";
  env.env.ALLOWED_ORIGINS = "https://blog.example.org, https://old.example.org";
  const key = "uploads/海 #1?.webp";
  const path = (await signedMediaUrl(key, env.env)).split("?")[0];
  const old = "?expires=1&signature=" + "a".repeat(64);
  const external = "https://outside.example.org" + path + old;
  const other = "https://blog.example.org/article?next=" + path + old;
  const post = await env.createPost({
    image: "http://localhost" + path + old,
    content: `![one](https://blog.example.org${path}${old}) ![two](https://old.example.org${path.replace("/api/", "/api/upload/")}) ![remote](${external}) [link](${other})`,
  });
  await env.storage.put(key, new Uint8Array([1, 2, 3]));
  const { data } = (await env.requestJson("/api/posts/" + post.slug)).data;
  expect(data.image).toStartWith(path + "?expires=");
  expect(await verifyMediaSignature(key, new URL(data.image, "http://localhost"), env.env)).toBe(true);
  expect(data.content).toBe(`![one](${data.image}) ![two](${data.image}) ![remote](${external}) [link](${other})`);
  expect((await env.request(data.image)).status).toBe(200);
});

test("pasted comment images store local paths, preserve external URLs and retain album permissions", async () => {
  env.env.PUBLIC_R2_URL = "";
  env.env.ALLOWED_ORIGINS = "https://blog.example.org";
  const post = await env.createPost({ image: "/api/blob/public.webp" });
  await env.createAlbum({ permissionType: "login_required", photos: [{ url: "/api/blob/private.webp" }] });
  for (const key of ["public.webp", "private.webp"]) await env.storage.put(key, new Uint8Array([1]));
  const old = "?expires=1&signature=" + "b".repeat(64);
  const external = "https://outside.example.org/api/blob/external.webp" + old;
  const images = ["https://blog.example.org/api/blob/public.webp" + old,
    "https://blog.example.org/api/upload/blob/private.webp" + old, external];
  const thread = "/api/discussions/post:" + post.id;
  const saved = await env.requestJson(thread, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Reader", content: "Pictures", images }),
  });
  expect(saved.status).toBe(201);
  const row = await env.d1.prepare("SELECT images FROM discussion_comments WHERE id=?").bind(saved.data.id).first();
  expect(JSON.parse(String(row?.images))).toEqual(["/api/blob/public.webp", "/api/blob/private.webp", external]);
  const [visible, restricted, remote] = (await env.requestJson(thread)).data.data[0].images;
  expect(remote).toBe(external);
  expect((await env.request(visible)).status).toBe(200);
  expect((await env.request(restricted)).status).toBe(401);
  const user = await env.createUser();
  expect((await env.request(restricted, { headers: { Cookie: user.cookie } })).status).toBe(200);
});

test("server faults return a safe message without database values", async () => {
  await env.d1.prepare("DROP TABLE albums").run();
  const result = await env.requestJson("/api/albums");
  expect(result.status).toBe(500);
  expect(result.data.error).toBe("Failed to fetch albums");
});
