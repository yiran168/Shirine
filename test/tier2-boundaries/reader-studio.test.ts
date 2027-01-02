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
