import { afterEach, beforeEach, expect, test } from "bun:test";
import { albumEndpoint, postEndpoint } from "../../client/src/services/api";
import { positiveId } from "../../server/src/core/positive-id";
import { signedMediaUrl } from "../../server/src/core/media-access";
import { albumPath } from "../../client/src/utils/album-path";
import { sitemapUrls } from "../../client/src/utils/sitemap";
import { TestEnvironment } from "../helpers/test-env";

let env: TestEnvironment;
let headers: { Cookie: string; "Content-Type": string };
beforeEach(async () => {
  env = new TestEnvironment();
  headers = { Cookie: (await env.createSuperadmin()).cookie, "Content-Type": "application/json" };
});
afterEach(() => env.close());

function save(data: object, id?: number) {
  return env.requestJson("/api/albums" + (id ? "/" + id : ""), {
    method: id ? "PUT" : "POST", headers, body: JSON.stringify(data),
  });
}

test("unlisted albums keep a direct URL, tags, photos and comments without appearing in public lists", async () => {
  const inserted = await save({
    title: "Day trip", hidden: true, slug: "trip", tags: [" Daily ", "Daily", "旅行", ""],
    photos: ["https://example.com/trip.webp"], commentPolicy: "public",
  });
  expect(inserted.status).toBe(200);
  const id = inserted.data.data.id;
  const reader = await env.createUser("trip-reader", "local-password", 50);
  const listed = async (cookie = "") => (await env.requestJson("/api/albums", { headers: { Cookie: cookie } })).data.data;
  expect(await listed()).toEqual([]);
  expect(await listed(reader.cookie)).toEqual([]);
  const adminList = await listed(headers.Cookie);
  expect(adminList).toHaveLength(1);
  expect(adminList[0]).toMatchObject({ id, hidden: true, draft: false, tags: ["Daily", "旅行"], photoCount: 1 });
  const sitemap = sitemapUrls(new URL("https://example.test"), [], [], adminList);
  expect(sitemap.some(url => url.includes("/albums/"))).toBe(false);
  const direct = await env.request("/api/albums/trip");
  expect(direct.headers.get("X-Robots-Tag")).toBe("noindex");
  const { data } = await direct.json() as any;
  expect(data).toMatchObject({ id, isUnlocked: true, photoCount: 1, hidden: true, tags: ["Daily", "旅行"] });
  expect(data.photos).toHaveLength(1);
  expect((await env.requestJson("/api/discussions/album:" + id)).status).toBe(200);

  expect((await save({ title: "New name" }, id)).status).toBe(200);
  expect(await listed()).toEqual([]);
  expect((await save({ draft: true }, id)).status).toBe(200);
  expect((await env.requestJson("/api/albums/trip")).status).toBe(404);
  const draftComments = await env.requestJson("/api/discussions/album:" + id);
  expect(draftComments.status).toBe(403);
  expect(draftComments.data.data).toBeUndefined();
  expect((await env.requestJson("/api/albums/trip", { headers })).data.data.draft).toBe(true);
  expect((await save({ hidden: false, draft: false, tags: ["City"] }, id)).status).toBe(200);
  expect((await listed())[0]).toMatchObject({ hidden: false, draft: false, tags: ["City"], photoCount: 1 });
  expect((await env.request("/api/albums/trip")).headers.get("X-Robots-Tag")).toBeNull();
});

test("a shared numeric slug cannot redirect ID-based purchases, detail or password checks", async () => {
  const first = await env.createAlbum({ slug: "first", permissionType: "points_required", requiredPoints: 10, hidden: 1,
    photos: [{ url: "https://example.com/first.jpg" }] });
  const second = await env.createAlbum({ slug: String(first.id), permissionType: "points_required", requiredPoints: 40,
    photos: [{ url: "https://example.com/second.jpg" }] });
  const byId = "/api" + albumEndpoint(first.id);
  const bySlug = "/api" + albumEndpoint(String(first.id));
  expect((await env.requestJson(bySlug)).data.data.id).toBe(second.id);
  expect((await env.requestJson(byId, { headers })).data.data.id).toBe(first.id);
  expect((await env.requestJson(byId)).data.data.photos).toEqual([]);
  expect((await env.requestJson("/api/discussions/album:" + first.id)).status).not.toBe(200);
  const reader = await env.createUser("paying-reader", "local-password", 100);
  const auth = { Cookie: reader.cookie, "Content-Type": "application/json" };
  for (let i = 0; i < 2; i++) {
    const purchase = await env.requestJson("/api" + albumEndpoint(first.id, "/unlock"), { method: "POST", headers: auth, body: "{}" });
    expect(purchase.status).toBe(200);
    expect(purchase.data.photos[0].src).toBe("https://example.com/first.jpg");
  }
  expect((await env.requestJson("/api/user/profile", { headers: auth })).data.user.points).toBe(90);
  expect((await env.requestJson(bySlug, { headers: auth })).data.data.isUnlocked).toBe(false);
  expect((await env.requestJson(byId, { headers: auth })).data.data.isUnlocked).toBe(true);
  expect((await env.requestJson("/api/discussions/album:" + first.id, { headers: auth })).status).toBe(200);
  const secret = await env.createAlbum({ slug: "password-trip", password: "example-123", hidden: 1 });
  await env.createAlbum({ slug: String(secret.id), password: "different-123" });
  const verify = await env.requestJson("/api" + albumEndpoint(secret.id, "/password/verify"), {
    method: "POST", headers: auth, body: JSON.stringify({ password: "example-123" }),
  });
  expect(verify.status).toBe(200);
  expect(verify.data.isUnlocked).toBe(true);
  await env.createAlbum({ slug: "12345678" });
  expect((await env.requestJson("/api/albums/12345678?by=id")).status).toBe(404);
});

test("password expiry and rotation retain the same album purchase and never charge twice", async () => {
  const created = await save({
    title: "Combined", slug: "combined", permissionType: "points_required", requiredPoints: 10,
    password: "first", passwordHint: "one", photos: ["https://example.com/a.webp"],
  });
  expect(created.status).toBe(200);
  const id = created.data.data.id;
  const reader = await env.createUser("returning-reader", "local-password", 100);
  const auth = { Cookie: reader.cookie, "Content-Type": "application/json" };
  const detail = async (withGrant = auth) => (await env.requestJson("/api/albums/combined", { headers: withGrant })).data.data;
  async function verify(password: string) {
    const verified = await env.request("/api" + albumEndpoint(id, "/password/verify"), {
      method: "POST", headers: auth, body: JSON.stringify({ password }),
    });
    expect(verified.status).toBe(200);
    const grant = verified.headers.get("set-cookie")!.split(";")[0];
    return { ...auth, Cookie: reader.cookie + "; " + grant };
  }
  const buy = (withGrant: typeof auth) => env.requestJson("/api" + albumEndpoint(id, "/unlock"), {
    method: "POST", headers: withGrant, body: "{}",
  });
  const first = await verify("first");
  expect(await detail(first)).toMatchObject({ isPurchased: false, lockReason: "points_required", photos: [] });
  expect((await buy(first)).data.photos).toHaveLength(1);
  expect(await detail(first)).toMatchObject({ isPurchased: true, isUnlocked: true });
  const pending = { isPurchased: true, isUnlocked: false, requiresPassword: true, permissionType: "points_required" };
  expect(await detail()).toMatchObject({ ...pending, lockReason: "password_required", photos: [], photoCount: 1 });
  const list = (await env.requestJson("/api/albums", { headers: auth })).data.data;
  expect(list[0]).toMatchObject(pending);
  expect(list[0]).not.toHaveProperty("password");
  expect((await env.requestJson("/api/albums/combined")).data.data.isPurchased).toBe(false);
  expect((await save({ password: "second" }, id)).status).toBe(200);
  expect(await detail(first)).toMatchObject({ ...pending, photos: [] });
  const second = await verify("second");
  expect((await detail(second)).photos).toHaveLength(1);
  expect((await buy(second)).status).toBe(200);
  expect((await save({ password: "" }, id)).status).toBe(200);
  expect(await detail()).toMatchObject({ isUnlocked: true, isPurchased: true, requiresPassword: false });
  expect((await detail()).passwordHint).toBeUndefined();
  expect((await env.requestJson("/api/user/profile", { headers: auth })).data.user.points).toBe(90);
});

test("admin actions require exact positive IDs and public links use stable paths", async () => {
  const album = await save({ title: "Untitled", photos: ["https://example.com/one.jpg"] });
  const id = album.data.data.id;
  expect(albumPath({ id, slug: null })).toBe(`/albums/id/${id}/`);
  expect(albumPath({ id: String(id), dbId: id, slug: null })).toBe(`/albums/id/${id}/`);
  expect(albumPath({ id: 9, slug: String(id) })).toBe(`/albums/${id}/`);
  expect(albumPath({ id: 9, slug: "相册 1" })).toBe("/albums/" + encodeURIComponent("相册 1") + "/");
  expect(albumPath({ id: 9, slug: "wrong/path" })).toBe("/albums/id/9/");
  for (const method of ["DELETE", "PUT"]) {
    expect((await env.requestJson(`/api/albums/${id}-suffix`, { method, headers })).status).toBe(400);
  }
  expect((await save({ draft: "false" }, id)).status).toBe(400);
  for (const invalid of [{ password: "a".repeat(129) }, { permissionType: "unknown" }, { password: 123 }]) {
    expect((await save({ title: "Invalid", ...invalid })).status).toBe(400);
    expect((await save(invalid, id)).status).toBe(400);
  }
  expect((await save({ title: "Incorrect", hidden: "false" })).status).toBe(400);
  expect((await env.requestJson("/api/albums/" + id)).data.data.photoCount).toBe(1);
});

test("the public post route prefers numeric slugs but ID-based editing still loads the intended post", async () => {
  const first = await env.createPost({ slug: "first-post", content: "first" });
  const second = await env.createPost({ slug: String(first.id), content: "second" });
  expect((await env.requestJson("/api/posts/slug/" + first.id)).data.data.id).toBe(second.id);
  expect((await env.requestJson("/api/posts/" + first.id, { headers })).data.data.id).toBe(first.id);
  expect((await env.requestJson("/api/posts/slug/" + second.id)).data.data.id).toBe(second.id);
});

test("a stale post ID cannot spend points on a different post with that numeric slug", async () => {
  const first = await env.createPost({ slug: "before" });
  const second = await env.createPost({ slug: String(first.id), permissionType: "points_required", requiredPoints: 10 });
  const reader = await env.createUser("reader-collision", "sample-password", 100);
  const auth = { Cookie: reader.cookie, "Content-Type": "application/json" };
  expect((await env.requestJson("/api" + postEndpoint(second.slug))).data.data.id).toBe(second.id);
  expect((await env.requestJson("/api" + postEndpoint(first.id))).data.data.id).toBe(first.id);
  expect((await env.requestJson("/api/posts/" + first.id, { method: "DELETE", headers })).status).toBe(200);
  for (const action of ["", "/unlock", "/password/verify"] as const) {
    const options = action ? { headers: auth, method: "POST", body: "{}" } : { headers: auth };
    expect((await env.requestJson("/api" + postEndpoint(first.id, action), options)).status).toBe(404);
  }
  expect((await env.requestJson("/api/user/profile", { headers: auth })).data.user.points).toBe(100);
  expect((await env.requestJson("/api" + postEndpoint(second.id, "/unlock"), { method: "POST", headers: auth, body: "{}" })).status).toBe(200);
  expect((await env.requestJson("/api/user/profile", { headers: auth })).data.user.points).toBe(90);
});

test("admin content and account writes reject partial IDs before applying changes", async () => {
  const reader = await env.createUser("untouched", "local-password", 50);
  const post = await env.createPost({ slug: "before" });
  for (const id of ["", "0", "-1", "1.5", "1abc", "1e2", "03", " 3", "9007199254740992"]) {
    expect(positiveId(id)).toBeNull();
  }
  expect(positiveId("42")).toBe(42);
  for (const path of ["posts/" + post.id, "albums/1", "moments/1", "friends/1", "admin/users/" + reader.id]) {
    for (const method of ["PUT", "DELETE"]) {
      const suffix = method === "PUT" && path.startsWith("admin/") ? "/points" : "";
      const res = await env.requestJson("/api/" + path + "-suffix" + suffix, {
        method, headers, body: JSON.stringify({ title: "changed", delta: 50 }),
      });
      expect(res.status).toBe(400);
    }
  }
  for (const suffix of ["role", "status"]) {
    const res = await env.requestJson(`/api/admin/users/${reader.id}-suffix/${suffix}`, {
      method: "PUT", headers, body: JSON.stringify({ role: "admin", status: "banned" }),
    });
    expect(res.status).toBe(400);
  }
  expect((await env.requestJson("/api/posts/" + post.id)).data.data.title).toEqual(post.title);
  expect((await env.requestJson("/api/user/profile", { headers: { Cookie: reader.cookie } })).data.user.points).toBe(50);
});

test("changing a published album to a draft revokes existing signed photo and cover links", async () => {
  const file = "uploads/draft-photo.webp";
  const cover = "uploads/draft-cover.webp";
  for (const key of [file, cover]) await env.storage.put(key, new Uint8Array([42]));
  const inserted = await save({ title: "Holiday", slug: "holiday", cover: "/api/blob/" + cover, photos: ["/api/blob/" + file] });
  const id = inserted.data.data.id;
  const urls = await Promise.all([file, cover].map(key => signedMediaUrl(key, env.env)));
  const reader = await env.createUser("reader-draft", "local-password", 50);
  for (const url of urls) expect((await env.request(url)).status).toBe(200);
  expect((await save({ draft: true }, id)).status).toBe(200);
  // Anonymous photo access requires login. Draft covers lose their public reference.
  for (const [index, url] of urls.entries()) {
    expect((await env.request(url)).status).toBe(index === 0 ? 401 : 403);
    expect((await env.request(url, { headers: { Cookie: reader.cookie } })).status).toBe(403);
    expect((await env.request(url, { headers })).status).toBe(200);
  }
  expect((await save({ draft: false }, id)).status).toBe(200);
  for (const url of urls) expect((await env.request(url)).status).toBe(200);
});

test("conflicts preserve existing gallery contents and password unlocks retain photo metadata", async () => {
  const photo = { url: "https://example.com/one.webp", title: "Mountain", tags: ["旅行", "日常"] };
  const inserted = await save({ title: "Hike", slug: "hike", photos: [photo], password: "qa-pass" });
  const id = inserted.data.data.id;
  expect((await save({ title: "Other", slug: "hike" })).status).toBe(409);
  expect((await save({ title: "Wrong", photos: [photo, photo] }, id)).status).toBe(409);
  const unlock = await env.requestJson("/api" + albumEndpoint(id, "/password/verify"), {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: "qa-pass" }),
  });
  expect(unlock.data.photos).toHaveLength(1);
  expect(unlock.data.photos[0]).toMatchObject(photo);
  const admin = await env.requestJson("/api/albums/hike", { headers });
  expect(admin.data.data.title).toBe("Hike");
  expect(admin.data.data.photos).toEqual(unlock.data.photos);
});
