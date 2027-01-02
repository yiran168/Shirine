import { beforeEach, afterEach, it, expect } from "bun:test";
import { createTestEnv, type TestEnvironment, type CreatedUser } from "../helpers/test-env";
import { dueDeskJobs } from "../../server/src/core/desk";
let env: TestEnvironment, staff: CreatedUser, reader: CreatedUser;
beforeEach(async () => {
  env = createTestEnv();
  staff = await env.createSuperadmin();
  reader = await env.createUser();
});
afterEach(() => env.close());
const call = (path: string, data?: unknown, user = staff) =>
  env.requestJson("/api/" + path, {
    method: data ? "PUT" : "GET",
    headers: { Cookie: user.cookie, "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
const desk = (path: string, data?: unknown, user = staff) => call("admin/editions/desk/" + path, data, user);
it("simulates independent password and purchase gates and never updates ledgers", async () => {
  env.d1.sqlite.exec(
    "INSERT INTO albums(id,title,permission_type,encrypted,password) VALUES(1,'album','points_required',1,'locked');INSERT INTO album_photos(album_id,url) VALUES(1,'https://example.org/private.jpg')",
  );
  for (const viewer of ["guest", "member", "paid"])
    for (const verified of [false, true]) {
      const result = await desk("item/album/1", { action: "preview", viewer, verified });
      expect(result.data.data.photos).toBe(verified && viewer === "paid" ? 1 : 0);
      expect(JSON.stringify(result.data)).not.toContain("private.jpg");
    }
  expect((await desk("items", undefined, reader)).status).toBe(403);
  expect(env.d1.sqlite.query("SELECT * FROM album_unlocks").all()).toHaveLength(0);
});
it("resumes only non-security fields, rejects stale writes and isolates owners", async () => {
  const path = "resume/page/0";
  const first = await desk(path, {
    revision: "",
    payload: { title: "A", content: "example", password: "never", status: "published" },
  });
  expect(first.status).toBe(200);
  expect((await desk(path)).data.data.payload).toEqual({ title: "A", content: "example" });
  expect((await desk(path, { revision: "", payload: { title: "B" } })).status).toBe(409);
  expect((await desk(path, { revision: first.data.revision, payload: { title: "B" } })).status).toBe(200);
  expect((await desk(path, undefined, reader)).status).toBe(403);
});
it("audits existing albums and schedules a non-destructive takedown", async () => {
  env.d1.sqlite.exec(
    "INSERT INTO albums(id,title,permission_type) VALUES(1,'one','points_required'),(2,'two','login_required'); INSERT INTO album_photos(album_id,url) VALUES(1,'https://example.org/pic'),(2,'https://example.org/pic')",
  );
  expect((await desk("item/album/1", { action: "scan" })).data.data).toContain("sharedAlbum");
  const items = await desk("items");
  const due = Math.floor(Date.now() / 1000) + 500;
  for (const r of items.data.data)
    expect((await desk("item/album/" + r.id, { action: "hide", due, version: r.updated_at })).status).toBe(
      200,
    );
  env.d1.sqlite.exec("UPDATE albums SET updated_at=updated_at+1 WHERE id=2");
  await dueDeskJobs(env.d1 as any, due + 1);
  expect(env.d1.sqlite.query("SELECT draft FROM albums ORDER BY id").all()).toEqual([
    { draft: 1 },
    { draft: 0 },
  ]);
});
it("keeps metrics opt-in and hides control endpoints from readers", async () => {
  const endpoint = "signals/control";
  const { data } = await call(endpoint);
  expect(data.config.performance).toBe(false);
  expect((await call(endpoint, undefined, reader)).status).toBe(403);
  const prev = data.config;
  expect(
    (
      await call(endpoint, {
        previous: prev,
        config: { ...prev, performance: true, search: true, maintenance: true },
      })
    ).status,
  ).toBe(200);
  expect((await call(endpoint, { previous: prev, config: prev })).status).toBe(409);
  expect((await call(endpoint)).data.config.maintenance).toBe(true);
  const signal = async (q: string) =>
    env.request("/api/signals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ q, page: 215, empty: true }),
    });
  await signal("Shirine");
  await signal("me@example.org");
  const metrics = (await call(endpoint)).data.data;
  expect(metrics.some((r: any) => r.segment === "shirine")).toBe(true);
  expect(JSON.stringify(metrics)).not.toContain("example.org");
  expect((await env.requestJson("/api/config/system")).data.data.maintenance).toBe(true);
});

it("scans large albums across requests, resets on edits and finds the last shared photo", async () => {
  const db = env.d1.sqlite;
  db.exec(`INSERT INTO albums(id,title,permission_type) VALUES(1,'Large','public'),(2,'Private','login_required');
    INSERT INTO album_photos(album_id,url) VALUES(2,'https://example.org/last.jpg');
    WITH RECURSIVE digits(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM digits WHERE n<505)
    INSERT INTO album_photos(album_id,url) SELECT 1,'https://example.org/'||n||'.jpg' FROM digits;
    INSERT INTO album_photos(album_id,url) VALUES(1,'https://example.org/last.jpg')`);
  const scan = async () => (await desk("item/album/1", { action: "scan" })).data;
  expect((await scan()).scanned).toBe(18);
  db.exec("UPDATE album_photos SET alt='updated' WHERE id=3");
  expect((await scan()).scanned).toBe(18);
  let page = await scan();
  for (let i = 0; i < 32 && page.more; i++) page = await scan();
  expect(page.scanned).toBe(506);
  expect(page.data).toContain("sharedAlbum");
  expect(page.data).not.toContain("tooMany");
  expect((await desk("items?issues=1")).data.data).toHaveLength(1);
  expect(db.query("SELECT * FROM album_audits").all()).toHaveLength(0);
});

it("resolves a missing image only from the current scan and refuses ambiguous replacements", async () => {
  env.d1.sqlite.exec(`INSERT INTO albums(id,title) VALUES(1,'A');
   INSERT INTO album_photos(album_id,url) VALUES(1,'/api/blob/one/photo.png')`);
  const item = "item/album/1",
    repair = { action: "repair", label: "photo.png" };
  expect((await desk(item, repair)).status).toBe(409);
  expect((await desk(item, { action: "scan" })).data.data).toContain("notFound");
  expect((await desk(item, repair)).data.data).toBe("one/photo.png");
  expect((await desk(item, repair, reader)).status).toBe(403);
  env.d1.sqlite.exec("INSERT INTO album_photos(album_id,url) VALUES(1,'/api/blob/two/photo.png')");
  await desk(item, { action: "scan" });
  expect((await desk(item, repair)).status).toBe(409);
});
it("counts authorized media failures by status only when opted in, never using raw URLs", async () => {
  const url = "/api/blob/qa-missing-private.png",
    adminHeaders = { headers: { Cookie: staff.cookie } };
  await env.requestMedia(url, adminHeaders);
  const prev = (await call("signals/control")).data.config;
  expect(env.d1.sqlite.query("SELECT * FROM site_signals WHERE metric='denied'").all()).toEqual([]);
  expect((await call("signals/control", { previous: prev, config: { ...prev, traffic: true } })).status).toBe(
    200,
  );
  expect((await env.requestMedia(url, adminHeaders)).status).toBe(404);
  const counters = (await call("signals/control")).data.data;
  expect(counters.find((r: any) => r.metric === "denied")).toMatchObject({ segment: "404", count: 1 });
  expect(JSON.stringify(counters)).not.toContain("qa-missing");
});
