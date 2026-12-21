import { Hono } from "hono";
import type { Env, Variables } from "../../types";
import { getDb } from "../../db";
import { canManage } from "../../../../shared/workspace-access";
import { isPageSection } from "../../../../shared/site-sections";
import { readSiteRows, sitePayload, siteSelection } from "../../core/config/read-site";

export const siteReader = new Hono<{ Bindings: Env; Variables: Variables }>();

siteReader.get("/site", async c => {
  const view = c.req.query("view");
  const section = c.req.query("section");
  if (section !== undefined && (view !== "layout" || !isPageSection(section))) {
    return c.json({ success: false, error: "Invalid site section" }, 400);
  }
  const keys = siteSelection(view, section);
  const user = c.get("user");
  const editing = !!keys && view !== "layout";
  if (editing && !canManage(user)) {
    return c.json({ success: false, error: "Management access required" }, 403);
  }
  try {
    const rows = await readSiteRows(getDb(c.env.DB), keys);
    const lyrics = (view === "settings" || view === "music-editor") && canManage(user);
    return c.json(sitePayload(rows, keys, c.req.url, c.env, lyrics, editing));
  } catch {
    // A failed read must never turn into an editable form filled with defaults.
    if (user?.role === "admin" || user?.role === "superadmin") {
      return c.json({ success: false, error: "Site settings are temporarily unavailable" }, 503);
    }
    return c.json(sitePayload([], keys, c.req.url, c.env, false));
  }
});
