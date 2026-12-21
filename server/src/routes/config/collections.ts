import { Hono } from "hono";
import { fitsContentRow, tooLarge } from "../../../../shared/content-size";
import { isCollectionKey, isCollectionList } from "../../../../shared/site-sections";
import { readCollection, saveCollection } from "../../core/config/collections";
import { requireAdmin } from "../../core/middleware";
import { getDb } from "../../db";
import type { Env, Variables } from "../../types";

export const collectionConfig = new Hono<{ Bindings: Env; Variables: Variables }>();
const missing = { success: false, error: "Unknown collection" };

collectionConfig.get("/collections/:key", requireAdmin, async c => {
  const key = c.req.param("key");
  if (!isCollectionKey(key)) return c.json(missing, 404);
  try {
    const data = await readCollection(getDb(c.env.DB), key);
    return c.json({ success: true, data });
  } catch {
    return c.json({ success: false, error: "Collection unavailable" }, 503);
  }
});

collectionConfig.put("/collections/:key", requireAdmin, async c => {
  const key = c.req.param("key");
  if (!isCollectionKey(key)) return c.json(missing, 404);
  const body = await c.req.json().catch(() => null);
  if (!isCollectionList(body?.items, key) || typeof body.version !== "string" || !body.version) {
    return c.json({ success: false, error: "Expected a list and its version" }, 400);
  }
  if (!fitsContentRow({ key, items: body.items })) return c.json(tooLarge, 413);
  try {
    const data = await saveCollection(getDb(c.env.DB), key, body);
    if (!data) return c.json({ success: false, code: "COLLECTION_CHANGED", error: "Collection changed" }, 409);
    return c.json({ success: true, data });
  } catch {
    return c.json({ success: false, error: "Unable to save collection" }, 503);
  }
});
