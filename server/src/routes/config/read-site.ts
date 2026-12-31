import { Hono } from "hono";
import type { Env, Variables } from "../../types";
import { getDb } from "../../db";
import { canManage } from "../../../../shared/workspace-access";
import { isPageSection } from "../../../../shared/site-sections";
import { readSiteRows, sitePayload, siteSelection } from "../../core/config/read-site";
import { readReaderSnapshot, readVisitLayout } from "../../core/config/reader";

export const siteReader = new Hono<{ Bindings: Env; Variables: Variables }>();

siteReader.get("/reader", async c => {
  const section = c.req.query("section");
  const stats = c.req.query("stats");
  if ((section !== undefined && !isPageSection(section)) || (stats !== undefined && stats !== "1")) {
    return c.json({ success: false, error: "Invalid reader options" }, 400);
  }
  try {
    const { data, origins } = await readReaderSnapshot(c.env, c.req.url, section, stats === "1");
    c.set("publicMediaOrigins", origins);
    return c.json({ success: true, data });
  } catch {
    // Permit the frontend to recover unaffected sections independently.
    return c.json({ success: false, code: "READER_UNAVAILABLE" }, 503);
  }
});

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
    if (view === "layout") {
      const { layout, origins, policy } = await readVisitLayout(c.env, c.req.url, section);
      c.set("publicMediaOrigins", origins);
      return c.json({ success: true, data: layout, policy });
    }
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
