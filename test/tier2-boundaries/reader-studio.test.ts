import { afterEach, beforeEach, expect, it, spyOn } from "bun:test";
import { createTestEnv, type TestEnvironment, type CreatedUser } from "../helpers/test-env";
import { expandBlocks } from "../../server/src/routes/library";
import { captureCloud } from "../../server/src/core/cloud-metrics";
import { scheduledStudio } from "../../server/src/core/studio";
import { initialPlan } from "../../server/src/core/model-budget";
import { rowDelays } from "../../client/src/utils/viewport-reveal";
import { fitImage } from "../../client/src/utils/batch-image";
import { blocks } from "../../client/src/utils/merge-writing";
let env: TestEnvironment, admin: CreatedUser, user: CreatedUser, other: CreatedUser;
beforeEach(async () => {
  env = createTestEnv();
  admin = await env.createSuperadmin();
  user = await env.createUser();
  other = await env.createUser("another");
  env.d1.sqlite.exec(`INSERT INTO posts(id,title,content,slug,draft,permission_type) VALUES
    (1,'Sun','Visible','sun',0,'public'),
    (2,'Moon','Hidden','moon',0,'login_required'),
    (3,'Stars','xxx','stars',0,'points_required'),
    (4,'Pending','Draft','pending',1,'public'),
    (5,'Public body','Hello'||char(10)||'::: login'||char(10)||'Private paragraph'||char(10)||':::','part',0,'public'),
    (6,'Second','[First](/posts/sun/)','second',0,'public')`);
});
afterEach(() => env.close());
const call = (path: string, data?: unknown, who: CreatedUser | null = admin, method = data ? "PUT" : "GET") =>
  env.requestJson("/api/" + path, {
    method,
    headers: { "Content-Type": "application/json", ...(who ? { Cookie: who.cookie } : {}) },
    body: JSON.stringify(data),
  });
const reader = (data?: unknown, who: CreatedUser | null = user, id = 1) =>
  call("reader-tools/post/" + id, data, who);
it("keeps private marks, paragraph reports, recent history and update logs separate", async () => {
  const mark = { action: "note", excerpt: "Visible", note: "Mine" };
  expect((await reader(mark)).status).toBe(200);
  expect((await reader(mark, null)).status).toBe(401);
  expect((await reader(undefined, null, 2)).status).toBe(404);
  expect((await reader(mark, user, 3)).status).toBe(404);
  expect((await reader(mark, user, 4)).status).toBe(404);
  expect((await reader(undefined, other)).data.data.marks).toEqual([]);
  expect((await reader()).data.data.links.map((s: any) => s.id)).toEqual([6]);
  expect((await reader({ ...mark, action: "report" })).status).toBe(200);
  expect((await call("reader-tools/reports", undefined, user)).status).toBe(403);
  const reports = (await call("reader-tools/reports")).data.data;
  expect(reports.length).toBe(1);
  expect((await call("reader-tools/reports/" + reports[0].id, {})).status).toBe(200);
  expect((await reader()).data.data.marks[0].status).toBe("resolved");
  const note = { action: "release", details: "+ A change", version: "2", summary: "Updates" };
  expect((await reader(note)).status).toBe(403);
  expect((await reader(note, admin)).status).toBe(200);
  expect((await reader(undefined, null)).data.data.notes[0].version).toBe("2");
  const history = (body?: object, who = user) => call("reader-tools/trail", body, who);
  expect((await history({ key: "post:1" })).status).toBe(200);
  expect((await history(undefined, other)).data.data).toHaveLength(0);
  expect((await history()).data.data[0].title).toBe("Sun");
  env.d1.sqlite.exec("UPDATE posts SET draft=1 WHERE id=1");
  expect((await history()).data.data[0].title).toBeUndefined();
  expect((await history({ key: "all", remove: true })).status).toBe(200);
  expect((await history()).data.data).toHaveLength(0);
  expect((await call("reader-tools/messages", undefined, user)).status).toBe(200);
});
it("checks membership, attempt count, ballot choices and close time on the server", async () => {
  const setup = {
    action: "poll",
    question: "Pick",
    choices: ["a", "b"],
    deadline: Math.floor(Date.now() / 1000) + 900,
    members: true,
  };
  expect((await reader(setup, admin)).status).toBe(200);
  const vote = { action: "vote", poll: (await reader()).data.data.poll.id, selected: [1] };
  expect((await reader(vote, null)).status).toBe(409);
  expect((await reader({ ...vote, selected: [0, 1] })).status).toBe(409);
  expect((await reader(vote)).status).toBe(200);
  expect((await reader(vote)).status).toBe(409);
  expect((await reader(undefined, other)).data.data.poll.totals).toEqual([0, 1]);
  await reader({ action: "close", poll: vote.poll }, admin);
  expect((await reader(vote, other)).status).toBe(409);
});
it("isolates private templates, limits public blocks and consumes one-time review invites", async () => {
  const library = "admin/library";
  for (const kind of ["block", "template", "snippet"])
    expect((await call(library, { kind, name: "template", value: "Original" })).status).toBe(200);
  expect((await call(library, { kind: "block", name: "unsafe", value: "::: login" })).status).toBe(400);
  expect(await expandBlocks(env.env.DB, "{{shirine:1}}")).toBe("Original");
  expect((await call(library, undefined, user)).status).toBe(403);
  const share = async () =>
    call(library + "/invite", { id: 4, hours: 1, views: 1, password: "local-test" }, admin, "POST");
  const open = (token: string, password = "local-test") => call("invites", { token, password }, null, "POST");
  const { token } = (await share()).data;
  expect((await open(token, "wrong")).status).toBe(403);
  expect((await open(token)).data.data.body).toBe("Draft");
  expect((await open(token)).status).toBe(403);
  const second = (await share()).data.token;
  env.d1.sqlite.exec("UPDATE posts SET content='New' WHERE id=4");
  expect((await open(second)).status).toBe(403);
  const third = (await share()).data.token;
  env.d1.sqlite.exec("UPDATE users SET role='admin',workspace_access='edit' WHERE role='superadmin'");
  expect((await open(third)).status).toBe(403);
});
it("uses validated AI sources, meters fallback and withdraws stale translations", async () => {
  const path = "admin/studio";
  expect((await call(path, undefined, user)).status).toBe(403);
  const a = (await call(path + "/sources")).data.data.map((x: any) => x.id);
  expect(a.sort()).toEqual([1, 6]);
  env.d1.sqlite.exec(
    `INSERT INTO system_configs(key,value) VALUES('ai_config','{"apiUrl":"https://ai.example/v1","apiKey":"fake-test-key"}')`,
  );
  const plan = {
    ...initialPlan,
    models: { translate: "one" },
    backup: "two",
    budget: 2,
    rate: 1,
    weekly: ["weekly"],
  };
  expect((await call(path + "/plan", { plan, previous: initialPlan })).status).toBe(200);
  expect((await call(path + "/plan", { plan, previous: initialPlan })).status).toBe(409);
  const inputs: any[] = [];
  const mock = spyOn(globalThis, "fetch").mockImplementation(async (_, init) => {
    const data = JSON.parse(String(init?.body));
    inputs.push(data);
    if (data.model === "one") return new Response("", { status: 503 });
    return Response.json({
      choices: [{ message: { content: JSON.stringify({ text: "公開" }) }, finish_reason: "stop" }],
    });
  });
  try {
    const generate = (sources: number[]) =>
      call(path + "/generate", { task: "translate", language: "ja", sources, question: "" });
    expect((await generate([5])).status).toBe(422);
    expect(inputs.length).toBe(0);
    expect((await generate([1])).status).toBe(200);
    expect(inputs.map((i) => i.model)).toEqual(["one", "two"]);
    expect((await reader()).data.data.translations).toEqual({});
    const state = (await call(path)).data.data;
    expect(state.usage).toHaveLength(2);
    const review = { state: "approved", revision: 1, content: "公開" };
    expect((await call(path + "/review/1", review)).status).toBe(200);
    expect((await call(path + "/review/1", review)).status).toBe(409);
    expect((await reader()).data.data.translations.ja).toBe("公開");
    env.d1.sqlite.exec("UPDATE posts SET content='changed' WHERE id=1");
    expect((await reader()).data.data.translations).toEqual({});
    expect((await call(path)).data.data.list[0].stale).toBe(true);
    const now = Math.floor(Date.now() / 1000);
    await scheduledStudio(env.env, now);
    await scheduledStudio(env.env, now);
    expect(inputs).toHaveLength(3);
    expect((await call(path)).data.data.runs[0].status).toBe("done");
    expect(
      (await call(path + "/plan", { plan: { ...plan, budget: 0.001 }, previous: state.plan })).status,
    ).toBe(200);
    expect((await generate([1])).status).toBe(422);
    expect(inputs).toHaveLength(3);
  } finally {
    mock.mockRestore();
  }
});
it("attaches operations to staff only and aggregates provider usage without secrets", async () => {
  const path = "admin/ops";
  for (const suffix of ["", "/due", "/search?q=Sun"])
    expect((await call(path + suffix, undefined, user)).status).toBe(403);
  expect((await call(path + "/search?q=Sun")).data.data[0].title).toBe("Sun");
  expect((await call(path + "/limits", { requests: 15 })).status).toBe(200);
  Object.assign(env.env, {
    ANALYTICS_TOKEN: "just-a-fixture",
    ANALYTICS_ACCOUNT: "account",
    ANALYTICS_SCRIPT: "app",
  });
  const mock = spyOn(globalThis, "fetch").mockImplementation(async () =>
    Response.json({ data: { viewer: { accounts: [{ worker: [{ sum: { requests: 16, errors: 0 } }] }] } } }),
  );
  try {
    expect(await captureCloud(env.env)).toBe(true);
  } finally {
    mock.mockRestore();
  }
  const res = await call(path);
  expect(res.status).toBe(200);
  expect(JSON.stringify(res.data)).not.toContain("just-a-fixture");
  expect(JSON.parse(res.data.data.usage[0].payload).requests).toBe(16);
});
it("groups rows, bounds long delays, fits images and merges non-overlapping changes", () => {
  const delays = rowDelays([100, 102, 200, 300, 400, 500, 600]);
  expect(delays[0]).toBe(delays[1]);
  expect(delays.at(-1)).toBe(280);
  expect(fitImage(2048, 1024, 512)).toEqual([512, 256]);
  expect(fitImage(300, 200, 512)).toEqual([300, 200]);
  expect(blocks("A\nb\nc", "a\nb\nc", "a\nb\nC").flatMap((x) => x.value)).toEqual(["A", "b", "C"]);
  expect(blocks("A", "a", "B")[0].theirs).toEqual(["B"]);
});

it("auto-selects only public sources and never records a partial translation as complete", async () => {
  const path = "admin/studio";
  env.d1.sqlite.exec(
    `INSERT INTO system_configs(key,value) VALUES('ai_config','{"apiUrl":"https://ai.example/v1","apiKey":"test-key"}')`,
  );
  const text = "Sun。".repeat(2444) + "Sun。尾段资料";
  env.d1.sqlite.query("UPDATE posts SET content=? WHERE id=1").run(text);
  const inputs: any[] = [];
  let fail = false;
  const mock = spyOn(globalThis, "fetch").mockImplementation(async (_, init) => {
    const data = JSON.parse(String(init?.body));
    const input = JSON.parse(data.messages[1].content);
    inputs.push(input);
    if (fail && input.part === 2) return new Response("", { status: 503 });
    return Response.json({
      usage: { prompt_tokens: 7, completion_tokens: 4, cost_usd: 0.0001 },
      choices: [
        { message: { content: JSON.stringify({ text: "段落" + input.part }) }, finish_reason: "stop" },
      ],
    });
  });
  try {
    const run = (task: string, sources: number[], question = "") =>
      call(path + "/generate", { task, language: "ja", sources, question });
    expect((await run("answers", [], "Sun 尾段资料")).status).toBe(200);
    expect(inputs[0].sources[0].text).toContain("尾段资料");
    expect(inputs[0].sources.map((x: any) => x.title)).toEqual(["Sun", "Second"]);
    expect((await run("answers", [], "Moon")).status).toBe(422);
    expect((await run("translate", [1])).status).toBe(200);
    expect(
      inputs
        .slice(1)
        .map((d) => d.sources[0].text)
        .join(""),
    ).toBe(text);
    const data = (await call(path)).data.data;
    expect(data.list[0].content).toBe("段落1\n\n段落2\n\n段落3");
    expect(data.usage.find((x: any) => x.task === "translate")).toMatchObject({
      measured: 3,
      tokens: 33,
      priced: 3,
      billed: 300,
    });
    fail = true;
    expect((await run("translate", [1])).status).toBe(422);
    expect((await call(path)).data.data.list.length).toBe(2);
  } finally {
    mock.mockRestore();
  }
});
it("applies a correction exactly once and isolates baselines by reader and publication state", async () => {
  const route = "reader-tools/reports/";
  const compare = (action: string, who = user) => call("reader-tools/compare/1", { action }, who);
  expect((await compare("save")).status).toBe(200);
  expect((await reader({ action: "report", excerpt: "Visible", note: "Corrected" })).status).toBe(200);
  const entry = (await call("reader-tools/reports")).data.data[0];
  const prefix = route + entry.id;
  const version = (await call(prefix + "/version")).data.data;
  expect((await call(prefix + "/adopt", { version }, user)).status).toBe(403);
  expect((await call(prefix + "/adopt", { version: "old" })).status).toBe(409);
  expect((await call(prefix + "/adopt", { version })).status).toBe(200);
  expect((await call(prefix + "/adopt", { version })).status).toBe(409);
  expect((await compare("compare")).data.data).toMatchObject({ previous: "Visible", current: "Corrected" });
  expect((await compare("compare", other)).data.data.previous).toBeNull();
  env.d1.sqlite.exec("UPDATE posts SET permission_type='login_required' WHERE id=1");
  expect((await compare("compare")).status).toBe(403);
  expect(env.d1.sqlite.query("SELECT * FROM reader_baselines").all()).toHaveLength(0);
});

it("renders simulated detail with reader permissions and no real purchase or staff fields", async () => {
  const check = (view: string, who: CreatedUser = admin, id = 5) =>
    call("posts/" + id + "?by=id&asReader=" + view, undefined, who);
  expect((await check("paid", user, 3)).status).toBe(403);
  const guest = (await check("guest")).data.data;
  expect(guest.isAuthenticated).toBe(false);
  expect(guest.content).not.toContain("Private paragraph");
  expect(guest.password).toBeUndefined();
  expect(guest.editToken).toBeUndefined();
  expect((await check("member")).data.data.content).toContain("Private paragraph");
  expect((await check("member", admin, 3)).data.data.content).toBeNull();
  expect((await check("paid", admin, 3)).data.data.content).toBe("xxx");
  expect((await check("paid", admin, 4)).status).toBe(404);
  env.d1.sqlite
    .exec(`INSERT INTO albums(id,title,permission_type,encrypted,password) VALUES(1,'Photos','points_required',1,'pw');
    INSERT INTO album_photos(album_id,url) VALUES(1,'https://example.org/real.jpg')`);
  const preview = (v: string) => call("albums/1?by=id&asReader=" + v + "&verified=1");
  expect(JSON.stringify((await preview("guest")).data)).not.toContain("real.jpg");
  expect((await preview("paid")).data.data.photos).toHaveLength(1);
  expect(env.d1.sqlite.query("SELECT * FROM album_unlocks").all()).toHaveLength(0);
});

it("bounds friend checks, reviews only published links and signals changed titles", async () => {
  const { checkFriend, friendUrl } = await import("../../server/src/core/friend-check");
  for (const value of [
    "file:///data",
    "http://blog.org",
    "https://example.org/?key=x",
    "https://127.0.0.1/",
    "https://a.local/",
    "https://user:x@blog.org/",
  ])
    expect(friendUrl(value)).toBeUndefined();
  env.d1.sqlite.exec(
    `INSERT INTO friends(id,name,url,avatar,accepted) VALUES(1,'A','https://blog.example.org','https://img.example.org/a.png',1),(2,'B','https://other.example.org','https://img.example.org/b.png',0)`,
  );
  let title = "Before",
    blocked = false,
    seen = 0;
  const mock = spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const u = new URL(String(input));
    if (u.hostname === "cloudflare-dns.com")
      return Response.json({
        Status: 0,
        Answer: [{ type: 1, data: blocked ? "10.1.2.3" : "93.184.216.34" }],
      });
    expect(init?.redirect).toBe("manual");
    expect(init?.credentials).toBe("omit");
    seen++;
    if (u.hostname.startsWith("img.")) return new Response("", { status: 404 });
    return new Response("<title>" + title + "</title>", { headers: { "Content-Type": "text/html" } });
  });
  try {
    expect(await checkFriend(env.env)).toBeUndefined();
    expect((await call("admin/ops/friends/1", {}, user)).status).toBe(403);
    expect((await call("admin/ops/friends/2", {})).status).toBe(409);
    expect(seen).toBe(0);
    expect((await call("admin/ops/friends/auto", { enabled: true })).status).toBe(200);
    expect(await checkFriend(env.env)).toMatchObject({ title: "Before", picture: "404", changed: 0 });
    expect(await checkFriend(env.env)).toBeUndefined();
    title = "After";
    expect((await call("admin/ops/friends/1", {})).data.data.changed).toBe(1);
    blocked = true;
    expect((await checkFriend(env.env, 1))?.page).toBe("manual");
    expect(seen).toBe(4);
  } finally {
    mock.mockRestore();
  }
});
it("only allows the account owner to acknowledge repeated sign-ins", async () => {
  for (let i = 0; i < 4; i++) {
    const r = await call(
      "auth/login",
      { username: user.username, password: "userpassword123" },
      null,
      "POST",
    );
    expect(r.status).toBe(200);
  }
  const list = async () => (await call("auth/devices", undefined, user)).data.data;
  const d = (await list()).find((d: any) => d.unfamiliar === 2);
  expect(d.unread).toBe(1);
  expect((await call("auth/devices/" + d.id + "/seen", {}, other)).status).toBe(404);
  expect((await call("auth/devices/" + d.id + "/seen", {}, user)).status).toBe(200);
  expect((await list()).find((v: any) => v.id === d.id).unread).toBe(0);
});
it("finds original and renamed media but never staged objects, retries tasks with exact due times", async () => {
  env.d1.sqlite
    .exec(`INSERT INTO storage_media(key,original_name,uploaded) VALUES('posts/abc.png','Shirine file','2026'),('_storage/test/_shirine-preview/v1/a.png','Shirine hidden','2026');
   INSERT INTO media_names(object_id,display_name) VALUES('object:posts/abc.png','海边');
   INSERT INTO publication_schedule(kind,target_id,due_at,version,issue) VALUES('post',4,123,'v1','failed')`);
  for (const q of ["Shirine", "海边"]) {
    const hits = (await call("admin/ops/search?q=" + encodeURIComponent(q))).data.data;
    expect(hits).toEqual([{ id: 0, title: "海边", target: "posts/abc.png", kind: "media" }]);
  }
  const t = { task: "publish", action: "retry", kind: "post", id: 4, time: 123, version: "v1" };
  const queue = async () => (await call("admin/ops")).data.data.jobs.find((j: any) => j.task === "publish");
  expect(await queue()).toMatchObject({ state: "failed", version: "v1" });
  expect((await call("admin/ops/control", { ...t, version: "old" })).status).toBe(409);
  expect((await call("admin/ops/control", t, user)).status).toBe(403);
  expect((await call("admin/ops/control", { ...t, time: 122 })).status).toBe(409);
  expect((await call("admin/ops/control", t)).status).toBe(200);
  expect((await call("admin/ops/control", t)).status).toBe(409);
  env.d1.sqlite.exec("UPDATE publication_schedule SET issue='media',version='v2'");
  expect(await queue()).toMatchObject({ state: "changed", version: "v2" });
  expect((await call("admin/ops/control", { ...t, version: "v2" })).status).toBe(409);
  expect((await call("admin/ops/control", { ...t, action: "cancel" })).status).toBe(409);
  expect((await call("admin/ops/control", { ...t, action: "cancel", version: "v2" })).status).toBe(200);
});
