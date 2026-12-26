import { expect, test } from "bun:test";
import { createTestEnv } from "../helpers/test-env";

test("glass styles survive saving, unrelated edits, and public reads", async () => {
  const env = createTestEnv();
  try {
    const admin = await env.createSuperadmin();
    const headers = { Authorization: `Bearer ${admin.token}`, "Content-Type": "application/json" };
    const save = (fields: object) => env.requestJson("/api/config/site", {
      method: "PUT", headers, body: JSON.stringify(fields),
    });
    const verify = async (mode: string) => {
      const read = await env.requestJson("/api/config/site");
      expect(read.data.data.liquidGlassMode).toBe(mode);
      expect(read.data.config.liquidGlassMode).toBe(mode);
      expect((await env.requestJson("/api/config/site?view=layout")).data.data.site.liquidGlassMode).toBe(mode);
      expect((await env.requestJson("/api/config/system")).data.data.liquidGlassMode).toBe(mode);
    };

    await verify("none");
    for (const mode of ["subtle", "vibrant", "crystal", "liquid", "none"]) {
      expect((await save({ liquidGlassMode: mode })).status).toBe(200);
      expect((await save({ subtitle: "Glass regression " + mode })).status).toBe(200);
      await verify(mode);
    }
    for (const fields of [
      { site: { liquidGlassMode: "liquid" } },
      { domain: "site", config: { liquidGlassMode: "liquid" } },
    ]) {
      expect((await save(fields)).status).toBe(200);
      await verify("liquid");
      expect((await save({ liquidGlassMode: "none" })).status).toBe(200);
    }
    for (const fields of [
      { liquidGlassMode: "invalid" },
      { site: { liquidGlassMode: "wrong" } },
      { domain: "site", config: { liquidGlassMode: {} } },
    ]) {
      expect((await save(fields)).status).toBe(400);
    }
    await verify("none");
  } finally {
    env.close();
  }
});
