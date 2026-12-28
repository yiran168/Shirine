import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { TestEnvironment } from "../helpers/test-env";
import { createWorkspaceRequest } from "../../client/src/services/workspace";
import { createMediaApi } from "../../client/src/services/media";
import { createStorageChoices } from "../../client/src/services/storage";
import { uploadFile } from "../../client/src/services/api";
import { createWritingApi, validDocument } from "../../client/src/services/writing";
import { postFormFrom } from "../../client/src/utils/post-review";
import { emptyMoment, momentFormFrom, splitMedia } from "../../client/src/utils/moment-form";
import { createContentListReader } from "../../client/src/utils/admin-content-list";
import type { MomentDocument, PostDocument } from "../../shared/writing";

let env: TestEnvironment;
beforeEach(() => { env = new TestEnvironment(); });
afterEach(() => env.close());

test("the browser client and Worker agree on stable IDs, edit tokens, actor checks and minimal receipts", async () => {
  const owner = await env.createSuperadmin();
  const other = await env.createUser();
  env.d1.sqlite.query("UPDATE users SET role='admin',workspace_access='manage' WHERE id=?").run(other.id);
  let cookie = owner.cookie;
  const seen: { path: string; actor: string | null; cache?: string; credentials?: string }[] = [];
  const transport = spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    const { pathname, search } = new URL(String(url), "http://localhost");
    const path = pathname + search;
    const headers = new Headers(init?.headers);
    seen.push({ path, actor: headers.get("X-Shirine-Reader"), cache:init?.cache, credentials:init?.credentials });
    headers.set("Cookie", cookie);
    return env.request(path, { ...init, headers });
  });
  try {
    const request = createWorkspaceRequest(owner.id);
    const api = createWritingApi(request);
    const { signal } = new AbortController();
    const page = { kind:"post", id:1 } as const;
    const post = await api.save("posts", 0, { slug:"record", title:"Record", content:"One", tags:["A"], category:"Essay" });
    expect(post.data).toEqual({ id:1, slug:"record" });
    const result = await api.document(page, signal);
    expect(result.ok).toBe(true);
    if (!result.ok || result.data.kind !== "post") throw new Error("Expected a post");
    expect(postFormFrom(result.data)).toMatchObject({ slug:"record", content:"One", title:"Record", tags:"A" });
    expect(await api.suggestions("post", signal)).toEqual({ categories:["Essay"], tags:["A"] });
    const edit = { content:"Two", editToken:result.data.editToken };
    expect((await api.save("posts", 1, edit)).data).toEqual({ id:1, slug:"record" });
    expect((await api.save("posts", 1, edit)).httpStatus).toBe(409);
    const reader = createContentListReader(api.list);
    let entries: unknown = null;
    await reader.read("posts", rows => entries = rows, 1);
    expect(entries).toMatchObject([{ id:1, title:"Record" }]);
    expect(seen.map(row => row.path)).toEqual([
      "/api/posts?result=receipt", "/api/admin/editor/document/post/1", "/api/admin/editor/labels/post",
      "/api/posts/1?result=receipt", "/api/posts/1?result=receipt", "/api/admin/writing/posts?item=1",
    ]);
    const images = ["/spring.webp", { src:"/summer.webp", alt:"Water" }];
    const videos = [{ url:"https://youtu.be/abcdefghijk", after:1, cover:"/watch.webp", title:"Next" }];
    const note = await api.save("moments", 0, { content:"Trip", images, videos, mood:"" });
    expect(note.data).toEqual({ id:1 });
    const loaded = await api.document({ kind:"moment", id:1 }, signal);
    if (!loaded.ok || loaded.data.kind !== "moment") throw new Error("Expected a moment");
    const form = momentFormFrom(loaded.data);
    expect(form.media.map(item => item.kind)).toEqual(["photo", "video", "photo"]);
    expect(form.mood).toBe("");
    expect(emptyMoment().mood).toBe("✨");
    expect(splitMedia(form.media)).toEqual({ valid:true, photos:loaded.data.images, videos:loaded.data.videos });

    // Both users have management rights. The new account still must not
    // inherit a tab, its draft, or the right to confirm an old edit.
    cookie = other.cookie;
    expect(await api.document(page, signal)).toEqual({ ok:false, reason:"accessChanged" });
    expect(await api.suggestions("post", signal)).toBeNull();
    await reader.read("posts", rows => entries = rows);
    expect(entries).toBeNull();
    expect((await api.save("posts", 1, { content:"Unexpected" })).httpStatus).toBe(409);
    expect((await request("/admin/editor/draft/1")).httpStatus).toBe(409);
    for (const path of ["/admin/editions/schedule", "/admin/editions/backup?kind=moment", "/storage", "/upload?storage=r2"]) {
      const list = await request(path);
      expect(list.httpStatus).toBe(409);
      expect(list.code).toBe("ACCESS_CHANGED");
      expect(list.data).toBeUndefined();
    }
    for (const [path, method] of [
      ["check", "POST"], ["schedule", "PUT"], ["trash/restore", "POST"],
      ["backup/preview", "POST"], ["backup/restore", "POST"], ["series", "PUT"],
    ]) {
      const result = await request("/admin/editions/" + path, { method, body: "{}" });
      expect(result.httpStatus).toBe(409);
      expect(result.code).toBe("ACCESS_CHANGED");
    }
    expect((await api.remove("moments", 1)).httpStatus).toBe(409);
    expect(env.d1.sqlite.query("SELECT content FROM posts WHERE id=1").get()).toEqual({content:"Two"});
    expect(seen.every(row => row.actor === String(owner.id) && row.cache === "no-store" && row.credentials === "include")).toBe(true);
  } finally { transport.mockRestore(); }
});

test("a stale media panel cannot upload, replace, rename or delete files in another active session", async () => {
  const owner = await env.createSuperadmin();
  const other = await env.createUser();
  env.d1.sqlite.query("UPDATE users SET role='admin',workspace_access='manage' WHERE id=?").run(other.id);
  const request = createWorkspaceRequest(owner.id);
  const media = createMediaApi(request);
  const storage = createStorageChoices(request);
  const signal = new AbortController().signal;
  const key = "uploads/existing.png";
  await env.storage.put(key, new Uint8Array([1, 2, 3]));
  const transport = spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    const { pathname, search } = new URL(String(url), "http://localhost");
    const headers = new Headers(init?.headers);
    headers.set("Cookie", other.cookie);
    return env.request(pathname + search, { ...init, headers });
  });
  try {
    const checks = [
      media.list(undefined, signal, "r2"), media.usage("r2", [key], signal), media.presetNames(signal),
      media.rename(key, false, "New", ""), media.replacements(key, 1, signal), media.references(key, signal),
      media.delete(key), request("/storage", { method: "PUT", headers: { "x-shirine-reader": String(other.id) }, body: "{}" }),
      request("/storage/r2/test", { method: "POST", body: "{}" }),
    ];
    for (const suffix of ["", "/session/0", "/session/finish"])
      checks.push(request("/upload/resume" + suffix, { method: "POST", body: "{}" }));
    for (const result of await Promise.all(checks)) {
      expect(result).toMatchObject({ success: false, code: "ACCESS_CHANGED", httpStatus: 409 });
    }
    const attachment = new File([new Uint8Array([73,68,51])], "test.mp3", { type: "audio/mpeg" });
    const reader = { actor: owner.id };
    expect(await uploadFile(attachment, "r2", undefined, reader)).toMatchObject({ success: false, code: "ACCESS_CHANGED" });
    expect(await uploadFile(attachment, "r2", { original: key, references: [] }, reader))
      .toMatchObject({ success: false, code: "ACCESS_CHANGED" });
    expect(await storage.loadStorageChoices()).toBeNull();
    await expect(storage.requireUploadStorage("r2")).rejects.toThrow();
    expect((await env.storage.list()).objects.map(row => row.key)).toEqual([key]);
    expect((await createStorageChoices(createWorkspaceRequest(other.id)).requireUploadStorage("r2"))).toBe("r2");
  } finally { transport.mockRestore(); }
});

test("different dashboards cannot share a bucket snapshot or overwrite a refreshed selection with a late reply", async () => {
  const left = createStorageChoices(createWorkspaceRequest(17));
  const right = createStorageChoices(createWorkspaceRequest(42));
  const delayed = Promise.withResolvers<Response>();
  const seen: string[] = [];
  const ok = (id: string) => Response.json({ success: true, data: {
    r2Available: true, defaultId: id, channels: [{ id, name: id, enabled: true, hasCredentials: true }],
  } });
  const transport = spyOn(globalThis, "fetch").mockImplementation(async (_, init) => {
    const actor = new Headers(init?.headers).get("X-Shirine-Reader")!;
    seen.push(actor);
    return seen.length === 1 ? delayed.promise : ok("bucket-" + actor);
  });
  try {
    const first = left.loadStorageChoices();
    expect(left.loadStorageChoices()).toBe(first);
    expect((await right.loadStorageChoices())?.defaultId).toBe("bucket-42");
    expect((await left.loadStorageChoices(true))?.defaultId).toBe("bucket-17");
    delayed.resolve(ok("old-bucket"));
    expect(await first).toBeNull();
    expect(await left.requireUploadStorage("bucket-17")).toBe("bucket-17");
    await expect(right.requireUploadStorage("bucket-17")).rejects.toThrow();
    await expect(left.requireUploadStorage("old-bucket")).rejects.toThrow();
    expect(seen).toEqual(["17", "42", "17"]);
  } finally { transport.mockRestore(); }
});

test("the client never opens a public card, a broken revision, or a different document as a fresh form", async () => {
  const base = { id:3, content:"Plain", category:"", tags:[], pinned:false, draft:false, editToken:"A".repeat(43) };
  const post: PostDocument = {
    ...base, kind:"post", description:"", slug:"entry", image:"", title:"Day", coverFocus:"", passwordHint:"",
    hideHomeContent:true, requiresPassword:false, permissionType:"public", requiredPoints:0,
  };
  const moment: MomentDocument = { ...base, kind:"moment", images:[], videos:[], location:"", mood:"" };
  expect(validDocument(post, post)).toBe(true);
  expect(postFormFrom(post).category).toBe("");
  expect(validDocument(moment, moment)).toBe(true);
  expect(validDocument(moment, post)).toBe(false);
  for (const partial of [{ id:4 }, { password:"do-not-use" }, { editToken:"" }, { tags:["x","x"] }, { content:null },
      { requiredPoints:-1 }, { draft:1 }, { permissionType:"unknown" }, { passwordHint:undefined }]) {
    expect(validDocument({ ...post, ...partial } as PostDocument, post)).toBe(false);
  }
  for (const partial of [{ images:[{}] }, { videos:[{ url:"https://youtu.be/abcdefghijk", after:1 }] }, { videos:{} }]) {
    expect(validDocument({ ...moment, ...partial } as MomentDocument, moment)).toBe(false);
  }
  const api = createWritingApi(createWorkspaceRequest(7));
  const controller = new AbortController();
  const pending = Promise.withResolvers<Response>();
  const transport = spyOn(globalThis, "fetch").mockImplementation(() => pending.promise);
  try {
    const result = api.document(post, controller.signal);
    controller.abort();
    pending.resolve(Response.json({ success:true, data:post }));
    expect((await result).ok).toBe(false);
    transport.mockImplementation(async () => Response.json({ success:true, data:{ id:2, slug:"unrelated" } }));
    expect((await api.save("posts",3,{content:"Draft"})).success).toBe(false);
    transport.mockImplementation(async () => Response.json({success:false,code:"INVALID_ATTACHMENTS"},{status:422}));
    expect(await api.document(moment, new AbortController().signal)).toEqual({ok:false,reason:"attachmentFailure"});
  } finally { transport.mockRestore(); }
});
