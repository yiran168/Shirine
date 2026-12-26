import { afterEach, beforeEach, expect, test } from "bun:test";
import { TestEnvironment } from "../helpers/test-env";
import { commentLink } from "../../shared/discussion";

let env: TestEnvironment;
beforeEach(() => { env = new TestEnvironment(); env.d1.sqlite.exec("PRAGMA foreign_keys=ON"); });
afterEach(() => env.close());
const base = "/api/discussions/";
function send(path: string, cookie = "", body?: unknown, method = body ? "POST" : "GET") {
  return env.requestJson(base + path, { method, headers: { Cookie: cookie, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined });
}
const reaction = (target: string, cookie: string, liked: unknown) => send(target + "/reaction", cookie, { liked }, "PUT");

test("body and comment likes are independent, idempotent and shown per viewer before expanding", async () => {
  const { cookie } = await env.createUser();
  const p = await env.createPost({ title: "微风", slug: "breeze" });
  const target = "post:" + p.id;
  const detail = async (Cookie = "") => (await env.requestJson("/api/posts/breeze", { headers: { Cookie } })).data.post;
  expect((await detail()).interaction.comments).toBe(0);
  for (let i = 0; i < 2; i++) {
    expect((await reaction(target, cookie, true)).data).toMatchObject({ likes: 1, liked: true, comments: 0 });
  }
  expect((await reaction(target, "", true)).data.likes).toBe(2);
  expect((await reaction(target, "", false)).data.likes).toBe(1);
  expect((await reaction(target, cookie, 1)).status).toBe(400);
  const id = (await send(target, cookie, { content: "first" })).data.id;
  expect((await send(target + "/likes/" + id, "", { liked: true }, "PUT")).data.likes).toBe(1);
  expect((await detail()).interaction).toMatchObject({ likes: 1, liked: false, comments: 1 });
  expect((await detail(cookie)).interaction).toMatchObject({ likes: 1, liked: true, comments: 1 });
  const compact = (await send(target + "?view=summary", cookie)).data;
  expect(compact.interaction).toMatchObject({ likes: 1, liked: true, comments: 1 });
  expect(compact.data).toBeUndefined();
  expect(compact.title).toBe("微风");
  const guest = (await send(target)).data;
  expect(guest.title).toBe("微风");
  expect(guest.data[0]).toMatchObject({ mine: false, liked: true });
  expect(guest.data[0].userId).toBeUndefined();
  expect((await send(target, cookie)).data.data[0]).toMatchObject({ mine: true, liked: false });
  const owner = await env.createSuperadmin();
  const activity = async () => (await env.requestJson("/api/admin/stats?activity=1",
    { headers: { Cookie: owner.cookie } })).data.overview.activity.filter((item: any) => item.kind === "likes");
  expect((await activity())[0].total).toBe(1);
  expect((await reaction(target, cookie, false)).data.likes).toBe(0);
  expect(await activity()).toEqual([]);
});

test("audio-first posts and moments keep the track name in comment links and previews", async () => {
  const member = await env.createUser();
  const owner = await env.createSuperadmin();
  const content = ':audio-reader[山间小调]{src="/api/blob/audio/' + "a".repeat(230) + '.wav"}';
  await env.createPost({ slug: "melody", content, description: "" });
  const metadata = (await env.requestJson("/api/posts?view=metadata")).data.data;
  expect(metadata[0].excerpt).toBe("♫ 山间小调");
  env.d1.sqlite.query("INSERT INTO moments(content) VALUES (?)").run(content);
  const key = "moment:1";
  expect((await send(key, member.cookie, { content: "好听" })).status).toBe(201);
  const list = (await send(key, member.cookie)).data;
  const activity = (await send("activity", member.cookie)).data.data;
  const moderation = (await send("moderation?target=" + key, owner.cookie)).data.data;
  for (const item of [list, activity[0], moderation[0]]) expect(item.title).toBe("♫ 山间小调");
  expect(commentLink(activity[0])).toBe("/moments/1/#discussion-moment:1-comment-" + list.data[0].id);
});

test("conversation view follows replies across pages without including unrelated or queued comments", async () => {
  const { cookie } = await env.createUser();
  const db = env.d1.sqlite;
  db.exec("INSERT INTO moments(content) VALUES ('first'),('second')");
  db.exec("INSERT INTO discussion_threads(key,moment_id) VALUES('moment:1',1),('moment:2',2)");
  const add = db.query("INSERT INTO discussion_comments(thread_key,content,parent_id,pinned,created_at) VALUES(?,?,?,?,?)");
  for (let id = 1; id <= 26; id++) {
    const parent = id === 1 || id === 3 ? null : id === 2 || id === 4 ? 1 : id - 1;
    add.run("moment:1", "comment " + id, parent, id === 25 ? 1 : 0, 100);
  }
  add.run("moment:2", "other source", 1, 0, 100);
  db.exec("INSERT INTO discussion_queue(thread_key,guest_name,parent_id,content) VALUES('moment:1','anonymous',2,'private')");
  const list = async (query = "") => (await send("moment:1?conversation=19" + query, cookie)).data;
  const first = await list();
  expect(first.total).toBe(25);
  expect(first.interaction.comments).toBe(26);
  expect(first.data).toHaveLength(20);
  expect(first.data[0]).toMatchObject({ id: 1, hasReplies: true });
  expect(first.data.map((c: any) => c.id).slice(0, 4)).toEqual([1, 2, 4, 5]);
  const next = await list("&focus=26&sort=popular");
  expect(next.page).toBe(2);
  expect(next.data.map((c: any) => c.id)).toEqual([22, 23, 24, 25, 26]);
  expect(next.data.at(-1).hasReplies).toBe(false);
  expect((await list("&page=99")).page).toBe(2);
  expect((await send("moment:2?conversation=19")).status).toBe(404);
  expect((await send("moment:1?conversation=0")).status).toBe(400);
  expect((await send("moment:1?conversation=27")).status).toBe(404);
  db.exec("UPDATE discussion_comments SET deleted=1,content='' WHERE id=1");
  expect((await list()).data[0]).toMatchObject({ deleted:true, content:"" });
  db.exec("UPDATE moments SET draft=1 WHERE id=1");
  expect((await send("moment:1?conversation=19", cookie)).status).toBe(403);
});

test("activity links use the correct source and hide drafts, revoked gates and pending messages", async () => {
  const writer = await env.createUser("writer"), reader = await env.createUser("reader"), admin = await env.createSuperadmin();
  const p = await env.createPost({ title: "初雪", slug: "note/初雪" });
  const key = "post:" + p.id;
  const id = (await send(key, writer.cookie, { content: "mine" })).data.id;
  const replyId = (await send(key, reader.cookie, { content: "your reply", parentId: id })).data.id;
  await send(key, writer.cookie, { content: "self", parentId: id });
  expect((await send("activity")).status).toBe(401);
  const replies = async () => (await send("activity?view=replies", writer.cookie)).data.data;
  const mine = async () => (await send("activity", writer.cookie)).data.data;
  expect(await replies()).toHaveLength(1);
  expect((await replies())[0]).toMatchObject({ id: replyId, target: key, title: "初雪", slug: p.slug });
  expect(commentLink((await replies())[0])).toBe("/posts/note/" + encodeURIComponent("初雪") + "/#discussion-" + key + "-comment-" + replyId);
  expect(await mine()).toHaveLength(2);
  expect((await send("activity?before=bad", writer.cookie)).status).toBe(400);
  await send("moderation/settings", admin.cookie, { mode: "all" }, "PUT");
  expect((await send(key, reader.cookie, { content: "pending", parentId: id })).status).toBe(202);
  expect(await replies()).toHaveLength(1);
  for (const change of ["draft=1", "draft=0,permission_type='points_required',required_points=10", "permission_type='public',password='new'"]) {
    env.d1.sqlite.exec("UPDATE posts SET " + change);
    expect(await replies()).toEqual([]);
    expect(await mine()).toEqual([]);
    expect((await reaction(key, writer.cookie, true)).status).toBe(403);
  }
  env.d1.sqlite.exec("UPDATE posts SET password=''");
  await send(key + "/policy", admin.cookie, { policy: "off" }, "PUT");
  expect(await replies()).toEqual([]);
  expect((await reaction(key, writer.cookie, true)).status).toBe(403);
  expect((await env.requestJson("/api/posts/slug/" + encodeURIComponent(p.slug))).data.post?.interaction).toBeUndefined();
});

test("authors can withdraw only their own published comments, leaving context without the removed body", async () => {
  const author = await env.createUser("author"), other = await env.createUser("other");
  const target = "post:" + (await env.createPost()).id, wrong = "post:" + (await env.createPost()).id;
  const id = (await send(target, author.cookie, { content: "old words" })).data.id;
  await send(target, other.cookie, { content: "preserve", parentId: id });
  await send(target + "/likes/" + id, other.cookie, { liked: true }, "PUT");
  const remove = (cookie: string, key = target) => send(key + "/comments/" + id, cookie, undefined, "DELETE");
  expect((await remove("")).status).toBe(401);
  expect((await remove(other.cookie)).status).toBe(404);
  expect((await remove(author.cookie, wrong)).status).toBe(404);
  expect((await send(target)).data.data[1].likes).toBe(1);
  expect((await remove(author.cookie)).status).toBe(200);
  const state = (await send(target)).data;
  expect(state.interaction.comments).toBe(1);
  expect(state.data[0]).toMatchObject({ content: "preserve", parentDeleted: true });
  expect(state.data[1]).toMatchObject({ content: "", deleted: true, likes: 0, mine: false });
  expect(JSON.stringify(state)).not.toContain("old words");
  expect((await send("activity?view=replies", author.cookie)).data.data).toHaveLength(0);
});

test("moderation narrows to a single source, including moment, album and pending queues", async () => {
  const owner = await env.createSuperadmin(), reader = await env.createUser("reader");
  const album = await env.createAlbum({ title: "海边" });
  env.d1.sqlite.exec("INSERT INTO moments(content) VALUES ('晨间随笔'),('another')");
  const keys = ["moment:1", "moment:2", "album:" + album.id];
  for (const key of keys) {
    expect((await send(key, reader.cookie, { content: "same" })).status).toBe(201);
    expect((await reaction(key, reader.cookie, true)).status).toBe(200);
  }
  for (const key of keys) {
    const filtered = (await send("moderation?target=" + key, owner.cookie)).data.data;
    expect(filtered).toHaveLength(1);
    expect(filtered[0].target).toBe(key);
  }
  expect((await send("moderation?target=moment:1%", owner.cookie)).status).toBe(400);
  const activity = (await send("activity", reader.cookie)).data.data;
  expect(activity.map((item: any) => item.title)).toEqual(["海边", "another", "晨间随笔"]);
  expect(commentLink(activity[0])).toStartWith("/albums/id/" + album.id + "/#discussion-album:");
  expect(commentLink(activity[1])).toStartWith("/moments/2/#discussion-moment:2-comment-");
  const feed = (await env.requestJson("/api/moments", { headers: { Cookie: reader.cookie } })).data.data;
  expect(feed[0].interaction).toMatchObject({ liked: true, likes: 1, comments: 1 });
  const summaries = async (Cookie = "") => (await env.requestJson("/api/moments?view=interactions",
    { headers: { Cookie } })).data.data;
  expect((await summaries(reader.cookie))["moment:2"]).toMatchObject({ likes: 1, liked: true, comments: 1 });
  expect((await summaries())["moment:2"]).toMatchObject({ likes: 1, liked: false, comments: 1 });
  env.d1.sqlite.exec("UPDATE moments SET draft=1 WHERE id=2");
  expect((await summaries(reader.cookie))["moment:2"]).toBeUndefined();
  expect((await summaries(owner.cookie))["moment:2"].likes).toBe(1);
  expect((await send("moment:2?view=summary", reader.cookie)).status).toBe(403);
  env.d1.sqlite.exec("UPDATE moments SET draft=0 WHERE id=2");
  const publicAlbum = (await env.requestJson("/api/albums/" + album.id)).data.data;
  expect(publicAlbum.interaction).toMatchObject({ liked: false, likes: 1, comments: 1 });
  await send("moderation/settings", owner.cookie, { mode: "all" }, "PUT");
  expect((await send(keys[1], reader.cookie, { content: "queued" })).status).toBe(202);
  expect((await send("moderation?view=pending&target=moment:1", owner.cookie)).data.data).toHaveLength(0);
  expect((await send("moderation?view=pending&target=moment:2", owner.cookie)).data.data).toHaveLength(1);
  await send(keys[1] + "/policy", owner.cookie, { policy: "login_required" }, "PUT");
  expect((await reaction(keys[1], "", true)).status).toBe(401);
  env.d1.sqlite.exec("DELETE FROM moments WHERE id=2");
  expect(env.d1.sqlite.query("SELECT * FROM discussion_reactions WHERE thread_key='moment:2'").all()).toHaveLength(0);
});
