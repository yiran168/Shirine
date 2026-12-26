import { afterEach, beforeEach, expect, test } from "bun:test";
import { albumEndpoint } from "../../client/src/services/api";
import { privatePostSummary } from "../../client/src/utils/post-encryption";
import { albumCover, canShowCover, hasProtectedCover, nextAccessStep } from "../../client/src/utils/cover-visibility";
import { signedMediaUrl } from "../../server/src/core/media-access";
import { TestEnvironment } from "../helpers/test-env";

let env: TestEnvironment;
beforeEach(() => { env = new TestEnvironment(); });
afterEach(() => env.close());

test("a combined preview explains each step in the order the reader can complete it", () => {
  for (const permissionType of ["login_required", "points_required"]) {
    const guest = { permissionType, lockReason: "password_required", requiredPoints: 6 };
    expect(nextAccessStep(guest)).toBe("login_required");
    expect(privatePostSummary(guest, "zh_CN", "密码")).toBe("请先登录，再继续阅读文章。");
    expect(privatePostSummary(guest, "en", "password")).toBe("Sign in to continue reading this post.");
    const reader = { ...guest, isAuthenticated: true };
    expect(nextAccessStep(reader)).toBe("password_required");
    expect(privatePostSummary(reader, "zh_CN", "密码")).toBe("密码");
    const granted = { ...reader, lockReason: "", isUnlocked: true };
    expect(privatePostSummary(granted, "zh_CN", "密码")).toBe("已解锁");
  }
  expect(privatePostSummary({ permissionType: "password" }, "en", "password")).toBe("password");
  expect(privatePostSummary({ permissionType: "points_required", isAuthenticated: true,
    lockReason: "points_required", requiredPoints: 6 }, "zh_CN", "密码")).toBe("需 6 积分解锁");
});

const key = "uploads/summer-private.webp";
const preview = "_shirine-preview/v1/summer-thumb.webp";
const cover = "/api/blob/" + key;
const photo = "/api/blob/uploads/additional-private.webp";
const secretNames = /summer-private|summer-thumb|additional-private/;
const headers = (Cookie = "") => ({ Cookie, "Content-Type": "application/json" });
async function prepare() {
  for (const k of [key, preview, "uploads/additional-private.webp"]) {
    await env.storage.put(k, new Uint8Array([12, 34, 56]));
  }
  env.d1.sqlite.query("INSERT INTO media_thumbnails(object_key,preview_key,byte_size) VALUES(?,?,?)").run(key, preview, 3);
}
async function views(id: number, cookie = "") {
  const opts = { headers: headers(cookie) };
  const list = await env.requestJson("/api/albums", opts);
  const detail = await env.requestJson("/api" + albumEndpoint(id), opts);
  expect(list.status).toBe(200);
  expect(detail.status).toBe(200);
  return { card: list.data.data.find((item: any) => item.id === id), detail: detail.data.data, entireDetail: detail.data };
}
function locked(view: Awaited<ReturnType<typeof views>>) {
  for (const item of [view.card, view.detail]) {
    expect(item).toMatchObject({ isUnlocked: false, cover: "", coverFocus: "", photoCount: 1 });
    expect(item.coverThumbnail).toBeUndefined();
  }
  expect(view.detail.photos).toEqual([]);
  expect(JSON.stringify(view)).not.toMatch(secretNames);
}
function visible(view: Awaited<ReturnType<typeof views>>) {
  for (const item of [view.card, view.detail]) {
    expect(item).toMatchObject({ isUnlocked: true, photoCount: 1 });
    expect(item.cover).toStartWith(cover + "?");
  }
  expect(view.card.coverThumbnail).toStartWith("/api/blob/" + preview + "?");
  expect(view.detail.photos).toHaveLength(1);
}
async function access(links: string[], allowed: boolean, cookie = "") {
  for (const url of links) {
    const read = await env.request(url, { headers: headers(cookie) });
    const refresh = await env.requestJson("/api/media/refresh?url=" + encodeURIComponent(url), {
      method: "POST", headers: { ...headers(cookie), "Sec-Fetch-Site": "same-origin" },
    });
    if (allowed) {
      expect(read.status).toBe(200);
      expect(refresh.status).toBe(200);
    } else {
      expect([401, 403]).toContain(read.status);
      expect([401, 403]).toContain(refresh.status);
      expect(JSON.stringify(refresh.data)).not.toMatch(secretNames);
    }
  }
}

test("login protects a first photo reused as the cover and revokes pre-existing links, even with a second public reference", async () => {
  await prepare();
  const { id } = await env.createAlbum({ cover, photos: [{ url: cover }] });
  await env.createAlbum({ cover, photos: [{ url: cover }] });
  const old = await views(id);
  visible(old);
  const links = [old.card.cover, old.card.coverThumbnail];
  await access(links, true);
  env.d1.sqlite.query("UPDATE albums SET permission_type='login_required', cover_focus='38% 52%' WHERE id=?").run(id);
  locked(await views(id));
  await access(links, false);
  const member = await env.createUser("registered");
  visible(await views(id, member.cookie));
  await access(links, true, member.cookie);
  await access(links, false);
});

test("points protect even a separate cover. A purchase belongs to one reader and grants all variants exactly once", async () => {
  await prepare();
  // A transaction id need not match the album id.
  await env.createAlbum({ slug: "another-album" });
  const { id } = await env.createAlbum({ cover, photos: [{ url: photo }], permissionType: "points_required", requiredPoints: 15 });
  const buyer = await env.createUser("buyer", "password-123", 55);
  const other = await env.createUser("other", "password-123", 55);
  const owner = await env.createSuperadmin();
  const admin = await views(id, owner.cookie);
  visible(admin);
  const links = [admin.card.cover, admin.card.coverThumbnail, admin.detail.photos[0].url];
  await access(links, true, owner.cookie);
  for (const cookie of ["", buyer.cookie]) {
    locked(await views(id, cookie));
    await access(links, false, cookie);
  }
  for (let i = 0; i < 2; i++) {
    const result = await env.requestJson("/api" + albumEndpoint(id, "/unlock"), { method: "POST", headers: headers(buyer.cookie) });
    expect(result.status).toBe(200);
    expect(result.data.isUnlocked).toBe(true);
    expect(result.data.cover).toStartWith(cover + "?");
    expect(result.data.photos).toHaveLength(1);
    visible(await views(id, buyer.cookie));
  }
  expect(env.d1.sqlite.query("SELECT points FROM users WHERE id=?").get(buyer.id)).toEqual({ points: 40 });
  await access(links, true, buyer.cookie);
  locked(await views(id, other.cookie));
  await access(links, false, other.cookie);
});

test("a password alone is insufficient when the album also requires points", async () => {
  await prepare();
  const { id } = await env.createAlbum({ cover, photos: [{ url: photo }], permissionType: "points_required", password: "local-password", requiredPoints: 10 });
  const member = await env.createUser("combination", "password-123", 50);
  const verify = await env.requestJson("/api" + albumEndpoint(id, "/password/verify"), {
    method: "POST", headers: headers(member.cookie), body: JSON.stringify({ password: "local-password" }),
  });
  expect(verify.data).toMatchObject({ isUnlocked: false, photos: [], lockReason: "points_required" });
  expect(JSON.stringify(verify.data)).not.toMatch(secretNames);
  const cookie = member.cookie + "; " + verify.headers.get("set-cookie")!.split(";")[0];
  const links = await Promise.all([key, preview].map(k => signedMediaUrl(k, env.env)));
  locked(await views(id, cookie));
  await access(links, false, cookie);
  const unlocked = await env.requestJson("/api" + albumEndpoint(id, "/unlock"), { method: "POST", headers: headers(cookie) });
  expect(unlocked.data.isUnlocked).toBe(true);
  visible(await views(id, cookie));
  await access(links, true, cookie);
  locked(await views(id, member.cookie));
  await access(links, false, member.cookie);
});

test("legacy responses and partially populated records never supply a restricted cover without a grant", () => {
  const old = { cover, coverThumbnail: preview, coverFocus: "42% 61%" };
  for (const state of [
    { permissionType: "login_required" }, { permissionType: "points_required" },
    { requiresPassword: true }, { protected: true }, { password: "set" }, { encrypted: 1 },
    { isUnlocked: false }, { isUnlocked: true, isLocked: true }, { isUnlocked: true, lockReason: "points_required" },
  ]) {
    expect(canShowCover(state)).toBe(false);
    expect(albumCover({ ...old, ...state })).toEqual({ cover: "", coverThumbnail: undefined, coverFocus: "" });
  }
  expect(hasProtectedCover({ image: cover, isUnlocked: true, permissionType: "points_required" })).toBe(true);
  expect(hasProtectedCover({ image: cover, isUnlocked: true, hasMemberContent: true })).toBe(true);
  expect(hasProtectedCover({ image: cover, isUnlocked: true, permissionType: "public" })).toBe(false);
  expect(albumCover(old)).toEqual(old);
  expect(albumCover({ ...old, isUnlocked: true, protected: true })).toEqual(old);
});

test("guest article feeds and details withhold protected cover links and focal positions", async () => {
  await prepare();
  const post = await env.createPost({ image: cover, permissionType: "login_required" });
  const member = await env.createUser("article-member");
  env.d1.sqlite.query("UPDATE posts SET cover_focus='30% 60%' WHERE id=?").run(post.id);
  for (const path of ["/api/posts", "/api/posts/slug/" + post.slug]) {
    const guest = await env.requestJson(path);
    expect(guest.status).toBe(200);
    expect(JSON.stringify(guest.data)).not.toMatch(secretNames);
    expect(JSON.stringify(guest.data)).not.toContain("30% 60%");
    const signedIn = await env.requestJson(path, { headers: headers(member.cookie) });
    expect(JSON.stringify(signedIn.data)).toContain("summer-private");
  }
});

test("a picture inside a members-only block cannot be used as a public preview", async () => {
  await prepare();
  const member = await env.createUser("member-block");
  const content = "Public\n\n::: login\n![portrait](/api/upload/blob/" + key + ")\n:::\nEnd";
  const post = await env.createPost({ image: cover, content });
  const links = await Promise.all([key, preview].map(k => signedMediaUrl(k, env.env)));
  for (const path of ["/api/posts?view=metadata", "/api/posts", "/api/posts/slug/" + post.slug]) {
    const guest = await env.requestJson(path);
    expect(guest.status).toBe(200);
    expect(JSON.stringify(guest.data)).not.toMatch(secretNames);
    const signedIn = await env.requestJson(path, { headers: headers(member.cookie) });
    expect(JSON.stringify(signedIn.data)).toContain("summer-private");
  }
  await access(links, false);
  await access(links, true, member.cookie);
  env.d1.sqlite.query("UPDATE posts SET image=? WHERE id=?").run("/images/ordinary-banner.webp", post.id);
  for (const view of ["", "?view=metadata"]) {
    expect((await env.requestJson("/api/posts" + view)).data.data[0].image).toBe("/images/ordinary-banner.webp");
  }
});

test("another album purchase never grants access through a matching transaction number", async () => {
  await prepare();
  const first = await env.createAlbum({ permissionType: "points_required", requiredPoints: 2 });
  const privateAlbum = await env.createAlbum({ cover, permissionType: "points_required", requiredPoints: 3, photos: [{url: photo}] });
  const reader = await env.createUser("different-purchase", "password-123", 20);
  const readerHeaders = headers(reader.cookie);
  const paid = await env.requestJson("/api" + albumEndpoint(first.id, "/unlock"), { method: "POST", headers: readerHeaders });
  expect(paid.data.isUnlocked).toBe(true);
  locked(await views(privateAlbum.id, reader.cookie));
  const links = await Promise.all([key, preview].map(k => signedMediaUrl(k, env.env)));
  await access(links, false, reader.cookie);
  const actual = await env.requestJson("/api" + albumEndpoint(privateAlbum.id, "/unlock"), { method: "POST", headers: readerHeaders });
  expect(actual.data.isUnlocked).toBe(true);
  await access(links, true, reader.cookie);
});

test("a paid article grants its own cover and thumbnail, never any other article's", async () => {
  await prepare();
  const first = await env.createPost({ image: photo, requiredPoints: 3, permissionType: "points_required" });
  const second = await env.createPost({ image: cover, requiredPoints: 4, permissionType: "points_required" });
  const reader = await env.createUser("article-buyer", "password-123", 20);
  const other = await env.createUser("article-other");
  const buy = (id: number) => env.requestJson("/api/posts/" + id + "/unlock?by=id", { method: "POST", headers: headers(reader.cookie) });
  const links = await Promise.all([key, preview].map(k => signedMediaUrl(k, env.env)));
  const purchased = await buy(second.id);
  expect(purchased.status).toBe(200);
  expect(purchased.data.image).toStartWith(cover + "?");
  await access(links, true, reader.cookie);
  await access(links, false, other.cookie);
  const firstLink = await signedMediaUrl(photo.slice("/api/blob/".length), env.env);
  await access([firstLink], false, reader.cookie);
  expect((await buy(first.id)).data.isUnlocked).toBe(true);
  await access([firstLink], true, reader.cookie);
  const records = (await env.requestJson("/api/posts?view=metadata", { headers: headers(reader.cookie) })).data.data;
  expect(records.every((p: any) => p.isPurchased && p.image)).toBe(true);
});

test("metadata and detail agree for mixed public and member images, code examples and legacy URLs", async () => {
  await prepare();
  const link = "![public](" + cover + ")";
  const member = "\n::: login\n![private](" + photo + ")\n:::";
  for (const [i, content] of [
    link + member,
    link + "\n::: login\n" + link + "\n:::",
    "```md\n::: login\n" + link + "\n:::\n```",
    link.replace("/blob/", "/upload/blob/") + member,
  ].entries()) {
    const post = await env.createPost({ image: cover, content, slug: "mixed-" + i });
    for (const path of ["/api/posts?view=metadata&window=1", "/api/posts", "/api/posts/slug/" + post.slug]) {
      const response = await env.requestJson(path);
      expect(response.status).toBe(200);
      const item = Array.isArray(response.data.data) ? response.data.data.find((p: any) => p.id === post.id) : response.data.data;
      expect(item.image).toStartWith(cover + "?");
      expect(item.coverSource).toBeUndefined();
      expect(JSON.stringify(item)).not.toContain("additional-private");
    }
  }
});

test("a public filename sharing the cover prefix never reveals a member image", async () => {
  const content = "![different](" + cover + ".backup)\n::: login\n![private](" + cover + ")\n:::";
  const post = await env.createPost({ image: cover, content });
  for (const path of ["/api/posts?view=metadata", "/api/posts", "/api/posts/slug/" + post.slug]) {
    const response = await env.requestJson(path);
    const data = response.data.data;
    expect((Array.isArray(data) ? data[0] : data).image).toBe("");
  }
});

test("a guest password grant cannot reveal a cover that occurs only in a member fragment", async () => {
  await prepare();
  const post = await env.createPost({ permissionType: "password", password: "test-private", image: cover,
    content: "Public\n::: login\n![private](" + cover + ")\n:::" });
  const verify = await env.requestJson("/api/posts/" + post.id + "/password/verify", {
    method: "POST", headers: headers(), body: JSON.stringify({password: "test-private"}),
  });
  expect(verify.status).toBe(200);
  expect(verify.data.isUnlocked).toBe(true);
  expect(JSON.stringify(verify.data)).not.toMatch(secretNames);
});


test("locked summaries cannot repeat media URLs or signatures hidden by the cover gate",async()=>{
  await prepare();
  const owner=await env.createSuperadmin();
  const description="Summer diary ![secret]("+cover+") and [shore]("+photo+")";
  const post=await env.createPost({image:cover,permissionType:"points_required",requiredPoints:4});
  env.d1.sqlite.query("UPDATE posts SET description=? WHERE id=?").run(description,post.id);
  const album=await env.createAlbum({cover,description,permissionType:"login_required",photos:[{url:photo}]});
  for(const path of ["/api/posts","/api/posts?view=metadata","/api/posts/slug/"+post.slug,
                     "/api/albums","/api"+albumEndpoint(album.id)]) {
    const guest=await env.requestJson(path);
    expect(guest.status).toBe(200);
    expect(JSON.stringify(guest.data)).not.toMatch(secretNames);
    expect(JSON.stringify(guest.data)).toContain("Summer diary");
    expect(JSON.stringify(guest.data)).not.toContain("signature=");
    const editing=await env.requestJson(path,{headers:headers(owner.cookie)});
    expect(JSON.stringify(editing.data)).toContain("shore");
    expect(JSON.stringify(editing.data)).toContain("additional-private");
  }
});

test("an ordinary article summary cannot re-expose a cover used only inside a login block",async()=>{
  await prepare();
  const post=await env.createPost({image:cover,content:"Visible\n::: login\n![secret]("+cover+")\n:::"});
  env.d1.sqlite.query("UPDATE posts SET description=? WHERE id=?").run("Summer diary "+cover,post.id);
  for(const path of ["/api/posts","/api/posts?view=metadata","/api/posts/slug/"+post.slug]) {
    const guest=await env.requestJson(path);
    expect(guest.status).toBe(200);
    expect(JSON.stringify(guest.data)).not.toMatch(secretNames);
    expect(JSON.stringify(guest.data)).toContain("Summer diary");
  }
});


test("moment details, subscriptions, discussion titles and direct media use the same member boundary",async()=>{
  await prepare();
  const admin=await env.createSuperadmin();
  const member=await env.createUser("moment-reader");
  const url="https://www.bilibili.com/video/BV1fK4y1s7Qf/";
  const content="At the shore\n::: login\nsecret diary ![photo]("+cover+")\n:::\nA breeze";
  const images=JSON.stringify([cover,"/images/clear.webp"]);
  env.d1.sqlite.query("INSERT INTO moments(content,images,video) VALUES(?,?,?)")
    .run(content,images,JSON.stringify([{url,after:2,title:"Walk",cover}]));
  env.d1.sqlite.exec("INSERT INTO discussion_threads(key,moment_id) VALUES('moment:1',1)");
  const guest=await env.requestJson("/api/moments/1");
  expect(guest.data.data).toMatchObject({hasMemberContent:true,images:[{src:"/images/clear.webp"}],videos:[{after:1,cover:""}]});
  for(const path of ["/api/moments?public=1","/api/moments/1","/api/moments?feed=1","/api/discussions/moment:1"]) {
    const r=await env.requestJson(path);
    expect(r.status).toBe(200);
    expect(JSON.stringify(r.data)).toContain("At the shore");
    expect(JSON.stringify(r.data)).not.toMatch(/secret diary|summer-private|summer-thumb|signature=/);
  }
  const read=await env.requestJson("/api/moments/1",{headers:headers(member.cookie)});
  expect(read.data.data.content).toContain("secret diary");
  expect(read.data.data.publicSummary).not.toMatch(/secret diary|summer-private/);
  expect(read.data.data.videos[0].after).toBe(2);
  expect(read.data.data.video.cover).toContain("summer-private");
  const editing=await env.requestJson("/api/moments",{headers:headers(admin.cookie)});
  expect(editing.data.data[0].content).toContain("::: login");
  const links=await Promise.all([key,preview].map(k=>signedMediaUrl(k,env.env)));
  await access(links,false);
  await access(links,true,member.cookie);
});
