import { afterEach, beforeEach, expect, test } from "bun:test";
import { TestEnvironment } from "../helpers/test-env";

const api = "/api/discussions";
const inbox = api + "/moderation";
const message = { name: "访客", content: "第一条留言", images: [] };
let env: TestEnvironment, path: string, admin: string, member: string, memberId: number, adminId: number;
const headers = (cookie = "") => ({ "Content-Type": "application/json", Cookie: cookie });
const send = (url: string, body: object, cookie = "", method = "POST") =>
  env.requestJson(url, { method, headers: headers(cookie), body: JSON.stringify(body) });
const read = (url: string, cookie = "") => env.requestJson(url, { headers: headers(cookie) });
const setMode = (mode: string) => send(inbox + "/settings", { mode }, admin, "PUT");
const batch = (action: string, ...ids: number[]) => send(inbox + "/batch", { action, ids }, admin);
const list = async (filter: string) => (await read(inbox + "?view=" + filter, admin)).data.data;
const summary = async () => (await read(inbox + "/summary", admin)).data.summary;

beforeEach(async () => {
  env = new TestEnvironment();
  env.d1.sqlite.exec("PRAGMA foreign_keys=ON");
  const staff = await env.createSuperadmin();
  const user = await env.createUser();
  path = api + "/post:" + (await env.createPost({ title: "浅蓝色的天空", slug: "blue" })).id;
  admin = staff.cookie;
  adminId = staff.id;
  member = user.cookie;
  memberId = user.id;
});
afterEach(() => env.close());

test("plain comments and queued replies accept omitted images and still reject empty or malformed input", async () => {
  const first = await send(path, { name: "访客", content: "纯文字评论" });
  expect(first.status).toBe(201);
  expect((await setMode("all")).status).toBe(200);
  expect((await send(path, { content: "回复", parentId: first.data.id }, member)).status).toBe(202);
  const pending = await list("pending");
  expect(pending[0]).toMatchObject({ images: [], content: "回复", parentId: first.data.id });
  expect((await send(path, { name: "无内容", content: " " })).status).toBe(400);
  expect((await send(path, { ...message, images: null })).status).toBe(400);
  expect((await send(path, { ...message, images: "invalid" })).status).toBe(400);
});

test("review queue remains private until approval, is visible to staff by source and cannot be published twice", async () => {
  expect(await summary()).toEqual({ mode: "direct", published: 0, unanswered: 0, pending: 0, muted: 0, pinned: 0 });
  expect((await setMode("guests")).status).toBe(200);
  const submitted = await send(path, { ...message, images: ["https://images.example.org/test.webp"] });
  expect(submitted.status).toBe(202);
  expect(submitted.data).toEqual({ success: true, pending: true });
  expect((await read(path)).data.total).toBe(0);
  const pending = await list("pending&kind=post&q=" + encodeURIComponent("浅蓝"));
  expect(pending).toHaveLength(1);
  expect(pending[0]).toMatchObject({ slug: "blue", pending: true, content: message.content, role: "guest" });
  expect(await list("pending&kind=album")).toEqual([]);
  const id = pending[0].id;
  expect((await send(path, { ...message, parentId: id }, member)).status).toBe(400);
  expect((await send(path + "/likes/" + id, { liked: true }, member, "PUT")).data.success).toBe(false);
  expect((await send(path, { ...message, content: "registered" }, member)).status).toBe(201);
  expect((await read(path)).data.total).toBe(1);
  const outcomes = await Promise.all([batch("approve", id, id), batch("approve", id)]);
  expect(outcomes.map(r => r.data.affected).sort()).toEqual([0, 1]);
  expect((await summary()).pending).toBe(0);
  const published = (await read(path)).data;
  expect(published.total).toBe(2);
  expect(published.data.find((r: any) => r.content === message.content).images).toEqual(["https://images.example.org/test.webp"]);
  expect(published.data.some((r: any) => r.userId || r.mutedUntil || r.handled)).toBe(false);
});

test("approval rechecks thread permissions and removed parents, blocked entries stay reviewable", async () => {
  const first = await send(path, message);
  await setMode("guests");
  await send(path, { ...message, parentId: first.data.id });
  await send(path, message);
  const [root, child] = await list("pending");
  await send(path + "/policy", { policy: "login_required" }, admin, "PUT");
  expect((await batch("approve", root.id, child.id)).data.skipped).toBe(2);
  await batch("remove", first.data.id);
  await send(path + "/policy", { policy: "public" }, admin, "PUT");
  expect((await batch("approve", root.id, child.id)).data.affected).toBe(1);
  expect((await list("pending"))[0]).toMatchObject({ id: child.id, parentDeleted: true, parentText: null });
  expect((await batch("reject", child.id)).data.affected).toBe(1);
  expect((await summary()).pending).toBe(0);
});

test("mute only affects commenting, remains reversible, expires and is checked again before publishing", async () => {
  await setMode("all");
  expect((await send(path, message, member)).status).toBe(202);
  const item = (await list("pending"))[0];
  expect(item.userId).toBe(memberId);
  const mute = (id: number, days: number) => send(inbox + "/mutes/" + id, { days }, admin, "PUT");
  expect((await mute(adminId, 7)).status).toBe(400);
  expect((await mute(memberId, -1)).status).toBe(400);
  expect((await mute(memberId, 7)).status).toBe(200);
  expect((await send(path, message, member)).data.code).toBe("DISCUSSION_MUTED");
  expect((await read(path, member)).data.authenticated).toBe(true);
  expect((await read(inbox + "/mutes", admin)).data.data[0].userId).toBe(memberId);
  expect((await summary()).muted).toBe(1);
  expect((await batch("approve", item.id)).data.skipped).toBe(1);
  await mute(memberId, 0);
  expect((await batch("approve", item.id)).data.affected).toBe(1);
  await mute(memberId, 1);
  env.d1.sqlite.exec("UPDATE discussion_mutes SET until_at=unixepoch()-1");
  expect((await summary()).muted).toBe(0);
  expect((await send(path, message, member)).status).toBe(202);
  expect((await send(path, message, admin)).status).toBe(201);
});

test("reply inbox distinguishes resolutions from actual staff replies and reopens when a reply is deleted", async () => {
  const first = (await send(path, message)).data.id;
  const second = (await send(path, { ...message, parentId: first }, member)).data.id;
  expect((await summary()).unanswered).toBe(2);
  expect((await batch("handled", first, second)).data.affected).toBe(2);
  expect(await list("unanswered")).toEqual([]);
  expect((await list("handled"))).toHaveLength(2);
  await batch("reopen", first);
  const reply = (await send(path, { ...message, parentId: first, content: "已解决" }, admin)).data.id;
  expect((await summary()).unanswered).toBe(0);
  expect((await list("answered"))[0].id).toBe(first);
  expect((await batch("handled", reply, first)).data.skipped).toBe(2);
  await batch("remove", reply);
  expect((await list("unanswered"))[0].id).toBe(first);
  expect((await list("deleted"))[0].content).toBe("");
  await batch("remove", first);
  const child = (await read(path)).data.data.find((r: any) => r.id === second);
  expect(child.parentExcerpt).toBeNull();
  expect(child.parentDeleted).toBe(true);
  expect((await list("published"))[0].parentText).toBeNull();
});

test("pagination and direct focus respect pinning, chronological ties and likes", async () => {
  const id = (await send(path, message)).data.id;
  const key = path.split("/").pop()!;
  for (let i = 1; i < 43; i++) {
    await env.d1.prepare("INSERT INTO discussion_comments(thread_key,guest_name,content) VALUES(?,?,?)")
      .bind(key, "guest", String(i)).run();
  }
  env.d1.sqlite.exec("UPDATE discussion_comments SET created_at=123");
  await send(inbox + "/" + (id + 1), { pinned: true }, admin, "PUT");
  await send(path + "/likes/" + id, { liked: true }, member, "PUT");
  for (const sort of ["latest", "oldest", "popular"]) {
    const pages = await Promise.all([1,2,3].map(p => read(path + "?sort=" + sort + "&page=" + p)));
    const ordered = pages.flatMap(p => p.data.data.map((c: any) => c.id));
    expect(ordered).toHaveLength(43);
    expect(ordered[0]).toBe(id + 1);
    expect(ordered[1]).toBe(sort === "latest" ? id + 42 : id);
    for (const index of [0,1,19,20,39,40,42]) {
      const focused = (await read(path + "?sort=" + sort + "&focus=" + ordered[index])).data;
      expect(focused.page).toBe(Math.floor(index / 20) + 1);
      expect(focused.data[index % 20].id).toBe(ordered[index]);
    }
  }
});

test("only admins can view or manage the inbox, operations and filter values are bounded", async () => {
  for (const url of [inbox, inbox + "?view=pending", inbox + "/summary", inbox + "/mutes"]) {
    expect((await read(url)).status).toBe(401);
    expect((await read(url, member)).status).toBe(403);
  }
  expect((await send(inbox + "/settings", { mode: "all" }, member, "PUT")).status).toBe(403);
  expect((await send(inbox + "/batch", { action: "approve", ids: [1] }, member)).status).toBe(403);
  expect((await send(inbox + "/mutes/" + memberId, { days: 0 }, member, "PUT")).status).toBe(403);
  expect((await read(inbox + "?view=unknown", admin)).status).toBe(400);
  expect((await read(inbox + "?kind=unknown", admin)).status).toBe(400);
  expect((await setMode("unknown")).status).toBe(400);
  expect((await batch("unknown", 1)).status).toBe(400);
  expect((await batch("approve", 0)).status).toBe(400);
  expect((await batch("remove", ...Array(31).fill(1))).status).toBe(400);
});
