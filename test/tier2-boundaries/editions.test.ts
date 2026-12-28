import { afterEach, beforeEach, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { TestEnvironment } from "../helpers/test-env";
import { editionSchema } from "../../server/src/db/edition-schema";
import { expireTrash, publishDue } from "../../server/src/core/content-lifecycle";
import { scheduledMaintenance } from "../../server/src/core/operations";
import { withD1Budget } from "../helpers/d1-mock";
import { signedMediaUrl } from "../../server/src/core/media-access";
import { inspectMedia } from "../../server/src/core/media-references";
import { seedPresetData } from "../../server/src/db/seed";

let env: TestEnvironment, owner: string, member: string;
beforeEach(async () => {
  env = new TestEnvironment();
  env.d1.sqlite.exec("PRAGMA foreign_keys=ON");
  owner = (await env.createSuperadmin()).cookie;
  member = (await env.createUser("viewer", undefined, 12)).cookie;
});
afterEach(() => env.close());
const api = (path: string, cookie = owner, method = "GET", data?: any) =>
  env.requestJson("/api/" + path, {
    method,
    headers: { Cookie: cookie, "Content-Type": "application/json" },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
const admin = (url: string, data?: any, method = "PUT") =>
  api("admin/editions/" + url, owner, data === undefined ? "GET" : method, data);
const reader = (url: string, data?: any, cookie = member) =>
  api("reading/" + url, cookie, data === undefined ? "GET" : "PUT", data);
const one = (sql: string) => env.d1.sqlite.query(sql).get() as any;
const now = () => Math.floor(Date.now() / 1000);

test("fresh installation and existing D1 receive the same lifecycle schema", () => {
  const sql = readFileSync(new URL("../../server/src/db/schema.sql", import.meta.url), "utf8").replaceAll(
    "\r\n",
    "\n",
  );
  expect(sql.split("-- Editorial and reader services")[1].trim()).toBe(editionSchema.map(s => s + ";").join("\n"));
});

test("trash never authorizes a media request, shared public assets survive and protected assets remain private", async () => {
  const key = "uploads/shared.webp",
    url = "/api/blob/" + key;
  await env.storage.put(key, "photo");
  const link = await signedMediaUrl(key, env.env);
  const read = async () => (await env.request(link)).status;
  const a = await env.createPost({ image: url });
  const b = await env.createAlbum({ photos: [{ url }] });
  expect(await read()).toBe(200);
  expect((await api("posts/" + a.id, owner, "DELETE")).status).toBe(200);
  expect(await read()).toBe(200);
  expect((await api("albums/" + b.id, owner, "DELETE")).status).toBe(200);
  expect(await read()).toBe(403);
  const open = await env.createPost({ image: url });
  expect(await read()).toBe(200);
  const secret = await env.createPost({ image: url, permissionType: "login_required" });
  expect(await read()).toBe(401);
  expect((await api("posts/" + secret.id, owner, "DELETE")).status).toBe(200);
  expect(await read()).toBe(403);
  expect((await api("posts/" + open.id, "")).status).toBe(200);
});
test("an unedited recovered public copy cannot grant or veto media access and edits revoke that exemption", async () => {
  const key = "uploads/share-recovered.webp",
    url = "/api/blob/" + key;
  await env.storage.put(key, "photo");
  const link = await signedMediaUrl(key, env.env);
  const read = async () => (await env.request(link)).status;
  const post = await env.createPost({ image: url });
  const live = await env.createAlbum({ photos: [{ url }] });
  for (let i = 0; i < 2; i++) {
    expect((await api("posts/" + post.id, owner, "DELETE")).status).toBe(200);
    expect(await read()).toBe(200);
    const removed = (await admin("trash")).data.data[0];
    expect((await admin("trash/restore", removed, "POST")).status).toBe(200);
    expect((await api("posts/" + post.id, "")).status).toBe(404);
    expect(await read()).toBe(200);
  }
  expect((await api("albums/" + live.id, owner, "DELETE")).status).toBe(200);
  expect(await read()).toBe(403);
  expect((await admin("trash/restore", (await admin("trash")).data.data[0], "POST")).status).toBe(200);
  expect(await read()).toBe(403);
  await env.createPost({ image: url });
  expect(await read()).toBe(200);
  env.d1.sqlite.query("UPDATE posts SET content=? WHERE id=?").run("private", post.id);
  expect(await read()).toBe(403);
});
test("trash hides unread, pending and review actions without removing the underlying discussions", async () => {
  const post = await env.createPost();
  const key = "post:" + post.id;
  env.d1.sqlite
    .query("INSERT INTO discussion_threads(key,policy,post_id) VALUES (?,'public',?)")
    .run(key, post.id);
  for (const table of ["discussion_queue", "discussion_comments"])
    env.d1.sqlite.query("INSERT INTO " + table + "(thread_key,content) VALUES (?,'Question?')").run(key);
  const path = "discussions/moderation";
  const summary = async () => (await api(path + "/summary?target=" + key, owner)).data;
  expect((await summary()).badge.unread).toBe(2);
  expect((await api("posts/" + post.id, owner, "DELETE")).status).toBe(200);
  const hidden = await summary();
  expect(hidden.badge).toMatchObject({ unread: 0, waiting: 0 });
  expect(hidden.summary).toMatchObject({ pending: 0, unanswered: 0, published: 0 });
  expect(hidden.thread).toMatchObject({ pending: 0, published: 0, unanswered: 0 });
  expect(hidden.review.eligible).toBe(0);
  for (const url of [path, path + "/groups", path + "?view=pending"])
    expect((await api(url, owner)).data.data).toHaveLength(0);
  for (const action of ["approve", "reject", "remove", "handled"])
    expect((await api(path + "/batch", owner, "POST", { action, ids: [1] })).status).toBe(200);
  expect((await api(path + "/1", owner, "PUT", { pinned: true })).status).toBe(404);
  expect((await api(path + "/1", owner, "DELETE")).status).toBe(404);
  expect((await api("discussions/" + key, owner)).status).toBe(403);
  expect((await admin("trash/restore", (await admin("trash")).data.data[0], "POST")).status).toBe(200);
  const active = await summary();
  expect(active.badge.unread).toBe(2);
  expect(active.review.eligible).toBe(1);
  expect(active.summary).toMatchObject({ pending: 1, unanswered: 1, published: 1 });
});
test("resetting presets skips trashed records and preserves their photo order and text", async () => {
  await seedPresetData(env.db, false, env.env.DB);
  const album = one("SELECT id FROM albums LIMIT 1");
  const post = one("SELECT id FROM posts LIMIT 1");
  env.d1.sqlite.exec("UPDATE album_photos SET alt='local edit'; UPDATE posts SET title='local edit'");
  for (const [kind, { id }] of [
    ["posts", post],
    ["albums", album],
  ] as const)
    expect((await api(kind + "/" + id, owner, "DELETE")).status).toBe(200);
  await seedPresetData(env.db, true, env.env.DB);
  expect(one("SELECT title FROM posts WHERE id=" + post.id).title).toBe("local edit");
  expect(one("SELECT alt FROM album_photos WHERE album_id=" + album.id).alt).toBe("local edit");
  expect((await admin("trash")).data.data).toHaveLength(2);
});
for (const kind of ["post", "album"] as const) {
  test(
    kind + " stays private in trash, restores with original comments, media, receipts and balance",
    async () => {
      const fields = { permissionType: "points_required" as const, requiredPoints: 5, title: "Test " + kind };
      const row =
        kind === "post"
          ? await env.createPost(fields)
          : await env.createAlbum({ ...fields, photos: [{ url: "/api/blob/a.png" }] });
      const path = kind + "s/" + row.id,
        thread = kind + ":" + row.id;
      env.d1.sqlite.exec(`INSERT INTO discussion_threads(key,${kind}_id) VALUES('${thread}',1);
      INSERT INTO discussion_comments(thread_key,content) VALUES('${thread}','hello')`);
      const buy = () => api(path + "/unlock?by=id&cost=5", member, "POST");
      expect((await buy()).status).toBe(200);
      expect((await reader("account/unlocks")).data.data[0].cost).toBe(5);
      expect((await reader("account/ledger")).data.data[0]).toMatchObject({ balance: 7, amount: -5 });
      expect((await reader("account/ledger", undefined, owner)).status).toBe(403);
      const dropped = await api(path, owner, "DELETE");
      expect(dropped.status).toBe(200);
      for (const cookie of ["", member, owner]) {
        expect((await api(path, cookie)).status).toBe(404);
        expect((await api(kind + "s", cookie)).data.data).toHaveLength(0);
      }
      expect((await reader("account/unlocks")).data.data).toEqual([]);
      expect((await api(path, owner, "PUT", { draft: false })).status).toBe(404);
      const trash = (await admin("trash")).data.data[0];
      expect(trash).toMatchObject({ kind, id: row.id, receipts: 1, comments: 1 });
      expect((await admin("trash/restore", { ...trash, version: "stale" }, "POST")).status).toBe(409);
      expect((await admin("trash/restore", trash, "POST")).status).toBe(200);
      expect((await api(path, "")).status).toBe(404);
      expect((await api(path, owner, "PUT", { draft: false })).status).toBe(200);
      expect((await buy()).status).toBe(200);
      expect((await reader("account/ledger")).data.data).toHaveLength(1);
      expect(one("SELECT content FROM discussion_comments").content).toBe("hello");
      if (kind === "album") expect(one("SELECT url FROM album_photos").url).toBe("/api/blob/a.png");
      await api(path, owner, "DELETE");
      env.d1.sqlite.exec("UPDATE content_trash SET removed_at=unixepoch()-2592001");
      expect((await admin("trash/restore", (await admin("trash")).data.data[0] ?? trash, "POST")).status).toBe(
        409,
      );
      await expireTrash(env.env.DB);
      expect(one("SELECT id FROM " + kind + "s")).toBeNull();
      expect(one("SELECT id FROM discussion_comments")).toBeNull();
    },
  );
}
test("a due publication between schedule pages does not hide the next draft", async () => {
  for (let i = 1; i <= 32; i++) await env.createPost({ draft: 1, title: "draft " + i });
  await api("moments", owner, "POST", { draft: true, content: "draft note" });
  env.d1.sqlite.exec("UPDATE posts SET updated_at=12345;UPDATE moments SET updated_at=12345");
  const dueAt = now() + 90;
  const row = (await admin("schedule")).data.data[0];
  expect((await admin("schedule", { ...row, dueAt })).status).toBe(200);
  const first = (await admin("schedule")).data;
  expect(first.data).toHaveLength(30);
  expect(first.data[0].dueAt).toBe(dueAt);
  expect(first.nextCursor).toBeString();
  expect(await publishDue(env.env.DB, dueAt)).toEqual({ published: 1, failed: 0 });
  const cursor = "cursor=" + encodeURIComponent(first.nextCursor);
  const rest = (await admin("schedule?" + cursor)).data;
  expect(rest.data.map((r: any) => r.id)).toEqual([3, 2, 1]);
  expect(rest.more).toBe(false);
  expect((await admin("schedule?offset=29")).data.data).toEqual(rest.data);
  expect((await admin("schedule?offset=30&" + cursor)).status).toBe(400);
  expect((await admin("trash?" + cursor)).status).toBe(400);
  for (const value of ["", "bad", "schedule:0:1:page:1", "schedule:0:1:post:1.2", "x".repeat(200)])
    expect((await admin("schedule?cursor=" + value)).status).toBe(400);
});

test("trash continuation survives a restore, including restoration of the last row on the page", async () => {
  for (let i = 1; i <= 32; i++) await env.createPost({ title: "trash " + i, draft: 1 });
  env.d1.sqlite.exec("INSERT INTO content_trash(kind,target_id,version,actor) SELECT 'post',id,'v'||id,1 FROM posts");
  const first = (await admin("trash")).data;
  expect(first.data).toHaveLength(30);
  expect(first.nextCursor).toBeString();
  expect((await admin("trash/restore", first.data[29], "POST")).status).toBe(200);
  const cursor = "?cursor=" + encodeURIComponent(first.nextCursor);
  expect((await admin("trash" + cursor)).data.data.map((r: any) => r.id)).toEqual([2, 1]);
  expect((await admin("schedule" + cursor)).status).toBe(400);
});

test("identical due times paginate across content kinds and into unscheduled drafts", async () => {
  for (let i = 0; i < 33; i++) await env.createPost({ draft: 1 });
  await api("moments", owner, "POST", { content: "also scheduled", draft: true });
  const dueAt = now() + 500;
  env.d1.sqlite.exec("UPDATE posts SET updated_at=2000; UPDATE moments SET updated_at=2000");
  env.d1.sqlite.query("INSERT INTO publication_schedule(kind,target_id,actor,due_at,version) SELECT 'post',id,1,?,'p'||id FROM posts WHERE id>2").run(dueAt);
  env.d1.sqlite.query("INSERT INTO publication_schedule(kind,target_id,actor,due_at,version) VALUES ('moment',1,1,?,'m1')").run(dueAt);
  const first = (await admin("schedule")).data;
  expect(first.data[0].kind).toBe("moment");
  expect(first.data[29]).toMatchObject({ kind: "post", id: 5, dueAt });
  // Move the boundary ahead, leaving its former position empty.
  expect((await admin("schedule", { ...first.data[29], dueAt: dueAt - 120 })).status).toBe(200);
  const next = (await admin("schedule?cursor=" + encodeURIComponent(first.nextCursor))).data;
  expect(next.data.map((row: any) => [row.id, row.dueAt])).toEqual([[4, dueAt], [3, dueAt], [2, null], [1, null]]);
  expect(next.more).toBe(false);
});

test("media confirmation follows scheduling, publication, trash and removal of the last reference", async () => {
  const key = "uploads/impact.webp";
  await env.storage.put(key, "image");
  const path = encodeURIComponent(key);
  const inspect = async () => (await api("upload/references?key=" + path)).data.report;
  const remove = (revision: string) => api("upload/" + path + "?confirmedReferences=" + revision, owner, "DELETE");
  await env.createPost({ title: "News", draft: 1, content: "![photo](/api/blob/" + key + ")" });
  const initial = await inspect();
  expect(initial.count).toBe(1);
  const row = (await admin("schedule")).data.data[0];
  const dueAt = now() + 90;
  expect((await admin("schedule", { ...row, dueAt })).status).toBe(200);
  const scheduled = await inspect();
  expect(scheduled.examples[0]).toMatchObject({ draft: true, state: "scheduled", dueAt });
  expect((await remove(initial.revision)).status).toBe(409);
  expect(await publishDue(env.env.DB, dueAt)).toEqual({ published: 1, failed: 0 });
  const live = await inspect();
  expect(live.examples[0].draft).toBe(false);
  expect((await remove(scheduled.revision)).status).toBe(409);
  expect((await api("posts/1", owner, "DELETE")).status).toBe(200);
  const trash = await inspect();
  expect(trash.examples[0].state).toBe("trash");
  expect((await remove(live.revision)).status).toBe(409);
  expect((await admin("trash/restore", (await admin("trash")).data.data[0], "POST")).status).toBe(200);
  expect((await remove(trash.revision)).status).toBe(409);
  const restored = await inspect();
  env.d1.sqlite.exec("UPDATE posts SET content='replaced' WHERE id=1");
  expect((await inspect()).count).toBe(0);
  expect((await remove(restored.revision)).status).toBe(409);
  expect(await env.storage.get(key)).toBeTruthy();
  expect((await remove((await inspect()).revision)).status).toBe(200);
});

test("confirmed deletion pauses only the active schedules using the object, including rows beyond the preview", async () => {
  const key = "uploads/calendar.png";
  const src = "/api/blob/" + key;
  const dueAt = now() + 90;
  await env.storage.put(key, "image");
  for (let i = 0; i < 26; i++) await env.createPost({ image: src, title: "usage " + i, draft: 1 });
  await env.createPost({ title: "unrelated", content: "![other](" + src + ".old)", draft: 1 });
  await api("moments", owner, "POST", { content: "attached", images: [{ src }], draft: true });
  const drafts = (await admin("schedule")).data.data;
  const planned = new Map<string, any>();
  for (const row of drafts) {
    const result = await admin("schedule", { ...row, dueAt });
    expect(result.status).toBe(200);
    planned.set(row.kind + row.id, { ...row, version: result.data.version, dueAt });
  }
  env.d1.sqlite.exec("UPDATE posts SET title='paused' WHERE id=10");
  const path = encodeURIComponent(key);
  const inspect = async () => (await api("upload/references?key=" + path)).data.report;
  const before = await inspect();
  expect(before.scheduled).toBe(26);
  expect(before.count).toBe(27);
  expect(before.examples).toHaveLength(25);
  expect(before.examples.find((r: any) => r.id === "10").state).toBe("paused");
  const remove = (revision: string) => api("upload/" + path + "?confirmedReferences=" + revision, owner, "DELETE");
  expect((await remove("old")).status).toBe(409);
  expect(one("SELECT count(*) n FROM publication_schedule WHERE issue=''").n).toBe(27);
  expect((await withD1Budget(() => remove(before.revision))).status).toBe(200);
  expect(one("SELECT count(*) n FROM publication_schedule WHERE issue='media'").n).toBe(26);
  expect(one("SELECT count(*) n FROM publication_schedule WHERE issue='changed'").n).toBe(1);
  expect((await admin("schedule", planned.get("post1"))).status).toBe(409);
  expect(await publishDue(env.env.DB, dueAt)).toEqual({ published: 1, failed: 0 });
  expect(one("SELECT title FROM posts WHERE draft=0").title).toBe("unrelated");
  expect(one("SELECT due_at dueAt FROM publication_schedule WHERE kind='moment'").dueAt).toBe(dueAt);
});

test("a change during media deletion cancels the complete hold, and uncertain storage leaves jobs paused", async () => {
  const key = "uploads/concurrent.webp";
  await env.storage.put(key, "image");
  for (let i = 0; i < 2; i++) await env.createPost({ draft: 1, image: "/api/blob/" + key });
  const dueAt = now() + 500;
  const drafts = (await admin("schedule")).data.data;
  for (const row of drafts) expect((await admin("schedule", { ...row, dueAt })).status).toBe(200);
  const stale = await inspectMedia(env.env, "http://localhost/api/upload", key);
  const current = (await admin("schedule")).data.data;
  expect((await admin("schedule", { ...current[0], dueAt: dueAt + 60 })).status).toBe(200);
  expect(await stale.pauseSchedules()).toBe(false);
  expect(one("SELECT count(*) n FROM publication_schedule WHERE issue=''").n).toBe(2);
  const path = encodeURIComponent(key);
  const { revision } = (await api("upload/references?key=" + path)).data.report;
  env.storage.delete = async () => { throw new Error("Simulated storage interruption"); };
  const failed = await api("upload/" + path + "?confirmedReferences=" + revision, owner, "DELETE");
  expect(failed.status).toBe(500);
  expect(JSON.stringify(failed.data)).not.toContain("Simulated");
  expect(await env.storage.get(key)).toBeTruthy();
  expect(one("SELECT count(*) n FROM publication_schedule WHERE issue='media'").n).toBe(2);
  expect(await publishDue(env.env.DB, dueAt + 60)).toEqual({ published: 0, failed: 0 });
  expect(one("SELECT count(*) n FROM posts WHERE draft=1").n).toBe(2);
});

test("legacy photo encodings stay untouched until an actual caption, order or photo changes", async () => {
  const images = JSON.stringify(["/one.webp", { url: "/two.webp", alt: "海面" }]);
  env.d1.sqlite.query("INSERT INTO moments(content,images) VALUES('legacy',?)").run(images);
  await reader("follow", { kind: "moments", id: 0, enabled: true });
  const original = (await api("admin/editor/document/moment/1")).data.data;
  const res = await api("moments/1", owner, "PUT", {
    images: original.images, videos: original.videos, editToken: original.editToken,
    tags: ["旅行"], content: original.content, draft: false,
  });
  expect(res.status).toBe(200);
  expect(one("SELECT images FROM moments WHERE id=1").images).toBe(images);
  expect((await reader("unread")).data.unread).toBe(false);
  const edited = [{ url: "/two.webp", alt: "日落" }, "/one.webp"];
  expect((await api("moments/1", owner, "PUT", { photos: JSON.stringify(edited) })).status).toBe(200);
  expect((await reader("unread")).data.unread).toBe(true);
  const current = (await api("admin/editor/document/moment/1")).data.data;
  expect(current.images).toEqual([{ src: "/two.webp", alt: "日落" }, { src: "/one.webp", alt: "" }]);
  const stale = await api("moments/1", owner, "PUT", { editToken: original.editToken, images: [] });
  expect(stale.status).toBe(409);
});

test("opening a single-video legacy moment in the multi-video editor is silent", async () => {
  const video = { url: "https://youtu.be/5gIf0_xpFPI", title: "clip" };
  expect((await api("moments", owner, "POST", { content: "legacy", video })).status).toBe(200);
  await reader("follow", { kind: "moments", id: 0, enabled: true });
  const videos = [{ ...video, after: 0 }];
  expect((await api("moments/1", owner, "PUT", { videos })).status).toBe(200);
  expect((await reader("unread")).data.unread).toBe(false);
  expect((await api("moments/1", owner, "PUT", { video: { ...video, title: "new title" } })).status).toBe(200);
  expect((await reader("unread")).data.unread).toBe(true);
});

test("video-only moment updates notify once, including removal, without exposing unpublished changes", async () => {
  const video = { url: "https://youtu.be/5gIf0_xpFPI", title: "clip", after: 0 };
  expect((await api("moments", owner, "POST", { content: "public note" })).status).toBe(200);
  expect((await reader("follow", { kind: "moments", id: 0, enabled: true })).status).toBe(200);
  const edit = async (body: object) => expect((await api("moments/1", owner, "PUT", body)).status).toBe(200);
  const unread = async () => (await reader("unread")).data.unread;
  const mark = async () => {
    const rows = (await reader("updates")).data.data;
    expect(rows).toHaveLength(1);
    await reader("seen", { through: rows[0].event });
    expect(await unread()).toBe(false);
    return rows[0].event;
  };
  await edit({ videos: [] });
  expect(await unread()).toBe(false);
  await edit({ videos: [video] });
  expect(await unread()).toBe(true);
  const added = await mark();
  await edit({ videos: [video] });
  expect(await unread()).toBe(false);
  await edit({ videos: [] });
  expect(await unread()).toBe(true);
  expect(await mark()).toBe(added + 1);
  await edit({ content: "new text", videos: [video] });
  expect(await mark()).toBe(added + 2);
  await edit({ draft: true, videos: [] });
  await edit({ videos: [video] });
  expect(await unread()).toBe(false);
  const dueAt = now() + 90;
  const draft = (await admin("schedule")).data.data[0];
  expect((await admin("schedule", { ...draft, dueAt })).status).toBe(200);
  expect(await publishDue(env.env.DB, dueAt)).toEqual({ published: 1, failed: 0 });
  expect(await mark()).toBe(added + 3);
});

test("scheduling validates the saved document, including previously queued drafts, and always allows cancellation", async () => {
  const dueAt = now() + 90;
  await env.createPost({ draft: 1, content: "valid" });
  await env.createPost({ draft: 1, content: "valid" });
  await env.createPost({ draft: 1, content: "valid" });
  env.d1.sqlite.exec("UPDATE posts SET description=':::Login\nnot a valid block\n:::' WHERE id=3");
  await api("moments", owner, "POST", { content: "note", draft: true });
  env.d1.sqlite.exec("UPDATE posts SET title=' ' WHERE id=1; UPDATE posts SET content='\t\n\u200b' WHERE id=2; UPDATE moments SET content=':::LOGIN\nprivate\n:::'");
  const drafts = (await admin("schedule")).data.data;
  expect(drafts).toHaveLength(4);
  for (const row of drafts) {
    const reply = await admin("schedule", { ...row, dueAt });
    expect(reply.status).toBe(400);
    expect(reply.data.code).toBe("PREFLIGHT");
    env.d1.sqlite.query("INSERT INTO publication_schedule(kind,target_id,actor,due_at,version) VALUES (?,?,1,?,'legacy')").run(row.kind, row.id, dueAt);
  }
  expect(await publishDue(env.env.DB, dueAt)).toEqual({ published: 0, failed: 4 });
  expect(one("SELECT count(*) n FROM publication_events").n).toBe(0);
  expect(one("SELECT count(*) n FROM change_journal WHERE action='publish'").n).toBe(0);
  for (const row of (await admin("schedule")).data.data) {
    expect(row.issue).toBe("blocked");
    expect((await admin("schedule", { ...row, dueAt: null })).status).toBe(200);
  }
  env.d1.sqlite.exec("UPDATE posts SET content='~~~\n:::LOGIN\n~~~' WHERE id=2");
  const fixed = (await admin("schedule")).data.data.find((r: any) => r.kind === "post" && r.id === 2);
  expect((await admin("schedule", { ...fixed, dueAt })).status).toBe(200);
  expect(await publishDue(env.env.DB, dueAt)).toEqual({ published: 1, failed: 0 });
});

test("manual edits pause schedules, reschedule and cancellation are versioned, a duplicate tick cannot publish twice", async () => {
  await env.createPost({ draft: 1 });
  await api("moments", owner, "POST", { draft: true, content: "future note" });
  const drafts = async () => (await admin("schedule")).data.data;
  const dueAt = now() + 150;
  const plan = (r: any, due: number | null = dueAt) => admin("schedule", { ...r, dueAt: due });
  const [a, b] = await drafts();
  expect((await plan(a)).status).toBe(200);
  expect((await plan(a)).status).toBe(409);
  expect((await plan(b)).status).toBe(200);
  await api(a.kind + "s/1", owner, "PUT", { content: "changed" });
  expect((await drafts()).find((r: any) => r.kind === a.kind).issue).toBe("changed");
  const current = (await drafts()).find((r: any) => r.kind === b.kind);
  expect((await plan(current, null)).status).toBe(200);
  expect((await plan(current)).status).toBe(409);
  expect(await publishDue(env.env.DB, dueAt)).toEqual({ published: 0, failed: 0 });
  for (const item of await drafts()) expect((await plan(item)).status).toBe(200);
  expect(await publishDue(env.env.DB, dueAt - 1)).toEqual({ published: 0, failed: 0 });
  const times = await Promise.all([publishDue(env.env.DB, dueAt), publishDue(env.env.DB, dueAt)]);
  expect(times.reduce((n, x) => n + x.published, 0)).toBe(2);
  expect(await drafts()).toHaveLength(0);
  expect(one("SELECT count(*) n FROM publication_events").n).toBe(2);
  expect(one("SELECT count(*) n FROM post_public_text").n).toBe(1);
  for (const k of ["posts", "moments"]) expect((await api(k, "")).data.data).toHaveLength(1);
});
test("scheduler rechecks access and caps work per invocation; incident notifications default off", async () => {
  for (let i = 0; i < 9; i++) await env.createPost({ draft: 1 });
  const rows = (await admin("schedule")).data.data;
  const time = now() + 200;
  for (const item of rows) await admin("schedule", { ...item, dueAt: time });
  env.d1.sqlite.exec("UPDATE users SET status='banned' WHERE id=1");
  await withD1Budget(() => scheduledMaintenance(env.env, time * 1000));
  expect(one("SELECT count(*) n FROM posts WHERE draft=0").n).toBe(0);
  expect(one("SELECT count(*) n FROM publication_schedule WHERE issue='blocked'").n).toBe(8);
  expect(one("SELECT category,delivery FROM site_incidents")).toEqual({ category: "schedule", delivery: "local" });
  await scheduledMaintenance(env.env, time * 1000);
  expect(one("SELECT count FROM site_incidents").count).toBe(2);
});
test("multiple old slugs redirect directly without exposing a restricted article and active slugs win", async () => {
  const a = await env.createPost({
    slug: "one",
    content: "SECRET BODY",
    password: "PRIVATE PASSWORD",
    encrypted: 1,
  });
  for (const slug of ["two", "three"]) {
    expect((await api("posts/" + a.id, owner, "PUT", { slug })).status).toBe(200);
  }
  for (const slug of ["one", "two"]) {
    const result = await api("posts/slug/" + slug, "");
    expect(result.data.redirected).toBe(true);
    expect(result.data.data.slug).toBe("three");
    expect(JSON.stringify(result.data)).not.toContain("SECRET BODY");
  }
  const history = JSON.stringify((await admin("journal")).data);
  expect(history).toContain('"before":"two","after":"three"');
  expect(history).not.toContain("PRIVATE PASSWORD");
  const replacement = await env.createPost({ slug: "one" });
  expect((await api("posts/slug/one", "")).data.data.id).toBe(replacement.id);
  env.d1.sqlite.exec(
    "UPDATE posts SET alias='old-alias',permalink='/old-path/' WHERE slug='three';" +
      "UPDATE posts SET alias='new-alias',permalink='/new-path' WHERE slug='three'",
  );
  for (const old of ["old-alias", "old-path"]) {
    const result = await api("posts/slug/" + old, "");
    expect(result.data.redirected).toBe(true);
    expect(result.data.data.id).toBe(a.id);
  }
});
test("permalinks with extensions, slashes and legacy prefixed aliases survive a new URL", async () => {
  const post = await env.createPost({ slug: "origin" });
  const update = (permalink: string, alias: string) => api("posts/" + post.id, owner, "PUT", { permalink, alias });
  expect((await update("/notes/one.html/", "/posts/past/")).status).toBe(200);
  for (const path of ["notes/one.html", "past"]) {
    const result = await api("posts/slug/" + encodeURIComponent(path), "");
    expect(result.data.data.id).toBe(post.id);
    expect(result.data.redirected).toBeUndefined();
  }
  expect((await update("/notes/another/", "new")).status).toBe(200);
  for (const path of ["notes/one.html", "past", "past.md"]) {
    const result = await api("posts/slug/" + encodeURIComponent(path), "");
    expect(result.data.redirected).toBe(true);
    expect(result.data.data.id).toBe(post.id);
  }
});
test("series exclude hidden drafts, follow events are per account and grouped without duplicates", async () => {
  const a = await env.createPost({ title: "first" }),
    b = await env.createPost({ title: "second" }),
    d = await env.createPost({ draft: 1, title: "private" });
  const series = { id: 0, version: "", title: "Course", summary: "intro", posts: [b.id, d.id, a.id] };
  const write = await admin("series", series);
  expect(write.status).toBe(200);
  expect((await admin("series")).data.data[0].posts).toEqual(series.posts);
  expect((await admin("series", { ...series, title: "other" })).status).toBe(409);
  expect((await reader("series/1", undefined, "")).data.data.posts.map((p: any) => p.id)).toEqual([2, 1]);
  expect((await reader("series/3", undefined, "")).data.data).toBeNull();
  for (const kind of ["post", "series", "posts", "moments"])
    expect(
      (await reader("follow", { id: kind.endsWith("s") && kind !== "series" ? 0 : 1, kind, enabled: true }))
        .status,
    ).toBe(200);
  expect((await reader("following")).data.data).toHaveLength(4);
  expect((await reader("unread")).data.unread).toBe(false);
  await api("posts/1", owner, "PUT", { content: "changed" });
  await api("moments", owner, "POST", { content: "public update" });
  const updates = (await reader("updates")).data.data;
  expect(updates).toHaveLength(2);
  expect(updates[0].kind).toBe("moment");
  expect((await reader("unread")).data.unread).toBe(true);
  await reader("seen", { through: updates[0].event });
  expect((await reader("unread")).data.unread).toBe(false);
  await api("posts/1", owner, "DELETE");
  expect((await reader("updates")).data.data).toHaveLength(1);
});
test("trash keeps a recoverable chapter while the rest of the series and change log remain editable", async () => {
  const [a, b, c] = await Promise.all(["Start", "Middle", "End"].map(title => env.createPost({ title })));
  const data = { id: 0, version: "", title: "Learn", summary: "private introduction", posts: [a.id, b.id, c.id] };
  const created = (await admin("series", data)).data;
  expect(created.success).toBe(true);
  await api("posts/" + b.id, owner, "DELETE");
  const reordered = [c.id, b.id, a.id];
  const saved = await admin("series", { ...data, id: created.id, version: created.version, posts: reordered });
  expect(saved.status).toBe(200);
  const journal = (await admin("journal")).data.data;
  expect(journal[0].changes).toEqual([
    { key: "posts", before: JSON.stringify(data.posts), after: JSON.stringify(reordered) },
  ]);
  expect(JSON.stringify(journal)).not.toContain(data.summary);
  const visible = async () =>
    (await reader("series/" + a.id, undefined, "")).data.data.posts.map((p: any) => p.id);
  expect(await visible()).toEqual([c.id, a.id]);
  const removed = (await admin("trash")).data.data[0];
  await admin("trash/restore", removed, "POST");
  expect(await visible()).toEqual([c.id, a.id]);
  await api("posts/" + b.id, owner, "PUT", { draft: false });
  expect(await visible()).toEqual(reordered);
  const other = await env.createPost({ title: "Other" });
  await api("posts/" + other.id, owner, "DELETE");
  expect((await admin("series", { ...data, title: "New", posts: [other.id] })).status).toBe(409);
});
test("album change history compares normalized photos without storing their addresses", async () => {
  const photos = [{ url: "/api/blob/hidden-key.png" }, { url: "/api/blob/secret-photo.png" }];
  const album = await api("albums", owner, "POST", { title: "Audit", photos });
  expect(album.status).toBe(200);
  const path = "albums/" + album.data.data.id;
  expect((await api(path, owner, "PUT", { title: "Edited", photos: photos.map(p => p.url) })).status).toBe(200);
  expect((await api(path, owner, "PUT", { photos: photos.toReversed() })).status).toBe(200);
  const log = (await admin("journal")).data.data;
  expect(log[1].changes.map((x: any) => x.key)).toEqual(["title"]);
  expect(log[0].changes[0].key).toBe("photos");
  expect(log[0].changes[0].before).not.toBe(log[0].changes[0].after);
  expect(JSON.stringify(log)).not.toContain("hidden-key");
  expect(JSON.stringify(log)).not.toContain("secret-photo");
});
test("a stale reader tab cannot list or change another signed-in account's records", async () => {
  await env.createPost({ title: "An article" });
  const uid = (await reader("state")).data.userId;
  const stale = (path: string, data?: object, viewer = uid + 1, cookie = member) =>
    env.requestJson("/api/reading/" + path, {
      method: data === undefined ? "GET" : "PUT",
      headers: { Cookie: cookie, "Content-Type": "application/json", "X-Shirine-Reader": String(viewer) },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
  expect((await stale("state", undefined, uid, "")).status).toBe(401);
  expect((await stale("state", undefined, uid)).status).toBe(200);
  expect((await stale("series/1", undefined, uid, "")).status).toBe(200);
  const history = (viewer: number) => env.requestJson("/api/user/history", {
    headers: { Cookie: member, "X-Shirine-Reader": String(viewer) },
  });
  const before = (await history(uid)).data.data;
  expect(before.records).toHaveLength(0);
  expect((await history(uid + 1)).status).toBe(409);
  expect((await env.requestJson("/api/user/checkin", {
    method: "POST", headers: { Cookie: member, "X-Shirine-Reader": String(uid + 1) },
  })).status).toBe(409);
  expect((await history(uid)).data.data).toEqual(before);
  for (const path of ["state", "unread", "account/ledger", "account/unlocks", "saved", "following", "updates", "progress"]) {
    const result = await stale(path);
    expect(result.status).toBe(409);
    expect(result.data.data).toBeUndefined();
  }
  expect((await stale("saved", { kind: "post", id: 1, enabled: true })).status).toBe(409);
  expect((await stale("follow", { kind: "posts", id: 0, enabled: true })).status).toBe(409);
  expect((await stale("seen", { through: 1 })).status).toBe(409);
  expect((await stale("progress", { id: 1, percent: 61 }, uid)).status).toBe(200);
  expect((await stale("progress", { id: 1, percent: 90 })).status).toBe(409);
  expect((await stale("progress", { id: 1, percent: 0 })).status).toBe(409);
  const state = (await reader("state?post=1")).data;
  expect(state.percent).toBe(61);
  expect(state.saved).toHaveLength(0);
  expect(state.follows).toHaveLength(0);
});
test("favorites and progress are private, use current content permissions and omit credentials", async () => {
  await env.createPost({ title: "first" });
  await env.createPost({ title: "blocked", permissionType: "points_required", requiredPoints: 2 });
  await env.createAlbum({ hidden: 1 });
  const favorite = { kind: "post", id: 1, enabled: true, folder: "技术" };
  expect((await reader("saved", favorite)).status).toBe(200);
  expect((await reader("saved", { ...favorite, kind: "album" })).status).toBe(409);
  expect((await reader("saved?folder=" + encodeURIComponent("技术"))).data.data).toHaveLength(1);
  expect((await reader("progress", { id: 2, percent: 66 })).status).toBe(404);
  expect((await reader("progress", { id: 1, percent: 66 })).status).toBe(200);
  expect((await reader("state?post=1")).data.percent).toBe(66);
  expect((await reader("saved", undefined, owner)).data.data).toEqual([]);
  expect((await reader("saved", undefined, "")).status).toBe(401);
  expect((await api("admin/editions/journal", member)).status).toBe(403);
  expect((await api("admin/editions/trash", member)).status).toBe(403);
  await api("posts/1", owner, "DELETE");
  expect((await reader("progress")).data.data).toHaveLength(0);
  expect((await reader("state?post=1")).data.percent).toBe(0);
  expect((await reader("progress", { id: 1, percent: 91 })).status).toBe(404);
  expect(one("SELECT percent FROM reading_positions WHERE post_id=1").percent).toBe(66);
  expect((await reader("saved")).data.data[0].title).toBe("");
  expect((await reader("progress", { id: 1, percent: 0 })).status).toBe(200);
  expect(one("SELECT count(*) AS n FROM reading_positions WHERE post_id=1").n).toBe(0);
});
