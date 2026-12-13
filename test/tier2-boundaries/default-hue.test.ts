import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { TestEnvironment } from "../helpers/test-env";

const migration = readFileSync(new URL("../../server/src/db/migrations/20261005-default-hue.sql", import.meta.url), "utf8");

test("blue default migrates legacy site hue without overwriting unrelated settings or later choices", async () => {
  for (const oldHue of [315, 320, 100]) {
    const env = new TestEnvironment();
    try {
      const original = { title: "My Shirine", themeColor: { hue: oldHue, fixed: false, style: "vibrant" } };
      await env.d1.prepare("INSERT INTO site_configs(key,value) VALUES('site',?)").bind(JSON.stringify(original)).run();
      await env.d1.exec(migration);
      const row = await env.d1.prepare("SELECT value FROM site_configs WHERE key='site'").first<any>();
      expect(JSON.parse(row.value)).toEqual({ ...original, themeColor: { ...original.themeColor, hue: oldHue === 100 ? 100 : 240 } });
      await env.d1.prepare("UPDATE site_configs SET value=? WHERE key='site'").bind(JSON.stringify({ ...original, themeColor: { ...original.themeColor, hue: 320 } })).run();
      await env.d1.exec(migration);
      const later = await env.d1.prepare("SELECT value FROM site_configs WHERE key='site'").first<any>();
      expect(JSON.parse(later.value).themeColor.hue).toBe(320);
    } finally { env.close(); }
  }
});
