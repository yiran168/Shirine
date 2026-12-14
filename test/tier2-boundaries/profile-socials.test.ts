import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createTestEnv } from "../helpers/test-env";
import { defaultProfileLinks } from "../../shared/profile-links";
const migration = readFileSync(new URL("../../server/src/db/migrations/20261001-profile-socials.sql", import.meta.url), "utf8");
const feishuMigration = readFileSync(new URL("../../server/src/db/migrations/20261214-profile-feishu.sql", import.meta.url), "utf8");

test("social link migration preserves existing links and respects subsequent removal", async () => {
  const env = createTestEnv();
  const old = { name: "Existing author", bio: "Keep this", links: [{ name: "GitHub", icon: "fa6-brands:github", url: "https://github.com/example" }] };
  await env.d1.prepare("INSERT INTO site_configs (key,value) VALUES ('profile',?)").bind(JSON.stringify(old)).run();
  await env.d1.exec(migration);
  const read = async () => (await env.requestJson("/api/config/site")).data.data.profile;
  const profile = await read();
  expect(profile.name).toBe(old.name);
  expect(profile.bio).toBe(old.bio);
  expect(profile.links[0]).toEqual(old.links[0]);
  expect(profile.links.slice(1).map((link: any) => link.url)).toEqual(["https://www.bilibili.com/", "https://im.qq.com/"]);
  await env.d1.exec(migration);
  expect((await read()).links).toHaveLength(3);
  const admin = await env.createSuperadmin();
  const update = await env.requestJson("/api/config/site", { method: "PUT", headers: { Authorization: `Bearer ${admin.token}`, "Content-Type": "application/json" }, body: JSON.stringify({ profileLinks: [] }) });
  expect(update.status).toBe(200);
  await env.d1.exec(migration);
  expect((await read()).links).toEqual([]);
});

test("configured Bilibili and QQ destinations survive the migration and later editing", async () => {
  const env = createTestEnv();
  const admin = await env.createSuperadmin();
  const links = [{ name: "B 站", icon: "fa6-brands:bilibili", url: "https://space.bilibili.com/12345" }, { name: "QQ", icon: "fa6-brands:qq", url: "https://qm.qq.com/example" }];
  await env.requestJson("/api/config/site", { method: "PUT", headers: { Authorization: `Bearer ${admin.token}`, "Content-Type": "application/json" }, body: JSON.stringify({ profileLinks: links }) });
  await env.d1.exec(migration);
  expect((await env.requestJson("/api/config/site")).data.data.profile.links).toEqual(links);
});

test("new profiles, SQL seeds and the dashboard share all six social presets", async () => {
  const env = createTestEnv();
  const presets = defaultProfileLinks();
  expect(presets.map(link => link.name)).toEqual(["Twitter", "Steam", "GitHub", "B 站", "QQ", "飞书"]);
  expect((await env.requestJson("/api/config/site")).data.data.profile.links).toEqual(presets);
  const seed = readFileSync(new URL("../../server/src/db/seed.sql", import.meta.url), "utf8");
  const row = seed.match(/VALUES \('profile', '(.+?)', unixepoch\(\)\)/);
  expect(JSON.parse(row![1]).links).toEqual(presets);
  presets[5].url = "https://example.org/";
  expect(defaultProfileLinks()[5].url).toBe("https://www.feishu.cn/");
});

test("previous layout gains Feishu once without losing order, URLs, edits or subsequent deletion", async () => {
  const env = createTestEnv();
  const admin = await env.createSuperadmin();
  const old = defaultProfileLinks().slice(0, 5).reverse();
  old[0].url = "https://qm.qq.com/example";
  const readLinks = async () => (await env.requestJson("/api/config/site")).data.data.profile.links;
  const save = async (profileLinks: typeof old) => {
    const result = await env.requestJson("/api/config/site", {
      method: "PUT",
      headers: { Authorization: `Bearer ${admin.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ profileLinks }),
    });
    expect(result.status).toBe(200);
  };
  await save(old);
  await env.d1.exec(migration);
  await env.d1.exec(feishuMigration);
  await env.d1.exec(feishuMigration);
  const links = await readLinks();
  expect(links).toEqual([...old, defaultProfileLinks()[5]]);
  links[5].url = "https://example.feishu.cn/share/example";
  await save(links);
  await env.d1.exec(feishuMigration);
  expect(await readLinks()).toEqual(links);
  await save(old);
  await env.d1.exec(feishuMigration);
  expect(await readLinks()).toEqual(old);
});

test("the Feishu upgrade skips empty, custom and already configured lists", async () => {
  const old = defaultProfileLinks().slice(0, 5);
  for (const links of [
    [],
    [{ ...old[0], icon: "fa6-brands:telegram", name: "Telegram" }, ...old.slice(1)],
    [{ ...old[0], url: "https://example.feishu.cn/share/example" }, ...old.slice(1)],
    [{ ...old[0], name: "Lark" }, ...old.slice(1)],
    defaultProfileLinks(),
  ]) {
    const env = createTestEnv();
    await env.d1.prepare("INSERT INTO site_configs (key,value) VALUES ('profile',?)").bind(JSON.stringify({ links })).run();
    await env.d1.exec(feishuMigration);
    expect((await env.requestJson("/api/config/site")).data.data.profile.links).toEqual(links);
  }
});
