import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { TestEnvironment, type CreatedUser } from "../helpers/test-env";
import { collectionKeys } from "../../shared/site-sections";
import { defaultLayout } from "../../shared/reading-layout";
import { defaultCursorEffect } from "../../shared/cursor-effect";
import { emptyLegal } from "../../shared/legal-pages";

let env: TestEnvironment;
let admin: CreatedUser;
beforeEach(async () => {
  env = new TestEnvironment();
  admin = await env.createSuperadmin();
});
afterEach(() => env.close());

function headers() {
  return { Cookie: admin.cookie, "X-Shirine-Session": "cookie", "Content-Type": "application/json" };
}

async function manage(path: string, method = "GET", body?: unknown, status = 200) {
  const result = await env.requestJson("/api/" + path, {
    method, headers: headers(), body: body === undefined ? undefined : JSON.stringify(body),
  });
  expect(result.status).toBe(status);
  expect(result.data.success).toBe(status >= 200 && status < 300);
  return result.data;
}

// Read without the administrator cookie to exercise the actual public view.
async function read(path: string) {
  const result = await env.requestJson("/api/" + path);
  expect(result.status).toBe(200);
  return result.data;
}

test("reader bootstrap and the admin inbox expose only the fields needed for the current role", async () => {
  expect(await read("health")).toMatchObject({ status: "ok", service: "Shirine API" });
  expect(await read("auth/email/config")).toEqual({ success: true, enabled: false });
  expect(await manage("notifications")).toMatchObject({ userId: admin.id, manager: true, replies: false });
  const system = (await manage("admin/config/system/admin")).data;
  expect(system.turnstile.configured).toBe(true);
  expect(JSON.stringify(system)).not.toContain(env.env.CF_TURNSTILE_SECRET!);
  const publicSystem = (await manage("admin/config/system")).data;
  expect(publicSystem).not.toHaveProperty("ai_config");
  expect(publicSystem).not.toHaveProperty("turnstileSecretKey");

  const user = await env.createUser("reader");
  const people = (await manage("admin/workbench/targets?kind=member")).data.items;
  expect(people.map((person: { id: number }) => person.id)).toEqual([user.id]);
  for (const kind of ["comment", "queue"])
    expect((await manage("admin/workbench/targets?kind=" + kind)).data).toEqual({ items: [], more: false });
});

test("a private appearance preset stays private, while applied appearance and playback reach readers", async () => {
  const path = "admin/config/appearance";
  const settings = { readingLayout: defaultLayout(), themeHue: 275, liquidGlassMode: "liquid",
    topAppBarAlign: "left", cursorEffect: defaultCursorEffect() };
  const saved = await manage(path, "PUT", { name: "Evening", action: "save", settings });
  expect(saved.presets[0].settings).toEqual(settings);
  expect((await manage(path)).presets).toEqual(saved.presets);
  expect((await manage("config/appearance")).presets).toEqual(saved.presets);
  expect((await env.request("/api/config/appearance")).status).toBe(401);
  expect((await manage(path, "PUT", { action: "remove", id: saved.presets[0].id })).presets).toEqual([]);

  for (const [hue, glass, autoplay, mode] of [[275, "liquid", false, "resume"], [240, "none", true, "restart"]] as const) {
    await manage("admin/config/site", "PUT", {
      themeHue: hue, liquidGlassMode: glass, musicAutoplay: autoplay, musicReturnMode: mode,
    });
    expect((await manage("admin/config/site")).data.site.themeColor.hue).toBe(hue);
    const { layout, system } = (await read("config/reader")).data;
    expect(layout.site).toMatchObject({ themeColor: { hue }, liquidGlassMode: glass });
    expect(system.liquidGlassMode).toBe(glass);
    expect(layout.music).toMatchObject({ autoplay, returnMode: mode });
  }
});

test("navigation and legal links enter and leave the same reader snapshot", async () => {
  const entries = [{ key: "home" }, { key: "moments" }, { key: "albums" }, { key: "more" },
    { key: "link-garden", name: "小花园", url: "https://example.test", blank: false, group: "more" }];
  env.d1.sqlite.exec("INSERT INTO pages(id,slug,title,content,draft) VALUES(11,'terms','Terms','Text',0)");
  const terms = emptyLegal();
  terms.pages.default.terms = 11;
  await manage("admin/config/navigation", "PUT", { entries, previous: [] });
  await manage("admin/config/legal-pages", "PUT", { previous: emptyLegal(), settings: terms });
  const snapshot = (await read("config/reader")).data;
  expect(snapshot.layout.site.navigation).toEqual(entries);
  expect(snapshot.system.legalLinks.default.terms).toBe("terms");
  expect((await manage("admin/config/reader")).data).toEqual(snapshot);
  await manage("admin/config/navigation", "PUT", { entries: [], previous: entries });
  await manage("admin/config/legal-pages", "PUT", { previous: terms, settings: emptyLegal() });
  const reset = (await read("config/reader")).data;
  expect(reset.system).not.toHaveProperty("legalLinks");
  expect(reset.layout.site.navigation).toEqual([]);
});

test("each collection preserves display order, tolerates a retry and rejects an obsolete different edit", async () => {
  for (const key of collectionKeys) {
    const path = "admin/config/collections/" + key;
    const initial = (await manage(path)).data;
    const items = initial.items.slice(0, 2).reverse();
    expect(items).toHaveLength(2);
    const edit = { items, version: initial.version };
    const saved = (await manage(path, "PUT", edit)).data;
    expect(saved.version).not.toBe(initial.version);
    expect((await manage(path, "PUT", edit)).data).toEqual(saved);
    const obsolete = await manage(path, "PUT", { ...edit, items: [] }, 409);
    expect(obsolete.code).toBe("COLLECTION_CHANGED");
    expect((await manage("config/collections/" + key)).data).toEqual({ items, version: saved.version });
    expect((await read("config/site?view=layout&section=" + key)).data[key]).toEqual(items);
  }
});

test("removing a series removes reader navigation without deleting its articles", async () => {
  const a = await env.createPost({ title: "Rain" });
  const b = await env.createPost({ title: "Sun" });
  const series = "admin/editions/series";
  const fields = { title: "Weather", summary: "Notes", posts: [b.id, a.id] };
  const item = await manage(series, "PUT", { id: 0, version: "", ...fields });
  expect((await manage(series)).data[0]).toMatchObject(fields);
  const path = "reading/series/" + a.id;
  expect((await read(path)).data.posts.map((p: { id: number }) => p.id)).toEqual(fields.posts);
  await manage(series + "/" + item.id + "?version=" + encodeURIComponent(item.version), "DELETE");
  expect((await read(path)).data).toBeNull();
  expect((await manage("admin/editions/catalog")).data.map((p: { id: number }) => p.id).sort()).toEqual([a.id, b.id]);
});

test("adding then removing a single photo keeps the public album count and photos in sync", async () => {
  const album = await env.createAlbum({ slug: "gallery", title: "Album" });
  const path = "albums/" + album.id;
  const one = await manage(path + "/photos", "POST", { src: "https://images.example.test/one.webp", title: "One" });
  const row = (await read(path + "?by=id")).data;
  expect(row.photoCount).toBe(1);
  expect(row.photos).toHaveLength(1);
  expect(row.photos[0]).toMatchObject({ id: one.data.id, title: "One" });
  await manage("albums/photos/" + one.data.id, "DELETE");
  expect((await read(path + "?by=id")).data).toMatchObject({ photos: [], photoCount: 0 });
});

test("an administrator can add a public friend and remove that same link", async () => {
  const friend = { name: "Friend", url: "https://blog.example.test/", avatar: "https://images.example.test/icon.png", desc: "A friend" };
  const saved = await manage("friends", "POST", friend);
  expect((await read("friends")).data[0]).toMatchObject({ ...friend, id: saved.data.id });
  await manage("friends/" + saved.data.id, "DELETE");
  expect((await read("friends")).data).toHaveLength(0);
});

test("R2 connectivity and the legacy blob route use the same in-memory bucket", async () => {
  const key = "images/example.webp";
  const bytes = new Uint8Array([1, 2, 3, 4]);
  await env.storage.put(key, bytes);
  await manage("storage/r2/test", "POST", {});
  const response = await env.request("/api/upload/blob/" + key, { headers: headers() });
  expect(response.status).toBe(200);
  expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
});

test("seeding an empty site creates entries visible in the writing catalog", async () => {
  expect((await manage("admin/editions/catalog")).data).toHaveLength(0);
  await manage("admin/seed", "POST", { overwrite: false });
  expect((await manage("admin/editions/catalog")).data.length).toBeGreaterThan(0);
});

test("playlist adapters resolve stub redirects without fetching any audio", async () => {
  const target = "https://static.example.invalid/silent-test";
  const mock = spyOn(globalThis, "fetch").mockImplementation(async input => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.searchParams.get("type") === "playlist")
      return Response.json([{ id: "test", name: "Sample", url: url.origin + "/?id=test&type=url" }]);
    return new Response(null, { status: 302, headers: { Location: target } });
  });
  try {
    for (const provider of ["netease", "kugou", "qq", "tencent"]) {
      const songs = await read("music/playlist?server=" + provider + "&id=123");
      expect(songs).toHaveLength(1);
      expect(songs[0].url).toStartWith("/api/music/url?");
      const url = new URL(songs[0].url, "https://example.test");
      expect(url.searchParams.get("server")).toBe(provider === "qq" ? "tencent" : provider);
      expect((await read(songs[0].url.slice(5))).url).toBe(target);
    }
    expect(mock).toHaveBeenCalledTimes(8);
  } finally { mock.mockRestore(); }
});
