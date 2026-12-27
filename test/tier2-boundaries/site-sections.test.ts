import { afterEach, beforeEach, expect, test } from "bun:test";
import { collectionKeys, collectionRows, layoutConfigPath, pageSection } from "../../shared/site-sections";
import { collectionSnapshot, moveItem } from "../../client/src/utils/collection-editor";
import { TestEnvironment } from "../helpers/test-env";

let env: TestEnvironment;
let cookie: string;
beforeEach(async () => {
  env = new TestEnvironment();
  cookie = (await env.createSuperadmin()).cookie;
});
afterEach(() => env.close());

const read = (path: string, Cookie = cookie) => env.requestJson("/api/config/" + path, { headers: { Cookie } });
const save = (path: string, body: object, Cookie = cookie) => env.requestJson("/api/config/" + path, {
  method: "PUT", headers: { Cookie, "Content-Type": "application/json" }, body: JSON.stringify(body),
});
const layout = ["site", "music", "profile", "announcement", "footer"].sort();

test("a page reads just the shared layout and its own section in one response", async () => {
  const legacy = (await read("site", "")).data;
  expect(legacy.data).toEqual(legacy.config);
  for (const name of ["", ...collectionKeys, "friends", "posts/skills", "admin", "skills/other"]) {
    const path = "/" + name + (name ? "/" : "");
    const key = name === "friends" ? "friendApplyInfo" : collectionKeys.find(item => item === name);
    expect(pageSection(path)).toBe(key);
    expect(pageSection("/" + name)).toBe(key);
    const route = layoutConfigPath(new Request("https://example.com" + path + "?section=site"));
    const response = await env.requestJson("/api" + route);
    expect(response.status).toBe(200);
    expect(response.data.config).toBeUndefined();
    expect(Object.keys(response.data.data).sort()).toEqual(key ? [...layout, key].sort() : layout);
    expect(response.data.data.site.publicR2Url).toBeUndefined();
    expect(response.data.data.site.title).toBe(legacy.data.site.title);
    if (key) expect(response.data.data[key]).toEqual(legacy.data[key]);
    if (!name) expect(JSON.stringify(response.data).length).toBeLessThan(JSON.stringify(legacy).length / 2);
  }
  for (const section of ["site", "publicR2Url", "constructor", "invalid", "projects,skills", ""]) {
    expect((await read("site?view=layout&section=" + section)).status).toBe(400);
  }
});

test("each settings view has an explicit field set, no private lyric text in layout, no editing on a failed read", async () => {
  const lyrics = "PRIVATE-LYRIC-TEST";
  const track = { title: "test", source: "/assets/music/test.mp3", lyrics };
  expect((await save("site", { musicTracks: [track] })).status).toBe(200);
  for (const [view, fields] of Object.entries({ navigation: ["site"], friends: ["friendApplyInfo"],
      settings: ["site", "profile", "announcement", "music"] })) {
    const path = "site?view=" + view;
    expect((await read(path, "")).status).toBe(403);
    const result = await read(path);
    expect(Object.keys(result.data.data).sort()).toEqual(fields.sort());
    expect(JSON.stringify(result.data).includes(lyrics)).toBe(view === "settings");
  }
  for (const session of [cookie, ""]) {
    const result = await read("site?view=layout", session);
    expect(JSON.stringify(result.data)).not.toContain(lyrics);
    expect(result.data.data.music.tracks[0].hasLyrics).toBe(true);
  }
  env.d1.sqlite.exec("DROP TABLE site_configs");
  expect((await read("site?view=settings")).status).toBe(503);
  expect((await read("collections/devices")).status).toBe(503);
  const fallback = await read("site?view=layout&section=anime", "");
  expect(Object.keys(fallback.data.data).sort()).toEqual([...layout, "anime"].sort());
});

test("collection endpoints isolate keys, reject bad inputs, and require management access", async () => {
  const member = (await env.createUser()).cookie;
  const staff = await env.createUser("staff");
  const path = "collections/skills";
  const input = (await read(path)).data.data;
  expect(input.items).toBeArray();
  expect(input.version).toBeString();
  for (const level of ["edit", "read"]) {
    env.d1.sqlite.query("UPDATE users SET role='admin', workspace_access=? WHERE id=?").run(level, staff.id);
    expect((await read("site?view=settings", staff.cookie)).status).toBe(403);
    expect((await read(path, staff.cookie)).status).toBe(403);
    expect((await save(path, input, staff.cookie)).status).toBe(403);
  }
  for (const session of ["", member]) {
    expect([401, 403]).toContain((await read(path, session)).status);
    expect([401, 403]).toContain((await save(path, input, session)).status);
  }
  for (const key of ["site", "publicR2Url", "constructor", "friendApplyInfo", "unknown"]) {
    expect((await read("collections/" + key)).status).toBe(404);
    expect((await save("collections/" + key, input)).status).toBe(404);
  }
  for (const items of [null, {}, [null], [1], ["invalid"], [[]]]) {
    expect((await save(path, { ...input, items })).status).toBe(400);
  }
  expect((await save(path, { items: [] })).status).toBe(400);
  expect((await save(path, { ...input, items: [{ name: "文".repeat(670000) }] })).status).toBe(413);
  expect((await read(path)).data.data).toEqual(input);
});

test("simultaneous first saves, retries and older clients cannot silently replace a newer list", async () => {
  for (const key of collectionKeys) {
    const path = "collections/" + key;
    const { version } = (await read(path)).data.data;
    const edits = ["one", "two"].map(name => ({ version, items: [{ name }] }));
    const responses = await Promise.all(edits.map(body => save(path, body)));
    expect(responses.map(item => item.status).sort()).toEqual([200, 409]);
    const winner = responses.findIndex(item => item.status === 200);
    expect(responses[1 - winner].data.code).toBe("COLLECTION_CHANGED");
    expect((await save(path, edits[winner])).data).toEqual(responses[winner].data);
    const previous = (await read(path)).data.data;
    expect(previous.items).toEqual(edits[winner].items);
    expect(previous.version).toBe(responses[winner].data.data.version);
    const cleared = await save(path, { ...previous, items: [] });
    expect(cleared.status).toBe(200);
    expect((await read("site?view=layout&section=" + key)).data.data[key]).toEqual([]);
    expect((await read("site")).data.data[key]).toEqual([]);
    expect((await save("site", { [key]: [{ name: "legacy" }] })).status).toBe(200);
    expect((await save(path, { ...cleared.data.data, items: [] })).status).toBe(409);
    expect((await read(path)).data.data.items).toEqual([{ name: "legacy" }]);
  }
});

test("legacy text announcements preserve structured fields and existing saved messages", async () => {
  const q = env.d1.sqlite;
  q.query("INSERT OR REPLACE INTO site_configs(key,value) VALUES(?,?)").run("announcement", JSON.stringify("Original notice"));
  const settings = async () => (await read("site?view=settings")).data.data.announcement;
  expect((await settings()).content).toBe("Original notice");
  expect(q.query("SELECT value FROM site_configs WHERE key='announcement'").get()).toEqual({ value: JSON.stringify("Original notice") });
  const fields = { title: "Existing header", enable: false, links: [{ text: "Existing link", url: "/albums/" }] };
  expect((await save("site", { announcement: fields })).status).toBe(200);
  expect(await settings()).toMatchObject({ ...fields, content: "Original notice" });
  for (const [index, patch] of [
    { announcement: "Text" }, { domain: "announcement", config: "Domain" },
    { announcement: "Old", announcementContent: "Explicit" }, { announcement: "" },
  ].entries()) {
    expect((await save("site", patch)).status).toBe(200);
    const expected = { ...fields, content: ["Text", "Domain", "Explicit", ""][index] };
    expect(await settings()).toMatchObject(expected);
    expect((await read("site?view=layout", "")).data.data.announcement).toMatchObject(expected);
  }
});

test("a bad settings row cannot overwrite the original, unrelated sections and public pages still load", async () => {
  const q = env.d1.sqlite;
  for (const raw of ["invalid", "null", "[]", "false", '"title"']) {
    q.query("INSERT OR REPLACE INTO site_configs(key,value) VALUES(?,?)").run("profile", raw);
    expect((await read("site?view=settings")).status).toBe(503);
    expect((await read("site?view=navigation")).status).toBe(200);
    expect((await read("site?view=friends")).status).toBe(200);
    expect((await read("site?view=layout", "")).data.data.profile).toBeObject();
    for (const body of [{ profile: { name: "Oops" } }, { domain: "profile", config: { name: "Oops" } }]) {
      expect((await save("site", body)).status).toBeGreaterThanOrEqual(400);
    }
    expect(q.query("SELECT value FROM site_configs WHERE key='profile'").get()).toEqual({ value: raw });
  }
});

test("flat, grouped and legacy settings writes preserve concurrent fields and reject malformed replacements", async () => {
  const inputs = [{ title: "New title" }, { site: { custom: { other: "one" } } },
    { domain: "site", config: { custom: { field: "two" } } }];
  const result = await Promise.all(inputs.map(body => save("site", body)));
  expect(result.map(r => r.status)).toEqual([200, 200, 200]);
  for (const patch of [{ site: [] }, { domain: "site", config: "invalid" },
    { profile: null }, { announcement: false }, { domain: "constructor", config: {} }]) {
    expect((await save("site", { title: "Lost", ...patch })).status).toBe(400);
  }
  expect((await read("site?view=settings")).data.data.site).toMatchObject({
    title: "New title", custom: { other: "one", field: "two" },
  });
});

test("opening a collection with missing checkbox or select values leaves the form clean", async () => {
  const defaults = {
    timeline: { enable: true, featured: false },
    projects: { enable: true, featured: false, pinned: false, phase: "building" },
    devices: { enable: true, featured: false, status: "active" },
    skills: { enable: true, level: "expert" },
  };
  for (const key of Object.keys(defaults) as (keyof typeof defaults)[]) {
    const items = [
      { name: "Missing", extra: { keep: true } },
      { name: "Null", ...Object.fromEntries(Object.keys(defaults[key]).map(field => [field, null])) },
      { name: "Explicit", enable: false, featured: true, pinned: true, phase: "archived", status: "backup", level: "beginner" },
    ];
    const path = "collections/" + key;
    expect((await save("site", { [key]: items })).status).toBe(200);
    const before = (await read(path)).data.data;
    const rows: Record<string, unknown>[] = collectionRows(key, before.items);
    const original = collectionSnapshot(rows);
    expect(rows[0]).toEqual({ ...items[0], ...defaults[key] });
    expect(rows[1]).toEqual({ ...items[1], ...defaults[key] });
    expect(rows[2]).toEqual(items[2]);
    // Initializing a bound control must not add a value after the snapshot.
    for (const row of rows) {
      for (const [field, value] of Object.entries(defaults[key])) row[field] ??= value;
    }
    expect(collectionSnapshot(rows)).toBe(original);
    rows[0].enable = false;
    expect(collectionSnapshot(rows)).not.toBe(original);
    rows[0].enable = true;
    expect(collectionSnapshot(rows)).toBe(original);
    moveItem(rows, 0, 1);
    expect(collectionSnapshot(rows)).not.toBe(original);
    moveItem(rows, 1, 0);
    expect(collectionSnapshot(rows)).toBe(original);
    expect(before.items).toEqual(items);
    expect((await read(path)).data.data).toEqual(before);
  }
});

test("legacy anime and compass entries are safe to open without changing their stored versions", async () => {
  for (const key of ["anime", "compass"] as const) {
    const path = "collections/" + key;
    const items = [{ name: "old", custom: "keep" }];
    expect((await save("site", { [key]: items })).status).toBe(200);
    const before = (await read(path)).data.data;
    expect(before.items).toEqual(items);
    const required = key === "anime" ? { progress: { watched: 0, total: 0 }, genres: [] } : { entries: [] };
    expect(collectionRows(key, before.items)[0]).toMatchObject({ ...items[0], ...required });
    expect(before.items).toEqual(items);
    const damaged = key === "anime" ? [{ progress: "oops" }, { genres: [null] }] : [{ entries: "oops" }, { entries: [null] }];
    for (const item of damaged) {
      expect((await save(path, { ...before, items: [item] })).status).toBe(400);
      expect((await save("site", { [key]: [item] })).status).toBe(400);
      expect((await save("site", { domain: key, config: [item] })).status).toBe(400);
    }
    expect((await read(path)).data.data).toEqual(before);
    env.d1.sqlite.query("UPDATE site_configs SET value=? WHERE key=?").run(JSON.stringify(damaged), key);
    expect((await read(path)).status).toBe(503);
  }
});

test("an unreadable collection never becomes an editable default, and other sections still work", async () => {
  env.d1.sqlite.query("INSERT OR REPLACE INTO site_configs(key,value) VALUES(?,?)").run("projects", "invalid");
  expect((await read("collections/projects")).status).toBe(503);
  expect((await read("collections/skills")).status).toBe(200);
  expect((await read("site?view=layout", "")).status).toBe(200);
});
