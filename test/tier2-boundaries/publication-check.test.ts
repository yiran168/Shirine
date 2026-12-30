import { afterEach, beforeEach, expect, test } from "bun:test";
import { TestEnvironment } from "../helpers/test-env";
import { publishDue } from "../../server/src/core/content-lifecycle";
import { matchesOf, replaceLiteral } from "../../client/src/utils/literal-search";
import { blocksPublication, embeddedImages, toPostCheck } from "../../shared/publication-check";
import { partBytes } from "../../shared/transfer";
let env: TestEnvironment, owner: string;
beforeEach(async () => {
  env = new TestEnvironment();
  owner = (await env.createSuperadmin()).cookie;
});
afterEach(() => env.close());
const call = (doc: any, cookie = owner) =>
  env.requestJson("/api/admin/editions/check", {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: JSON.stringify(doc),
  });
const post = { id: 0, kind: "post", content: "", title: "标题" };
const issues = (report: any) => report.data.data.issues.map((i: any) => i.code);

test("publishing checklist verifies broken media and post links without contacting arbitrary servers", async () => {
  const viewer = await env.createUser("reader");
  expect((await call(post, viewer.cookie)).status).toBe(403);
  expect((await call(post, "")).status).toBe(401);
  expect((await call({ ...post, id: -1 })).status).toBe(400);
  expect((await call({ ...post, media: [123] })).status).toBe(400);
  expect((await call({ ...post, content: "a".repeat(partBytes) })).status).toBe(400);
  expect(issues(await call(post))).toEqual(["blank", "noCover"]);
  await env.createPost({ slug: "draft", draft: 1 });
  await env.createPost({ slug: "old" });
  env.d1.sqlite.exec("UPDATE posts SET slug='new' WHERE slug='old'");
  const previous = globalThis.fetch;
  let requests = 0;
  globalThis.fetch = (async () => {
    requests++;
    throw Error("not a remote image proxy");
  }) as any;
  try {
    const doc = {
      ...post,
      restricted: true,
      cover: "/api/blob/missing.webp",
      content:
        "![a](https://cdn.example.com/image.jpg?token=secret) ![b](http://127.0.0.1/test)\n" +
        "[draft](/posts/draft/) [before](/posts/old) [after](/posts/new/) [bad](/posts/nonexistent/)",
    };
    const report = await call(doc);
    expect(report.status).toBe(200);
    expect(report.data.data).toMatchObject({ objects: 1, links: 4 });
    expect(issues(report).sort()).toEqual(["badLink", "externalPrivate", "invalid", "notFound", "privateLink"]);
    expect(JSON.stringify(report.data)).not.toContain("secret");
    expect(requests).toBe(0);
  } finally {
    globalThis.fetch = previous;
  }
});
test("preflight resolves live alias paths, extensions, priority, redirects and removed articles like the reader", async () => {
  const first = await env.createPost({ slug: "old-name" });
  env.d1.sqlite.exec("UPDATE posts SET alias='/posts/legacy/',permalink='/notes/one.html/'");
  const content = "[alias](/posts/legacy/) [extension](/posts/notes/one.html/) [slug](/posts/old-name.md)";
  const check = () => call({ ...post, cover: "/images/cover.webp", content });
  expect(issues(await check())).toEqual([]);
  env.d1.sqlite.exec("UPDATE posts SET alias='new',permalink=null,slug='current'");
  expect(issues(await check())).toEqual([]);
  await env.createPost({ slug: "legacy", draft: 1 });
  expect(issues(await check())).toEqual(["privateLink"]);
  await env.requestJson("/api/posts/" + first.id, { method: "DELETE", headers: { Cookie: owner } });
  expect(issues(await check()).sort()).toEqual(["badLink", "badLink", "privateLink"]);
});
test("static images only warn when they occur in protected content", async () => {
  const check = (content: string) => call({ ...post, cover: "/images/cover.webp", content });
  expect(issues(await check("![demo](/images/demo.webp)"))).toEqual([]);
  expect(issues(await check("::: login\n![demo](/images/demo.webp)\n:::"))).toEqual(["externalPrivate"]);
});
test("album checks flag shared external photos across access policies without disclosing the other album", async () => {
  const url = "https://photos.example/p.webp?id=private-token";
  const first = await env.createAlbum({
    title: "Other private title", permissionType: "login_required", photos: [{ url: url + "#a" }],
  });
  const doc = { ...post, kind: "album", cover: url, media: [url + "#b"], restricted: true };
  const report = await call(doc);
  expect(issues(report)).toEqual(["sharedAlbum", "externalPrivate"]);
  expect(report.data.data.issues[0].target).toBe("p.webp");
  expect(JSON.stringify(report.data)).not.toMatch(/private-token|Other private title|photos\.example/);
  expect(blocksPublication("sharedAlbum", false)).toBe(false);
  expect(issues(await call({ ...doc, id: first.id }))).toEqual(["externalPrivate"]);
  expect(issues(await call({ ...doc, restricted: false }))).toEqual(["sharedAlbum"]);
  const other = "https://photos.example/p.webp?id=other";
  expect(issues(await call({ ...doc, cover: other, media: [other] }))).toEqual(["externalPrivate"]);
});
test("album checks include covers but skip drafts, deleted albums and ordinary public reuse", async () => {
  const cover = "/static/summer.webp";
  const doc = { ...post, kind: "album", cover, media: [cover], restricted: false };
  await env.createAlbum({ cover, draft: 1, permissionType: "login_required" });
  const other = await env.createAlbum({ cover });
  expect(issues(await call(doc))).toEqual([]);
  expect(issues(await call({ ...doc, restricted: true }))).toContain("sharedAlbum");
  const deleted = await env.requestJson("/api/albums/" + other.id, { method: "DELETE", headers: { Cookie: owner } });
  expect(deleted.status).toBe(200);
  expect(issues(await call({ ...doc, restricted: true }))).toEqual(["externalPrivate"]);
  const media = Array.from({ length: 25 }, (_, i) => "/static/photo-" + i + ".webp");
  expect(issues(await call({ ...doc, media }))).toEqual(["tooMany"]);
});
test("scheduled checks use the effective access policy, including a legacy password without the encrypted flag", async () => {
  const cases = [
    { slug: "ordinary", locked: false },
    { slug: "legacy", password: "legacy-fixture-value", encrypted: 0, locked: true },
    { slug: "flagged", encrypted: 1, locked: true },
    { slug: "members", permissionType: "login_required", locked: true },
    { slug: "paid", permissionType: "points_required", requiredPoints: 3, locked: true },
  ] as const;
  const permissions = new Map<number, boolean>();
  for (const { locked, ...values } of cases) {
    const article = await env.createPost({
      ...values, draft: 1, image: "/cover.webp", content: "![photo](https://example.com/p.webp)",
    });
    permissions.set(article.id, locked);
  }
  const schedule = await env.requestJson("/api/admin/editions/schedule", { headers: { Cookie: owner } });
  expect(schedule.data.data).toHaveLength(cases.length);
  for (const row of schedule.data.data) {
    const check = await call({ ...row, stored: true, restricted: false });
    expect(check.status).toBe(200);
    expect(permissions.has(row.id)).toBe(true);
    expect(issues(check)).toEqual(permissions.get(row.id) ? ["externalPrivate", "externalPrivate"] : []);
    expect(JSON.stringify(check.data)).not.toContain("legacy-fixture-value");
  }
});
test("member-only attachments warn about public covers, unrelated protected documents and draft sharing", async () => {
  const key = "uploads/photos/a.png",
    url = "/api/blob/" + key;
  await env.storage.put(key, "example");
  const s = "::: login\n![a](" + url + ")\n:::";
  const check = { ...post, cover: url, content: s };
  expect(issues(await call(check))).toContain("exposed");
  await env.createPost({ content: s });
  const other = await call({ ...post, cover: url, content: "Hello" });
  expect(issues(other)).toEqual(["mixed"]);
  expect(issues(await call({ ...post, id: 1, cover: url, content: "Hello" }))).toEqual([]);
  const album = await env.createAlbum({ permissionType: "points_required", requiredPoints: 2, photos: [{ url }] });
  expect(issues(await call({ ...post, id: 1, cover: url, content: "Hello" }))).toContain("mixed");
  expect(issues(await call({ ...post, id: album.id, kind: "album", media: [], cover: url }))).toContain("blank");
  expect(issues(await call({ ...post, kind: "moment", content: "Hello", media: [url] }))).toContain("mixed");
});
test("the same fence rules protect malformed markers, skip sample media and retain real links", async () => {
  const text =
    "~~~markdown\r\n:::login\r\n![sample](/api/blob/no-key.png)\r\n~~~not-a-close\r\n[ignore](/posts/missing)\n~~~";
  const { data } = await call({ ...post, content: text + "\n[read](/posts/no-post/)" });
  expect(data.data).toMatchObject({ links: 1, objects: 0 });
  expect(data.data.issues.map((i: any) => i.code)).toEqual(["noCover", "badLink"]);
  for (const marker of [":::LOGIN", ":::login", "::: Login", ":::: LOGIN"]) {
    const content = "intro\n" + marker + "\nPRIVATE_TEXT\n:::\nend";
    expect(issues(await call({ ...post, content }))).toContain("malformedAccess");
  }
});
test("schedule checks distinguish a changed draft from a transient failure and optional notices", () => {
  expect(blocksPublication("draftChanged", true)).toBe(true);
  expect(blocksPublication("checkingFailed", true)).toBe(true);
  expect(blocksPublication("checkingFailed", false)).toBe(false);
  for (const code of ["blank", "noTitle", "malformedAccess", "invalidAttachments", "accessChanged"] as const) {
    expect(blocksPublication(code, true)).toBe(true);
    expect(blocksPublication(code, false)).toBe(true);
  }
  expect(blocksPublication("noCover", true)).toBe(false);
});
test("versions reject stale schedules even for writes with the same timestamp", async () => {
  await env.createPost({ draft: 1 });
  const url = "/api/admin/editions/schedule";
  const headers = { "Content-Type": "application/json", Cookie: owner };
  const row = (await env.requestJson(url, { headers })).data.data[0];
  expect((await call({ ...row, stored: true })).status).toBe(200);
  env.d1.sqlite.exec("UPDATE posts SET content='changed' WHERE id=1");
  const stale = await call({ ...row, stored: true });
  expect(stale.status).toBe(409);
  expect(stale.data.code).toBe("CHANGED");
  const reply = await env.requestJson(url, {
    method: "PUT",
    headers,
    body: JSON.stringify({ ...row, dueAt: Math.floor(Date.now() / 1000) + 40 }),
  });
  expect(reply.status).toBe(409);
});
test("unreadable media cannot leave a draft via a partial edit, scheduling or a pre-existing due job", async () => {
  const db = env.d1.sqlite;
  const headers = { "Content-Type": "application/json", Cookie: owner };
  const url = "/api/admin/editions/schedule";
  const now = Math.floor(Date.now() / 1000);
  const put = (path: string, data: object) => env.requestJson(path, {
    method: "PUT", headers, body: JSON.stringify(data),
  });
  const raw = [
    ["[", ""],
    ["[]", "not-json"],
    ['[{"src":"/image.webp","alt":[]}]', ""],
    ["[]", JSON.stringify([{ url: "https://youtu.be/5gIf0_xpFPI", after: 1 }])],
  ];
  for (const [i, [photos, video]] of raw.entries()) {
    db.query("INSERT INTO moments(content,images,video,draft) VALUES(?,?,?,1)").run("Stored " + i, photos, video);
  }
  const rows = (await env.requestJson(url, { headers })).data.data;
  expect(rows.length).toBe(raw.length);
  for (const row of rows) {
    const { id } = row;
    expect(issues(await call({ ...row, stored: true }))).toContain("invalidAttachments");
    const schedule = await put(url, { ...row, dueAt: now + 120 });
    expect(schedule.status).toBe(400);
    expect(schedule.data.issues).toContain("invalidAttachments");
    const publish = await put("/api/moments/" + id, { draft: false });
    expect(publish.status).toBe(422);
    expect(publish.data.code).toBe("INVALID_ATTACHMENTS");
    db.query("INSERT INTO publication_schedule(kind,target_id,actor,due_at,version) VALUES('moment',?,1,?,'old')")
      .run(id, now - 1);
  }
  expect(await publishDue(env.env.DB, now)).toEqual({ published: 0, failed: raw.length });
  expect(await publishDue(env.env.DB, now + 60)).toEqual({ published: 0, failed: 0 });
  for (const row of (await env.requestJson(url, { headers })).data.data) {
    const [images, video] = raw[row.id - 1];
    expect(row.issue).toBe("attachments");
    expect(db.query("SELECT images,video,draft FROM moments WHERE id=?").get(row.id)).toEqual({ images, video, draft: 1 });
  }
  const repaired = await put("/api/moments/2", { images: ["/image.webp"], videos: [], draft: false });
  expect(repaired.status).toBe(200);
  expect(db.query("SELECT draft,video FROM moments WHERE id=2").get()).toEqual({ draft: 0, video: "[]" });
});
test("literal find and replace never interprets input as regex or replacement templates", () => {
  const body = "🐈. [a] . [a]";
  expect([...matchesOf(body, ".")]).toEqual([2, 8]);
  expect([...matchesOf("aaa", "aa")]).toEqual([0]);
  expect(replaceLiteral(body, "[a]", "$&", 1)?.result).toBe("🐈. [a] . $&");
  expect(replaceLiteral(body, ".", "$1")?.result).toBe("🐈$1 [a] $1 [a]");
  expect(replaceLiteral(body, "[a]", "")?.count).toBe(2);
  expect(replaceLiteral("a".repeat(100000), "a", "猫".repeat(100))).toBeUndefined();
  expect(replaceLiteral(body, "", "")).toBeUndefined();
  const doc = toPostCheck({
    ...post,
    content:
      "![x](https://example.com/1.webp)\n~~~\n![y](https://example.com/2.webp)\n~~~\n<img src='/img/c.png'>",
    password: "local-secret",
  } as any);
  expect(JSON.stringify(doc)).not.toContain("local-secret");
  expect(embeddedImages(doc)).toEqual(["https://example.com/1.webp", "/img/c.png"]);
});
