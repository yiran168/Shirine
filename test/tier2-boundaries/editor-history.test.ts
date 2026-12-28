import { afterEach, beforeEach, expect, test } from "bun:test";
import { TestEnvironment } from "../helpers/test-env";

let env: TestEnvironment;
let admin: string;
let reader: string;
let post: number;
beforeEach(async () => {
  env = new TestEnvironment();
  env.d1.sqlite.exec("PRAGMA foreign_keys=ON");
  admin = (await env.createSuperadmin()).cookie;
  reader = (await env.createUser("editor-test")).cookie;
  post = (await env.createPost({ title: "Original", content: "Old version", password: "private-value", encrypted: 1 })).id;
});
afterEach(() => env.close());
const api = (path: string, method = "GET", body?: unknown, Cookie = admin) => env.requestJson("/api/" + path, {
  method, headers: { Cookie, "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body),
});
const path = () => "admin/editor/history/" + post;
const save = (body: unknown) => api("posts/" + post, "PUT", body);
const view = () => api("posts/" + post);

test("moments reject stale saves, duplicate bodies and invalid fields without replacing images or leaking draft data", async () => {
  const body = { content: "first", images: [{ src: "/photo.webp", alt: "树" }], tags: [" 路上 ", "路上", 7, "", "🌸"] };
  const first = await api("moments", "POST", { ...body, commentPolicy: "login_required" });
  expect(first.status).toBe(200);
  const id = first.data.moment.id;
  const url = "moments/" + id;
  expect((await api("moments", "POST", body)).status).toBe(409);
  expect((await api("moments", "POST", { content: "new", mood: {} })).status).toBe(400);
  expect((await api(url, "PUT", { location: null })).status).toBe(400);
  for (const fields of [{ draft: "false" }, { pinned: [] }, { tags: {} }, { images: "broken" },
    { images: false }, { images: [{}] }, { photos: ["a", null] }, { photos: [{ src: "url", alt: [] }] },
    { images: null }, { images: [], photos: false }, { video: null, videos: [] }, { videos: null }]) {
    expect((await api(url, "PUT", fields)).status).toBe(400);
    expect((await api("moments", "POST", { content: "rejected", ...fields })).status).toBe(400);
  }
  const other = await api("moments", "POST", { content: "second", draft: true });
  expect(other.status).toBe(200);
  expect((await api(url, "PUT", { content: "second" })).status).toBe(409);

  const publicRows = (await api("moments", "GET", undefined, "")).data.data;
  expect(publicRows).toHaveLength(1);
  expect(publicRows[0].editToken).toBeUndefined();
  expect(publicRows[0].tags).toEqual(["路上", "🌸"]);
  const { editToken } = (await api("moments")).data.data.find((m: { id: number }) => m.id === id);
  const results = await Promise.all(["a", "b"].map(content => api(url, "PUT", { content, editToken })));
  expect(results.map(r => r.status).sort()).toEqual([200, 409]);
  expect((await api(url, "PUT", { editToken, draft: true })).data.code).toBe("MOMENT_CONFLICT");
  expect((await api("moments", "GET", undefined, reader)).data.data[0].images).toEqual(body.images);
  env.d1.sqlite.exec("UPDATE moments SET tags='{}'");
  expect((await api("moments")).data.data[0].tags).toEqual([]);
});

test("two uses of one moment image keep their captions through draft and publication", async () => {
  const slot = "admin/editor/draft/moment-new";
  const photos = ["/lake.webp", "/lake.webp"];
  const captions = ["春天的湖", "秋天的湖"];
  const document = { content: "same picture", photos, captions };
  const draft = await api(slot, "PUT", { version: "", document });
  expect(draft.status).toBe(200);
  for (const value of [{ captions: [] }, { captions: [1, 2] }, { photos: ["one", ""] }]) {
    expect((await api(slot, "PUT", { document: { ...document, ...value }, version: draft.data.version })).status).toBe(400);
  }
  expect((await api(slot)).data.draft.document).toEqual(document);
  const pairs = photos.map((src, i) => ({ src, alt: captions[i] }));
  const published = await api("moments", "POST", { content: document.content, photos: JSON.stringify(pairs) });
  expect(published.status).toBe(200);
  expect((await api("moments", "GET", undefined, "")).data.data[0].images).toEqual(pairs);
  expect((await api("moments/" + published.data.moment.id, "PUT", { images: pairs.reverse() })).status).toBe(200);
  expect((await api("moments", "GET", undefined, "")).data.data[0].images).toEqual(pairs);
});

test("draft and historical media are referenced for deletion checks but not public, even with a valid temporary signature", async () => {
  const key = "writing/preview.webp";
  const url = "/api/blob/" + key;
  const file = new Uint8Array([82, 73, 70, 70, 0, 0, 0, 0, 87, 69, 66, 80]);
  await env.storage.put(key, file, { httpMetadata: { contentType: "image/webp" } });
  const ref = "upload/references?key=" + encodeURIComponent(key);
  const draft = await api("admin/editor/draft/moment-new", "PUT", {
    document: { content: "secret placeholder", photos: [url] }, version: "",
  });
  expect(draft.status).toBe(200);
  const report = (await api(ref)).data.report;
  expect(report.examples.map((row: { kind: string }) => row.kind)).toEqual(["editorDraft"]);
  expect(JSON.stringify(report)).not.toContain("secret placeholder");
  expect((await env.requestMedia(url)).status).toBe(403);
  expect((await env.request(url, { headers: { Cookie: admin } })).status).toBe(200);
  expect((await save({ content: "![图](" + url + ")", tags: ["one","one"," two ",""] })).status).toBe(200);
  expect((await view()).data.post.tags).toEqual(["one","two"]);
  expect((await save({ content: "Updated without the image" })).status).toBe(200);
  expect((await api(ref)).data.report.count).toBe(2);
  env.d1.sqlite.exec("UPDATE editor_drafts SET updated_at=1");
  const remaining = (await api(ref)).data.report;
  expect(remaining.count).toBe(1);
  expect(remaining.examples[0].kind).toBe("revision");
  expect((await env.requestMedia(url, { headers: { Cookie: reader } })).status).toBe(403);
});

test("tag operations from the list preserve concurrent edits and reject stale metadata", async () => {
  expect((await save({ tags: ["journal", "photos"] })).status).toBe(200);
  const list = (await api("posts?view=metadata")).data.data;
  const { tags: previousTags, content } = list.find((row: { id: number }) => row.id === post);
  expect(content).toBe("");
  expect(previousTags).toEqual(["journal", "photos"]);
  expect((await save({ content: "Another window edited the body" })).status).toBe(200);
  expect((await save({ previousTags, tags: ["notes", "photos"] })).status).toBe(200);
  const stale = await save({ previousTags, tags: ["journal"] });
  expect(stale.status).toBe(409);
  expect(stale.data.code).toBe("POST_CONFLICT");
  expect((await save({ previousTags: {}, tags: [] })).status).toBe(400);
  expect((await save({ previousTags: ["notes", 7], tags: [] })).status).toBe(400);
  expect((await save({ previousTags })).status).toBe(400);
  expect((await view()).data.post).toMatchObject({
    tags: ["notes", "photos"], content: "Another window edited the body", requiresPassword: true,
  });
  expect((await api(path())).data.versions).toHaveLength(3);
});

test("editing creates bounded admin-only revisions without credentials or a change to access policy", async () => {
  const { data } = await view();
  expect(data.post.editToken).toBeTruthy();
  const first = await save({ content: "v2", editToken: data.post.editToken, tags: ["A", "B"] });
  expect(first.status).toBe(200);
  expect((await save({ content: "would overwrite", editToken: data.post.editToken })).status).toBe(409);
  expect((await view()).data.post.content).toBe("v2");
  await save({ pinned: 1 });
  await save({ content: "v2" });
  const revisions = (await api(path())).data.versions;
  expect(revisions).toHaveLength(1);
  const detail = path() + "/" + revisions[0].id;
  const version = await api(detail);
  expect(version.data.document.content).toBe("Old version");
  expect(JSON.stringify(version.data)).not.toContain("private-value");
  for (const c of ["", reader]) {
    expect([401, 403]).toContain((await api(path(), "GET", undefined, c)).status);
    expect([401, 403]).toContain((await api(detail, "GET", undefined, c)).status);
    expect((await api("posts/" + post, "GET", undefined, c)).data.post.editToken).toBeUndefined();
  }
  const another = (await env.createPost()).id;
  expect((await api("admin/editor/history/" + another + "/" + revisions[0].id)).status).toBe(404);
  for (let i = 0; i < 11; i++) {
    expect((await save({ content: "change " + i })).status).toBe(200);
  }
  expect((await api(path())).data.versions).toHaveLength(10);
  expect((await api(detail)).status).toBe(404);
  expect((await view()).data.post.requiresPassword).toBe(true);
  expect((await api("posts/" + post, "DELETE")).status).toBe(200);
  expect((await api(path())).data.versions).toHaveLength(0);
});

test("two writers cannot silently overwrite the same revision and failed saves leave no history", async () => {
  const { editToken } = (await view()).data.post;
  const results = await Promise.all([save({ content: "a", editToken }), save({ content: "b", editToken })]);
  expect(results.map(r => r.status).sort()).toEqual([200, 409]);
  const other = await env.createPost();
  expect((await save({ content: "fail", slug: other.slug })).status).toBe(409);
  expect((await api(path())).data.versions).toHaveLength(1);
});

test("server-side work in progress is private to the current admin, versioned, access-neutral and expiring", async () => {
  const slot = "admin/editor/draft/" + post;
  const other = (await env.createSuperadmin("otheradmin")).cookie;
  const doc = { title: "Unpublished", content: "work in progress", password: "DO-NOT-SAVE", draft: true, permissionType: "public" };
  const payload = { document: doc, version: "" };
  for (const c of ["", reader]) expect([401, 403]).toContain((await api(slot, "PUT", payload, c)).status);
  expect((await api(slot, "GET")).data.draft).toBeNull();
  const draft = await api(slot, "PUT", payload);
  expect(draft.status).toBe(200);
  expect((await api(slot, "GET")).data.draft.document).toEqual({ title: doc.title, content: doc.content });
  expect((await api(slot, "GET", undefined, other)).data.draft).toBeNull();
  expect((await api(slot, "PUT", payload)).status).toBe(409);
  const next = await api(slot, "PUT", { ...payload, version: draft.data.version });
  expect(next.status).toBe(200);
  expect((await api(slot + "?version=" + draft.data.version, "DELETE")).status).toBe(409);
  expect((await api(slot + "?version=" + next.data.version, "DELETE")).status).toBe(200);
  expect((await api(slot, "GET")).data.draft).toBeNull();
  expect((await view()).data.post.content).toBe("Old version");
  expect((await api(path())).data.versions).toHaveLength(0);
  expect((await api("admin/editor/draft/1234doesnotexist", "PUT", payload)).status).toBe(400);
  expect((await api("admin/editor/draft/new", "PUT", payload)).status).toBe(200);
  env.d1.sqlite.exec("UPDATE editor_drafts SET updated_at=1");
  expect((await api("admin/editor/draft/new")).data.draft).toBeNull();
  expect((await api("admin/editor/draft/new", "PUT", payload)).status).toBe(200);
});

test("a late moment autosave or cleanup cannot overwrite the latest text and photo on the dashboard", async () => {
  const slot = "admin/editor/draft/moment-new";
  const first = await api(slot, "PUT", { version: "", document: { content: "Morning" } });
  const version = first.data.version;
  const last = { content: "Evening", photos: ["/assets/evening.webp"], captions: ["Evening sky"] };
  const second = await api(slot, "PUT", { version, document: { ...last, pinned: true, draft: false, commentPolicy: "off" } });
  expect(second.status).toBe(200);
  expect((await api(slot, "PUT", { version, document: { content: "Late" } })).status).toBe(409);
  expect((await api(slot + "?version=" + version, "DELETE")).status).toBe(409);
  expect((await api(slot)).data.draft.document).toEqual(last);
  const overview = (await api("admin/stats?activity=1")).data.overview;
  expect(overview.drafts).toHaveLength(1);
  expect(overview.drafts[0]).toMatchObject({ slot: "moment-new", title: "Evening" });
  expect(overview.activity.filter((entry: { kind: string }) => entry.kind === "moments")).toHaveLength(0);
  expect((await api("moments", "GET", undefined, "")).data.data).toHaveLength(0);
  expect((await api(slot + "?version=" + second.data.version, "DELETE")).status).toBe(200);
  expect((await api("admin/stats?activity=1")).data.overview.drafts).toHaveLength(0);
});

test("dashboard activity uses creation dates, excludes drafts and only lists the signed-in editor's working copies", async () => {
  const another = (await env.createSuperadmin("team")).cookie;
  await env.createPost({ slug: "draft-extra", draft: 1 });
  await api("admin/editor/draft/new", "PUT", { version: "", document: { title: "Private title", content: "Body only in the editor" } });
  await api("admin/editor/draft/moment-new", "PUT", { version: "", document: { content: "Personal moment" } }, another);
  const endpoint = "admin/stats?activity=1";
  const result = await api(endpoint);
  expect(result.status).toBe(200);
  const overview = result.data.overview;
  expect(overview.inbox.drafts).toBe(1);
  expect(overview.drafts).toHaveLength(1);
  expect(overview.drafts[0]).toMatchObject({ slot: "new", title: "Private title" });
  expect(JSON.stringify(overview)).not.toContain("Body only in the editor");
  expect(overview.activity.filter((x:any) => x.kind === "users")).toEqual([{ day: overview.last, kind: "users", total: 1 }]);
  expect(overview.activity.filter((x:any) => x.kind === "posts")).toEqual([{ day: overview.last, kind: "posts", total: 1 }]);
  expect((await api(endpoint, "GET", undefined, another)).data.overview.drafts[0].title).toBe("Personal moment");
  expect((await api(endpoint, "GET", undefined, reader)).status).toBe(403);
  expect((await api("admin/stats")).data.overview).toBeUndefined();
  env.d1.sqlite.exec("UPDATE editor_drafts SET updated_at=1");
  expect((await api(endpoint)).data.overview.drafts).toEqual([]);
});
