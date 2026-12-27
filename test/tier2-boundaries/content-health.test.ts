import { afterEach, beforeEach, test, expect, spyOn } from "bun:test";
import { TestEnvironment } from "../helpers/test-env";
let env: TestEnvironment, cookie: string, reader: string;
let reset: () => void, requests: string[], response: unknown;
const service = {
  aiApiUrl: "https://ai.example/v1",
  aiApiKey: "test-only-key",
  aiModel: "test-maintenance",
  aiEnabled: true,
};
const path = "/api/admin/editions/health";
const call = (url: string, body?: unknown, Cookie = cookie) =>
  env.requestJson(path + url, {
    method: body ? "POST" : "GET",
    headers: { Cookie, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
const update = (fields: object) =>
  env.requestJson("/api/config/system", {
    method: "PUT",
    headers: { Cookie: cookie, "Content-Type": "application/json" },
    body: JSON.stringify(fields),
  });
const value = (sql: string) => env.d1.sqlite.query(sql).get() as any;
const original =
  "A useful guide to building a small shelf.\n\nhttps://sample.example/guide\n" +
  "token=do-not-send\n\n::: login\nunpublished memo ![a](https://restricted.example/secret.png)\n:::";
beforeEach(async () => {
  env = new TestEnvironment();
  cookie = (await env.createSuperadmin()).cookie;
  reader = (await env.createUser("visitor")).cookie;
  await env.createPost({ title: "A guide", content: original, tags: '["DIY"]' });
  await env.createPost({ title: " A Guide ", content: "newer" });
  await env.createPost({
    title: "Premium",
    content: "Do not send me",
    permissionType: "points_required",
    requiredPoints: 1,
  });
  await env.createPost({ title: "Draft", draft: 1 });
  env.d1.sqlite.exec(`UPDATE posts SET updated_at=unixepoch()-200*86400 WHERE id=1;
    INSERT INTO discussion_threads(key,policy,post_id) VALUES('post:1','public',1),('post:2','login_required',2);
    INSERT INTO discussion_comments(thread_key,content,deleted,guest_name) VALUES('post:1','Which tools? contact@example.com 13900012345',0,'guestname'),
      ('post:1','deleted comment?',1,''),('post:2','members only question?',0,'');
    INSERT INTO discussion_queue(thread_key,content) VALUES('post:1','pending question?');`);
  requests = [];
  response = {
    notes: ["Verify a detail"],
    supplement: "## Reader questions\n\nWhat tools? Check the supply list.",
  };
  const mock = spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    expect(String(url)).toBe("https://ai.example/v1/chat/completions");
    requests.push(String(init?.body));
    return Response.json({ choices: [{ message: { content: JSON.stringify(response) }, finish_reason: "stop" }] });
  });
  reset = () => mock.mockRestore();
});
afterEach(() => {
  reset?.();
  env.close();
});

test("external checks exclude private hosts, credentials, provider URLs and media links", async () => {
  const body = [
    "https://vendor.example/public",
    "https://internal.lan/details",
    "https://127.0.0.1/a",
    "https://name:code@vendor.example/private",
    "https://bucket.r2.dev/image.png",
    "https://img.example/api/blob/secret.jpg",
    "https://cdn.example/avatar?sig=signed",
    "https://test.example:8443/api",
    "https://[::1]/private",
  ].join("\n\n");
  env.d1.sqlite.query("UPDATE posts SET content=? WHERE id=2").run(body);
  expect((await call("/2")).data.data.remote).toEqual(["https://vendor.example/public"]);
  expect(requests).toHaveLength(0);
});
test("maintenance discovers stale articles, candidate duplicates and public questions locally", async () => {
  expect((await call("", undefined, reader)).status).toBe(403);
  expect((await call("")).data.data.map((r: any) => r.id)).toEqual([3, 2, 1]);
  expect((await call("?filter=old&days=180")).data.data.map((r: any) => r.id)).toEqual([1]);
  expect((await call("?filter=duplicate")).data.data.map((r: any) => r.id)).toEqual([2, 1]);
  expect((await call("?filter=question")).data.data.map((r: any) => r.id)).toEqual([1]);
  expect((await call("/2")).data.data.questions).toEqual([]);
  expect((await call("/3")).data.data).toMatchObject({ excerpt: "", questions: [], origin: "" });
  expect((await call("/4")).status).toBe(404);
  expect((await call("/3/propose", { revision: "", consent: "wrong" })).status).toBe(409);
  expect(requests).toHaveLength(0);
});
test("a preview is bound to the exact sanitized source, public comments, provider and model", async () => {
  expect((await update(service)).status).toBe(200);
  const data = (await call("/1")).data.data;
  expect(data.origin).toBe("https://ai.example");
  expect(data.remote).toEqual(["https://sample.example/guide"]);
  expect(data.questions.length).toBe(1);
  expect(requests).toHaveLength(0);
  const input = { consent: data.consent, revision: data.revision };
  const result = await call("/1/propose", input);
  expect(result.status).toBe(200);
  expect(result.data.data).toEqual(response);
  for (const text of [
    "unpublished memo",
    "guestname",
    "deleted comment",
    "pending question",
    "contact@example",
    "13900012345",
    "restricted.example",
    "do-not-send",
    "sample.example",
    "members only question",
    "test-only-key",
  ])
    expect(requests[0]).not.toContain(text);
  expect(requests[0]).toContain("Which tools?");
  expect(requests[0]).toContain("A useful guide");
  env.d1.sqlite.exec("UPDATE discussion_comments SET content='changed?' WHERE id=1");
  expect((await call("/1/propose", input)).status).toBe(409);
  const next = (await call("/1")).data.data;
  await update({ ...service, aiModel: "changed-model" });
  expect((await call("/1/propose", { ...input, consent: next.consent })).status).toBe(409);
  expect(requests.length).toBe(1);
  expect(value("SELECT count(*) n FROM editor_drafts").n).toBe(0);
});
test("the suggestion cannot mutate the live post, issue commands, overwrite drafts or ignore an intervening edit", async () => {
  await update(service);
  const { revision, consent } = (await call("/1")).data.data;
  response = { notes: ["Issue"], supplement: "![injected](https://example.org/tracker)" };
  expect((await call("/1/propose", { revision, consent })).status).toBe(502);
  expect((await call("/1/draft", { revision, supplement: "<script></script>" })).status).toBe(400);
  const input = { revision, supplement: "## Corrected notes\n\nLocal draft only" };
  expect((await call("/1/draft", input)).status).toBe(200);
  expect((await call("/1/draft", { ...input, supplement: "another message" })).status).toBe(409);
  expect(value("SELECT content FROM posts WHERE id=1").content).toBe(original);
  expect(JSON.parse(value("SELECT document FROM editor_drafts WHERE slot='1'").document)).toMatchObject({
    content: original + "\n\n" + input.supplement,
    tags: "DIY",
    title: "A guide",
  });
  expect((await call("/1")).data.data.draft).toBe(true);
  env.d1.sqlite.exec("DELETE FROM editor_drafts;UPDATE posts SET content='changed' WHERE id=1");
  expect((await call("/1/draft", input)).status).toBe(409);
  expect((await call("/3/draft", { ...input, revision: "" })).status).toBe(409);
  expect(value("SELECT count(*) n FROM editor_drafts").n).toBe(0);
});
