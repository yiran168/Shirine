import { legalKey, publicLegal, storedLegal } from "../../core/legal-pages";
import { legalIds, parseLegal } from "../../../../shared/legal-pages";
import { Hono } from "hono";
import { managedPageSlugs } from "../../core/reader-index";
import { eq } from "drizzle-orm";
import type { Env, Variables } from "../../types";
import { getDb, schema } from "../../db";
import { requireAdmin } from "../../core/middleware";
import { navigationIssue, pageKey, safeNavigation } from "../../../../shared/navigation";
import { updateConfigRow } from "../../core/config/store";

export const navigationConfig = new Hono<{ Bindings: Env; Variables: Variables }>();

class NavigationConflict extends Error {}
navigationConfig.put("/legal-pages", requireAdmin, async c => {
  const body = await c.req.json().catch(() => null);
  const next = parseLegal(body?.settings);
  const previous = parseLegal(body?.previous);
  if (!previous || !next) return c.json({success:false,error:"请检查页面选择"},400);
  const { available } = await publicLegal(c.env,next);
  if (available.size !== legalIds(next).length) return c.json({success:false,error:"请使用公开、非空且已发布的独立页面"},400);
  try {
    await updateConfigRow(getDb(c.env.DB),schema.systemConfigs,legalKey,stored => {
      const current = JSON.stringify(storedLegal(JSON.stringify(stored)));
      if (JSON.stringify(previous) !== current && JSON.stringify(next) !== current) throw new NavigationConflict();
      return next;
    });
    return c.json({success:true,data:next});
  } catch (error) {
    if (error instanceof NavigationConflict) return c.json({success:false,code:"LEGAL_CHANGED",error:"页面设置已变更，请重新加载"},409);
    return c.json({success:false,error:"保存协议与隐私页失败"},500);
  }
});

navigationConfig.put("/navigation", requireAdmin, async c => {
  const body = await c.req.json().catch(() => null);
  if (!body || !Array.isArray(body.previous) || !Array.isArray(body.entries)) {
    return c.json({ success: false, error: "导航格式无效" }, 400);
  }
  const db = getDb(c.env.DB);
  const pages = await db.query.pages.findMany({ columns: { slug: true }, where: eq(schema.pages.draft, 0) });
  const available = new Set(pages.filter(p => !managedPageSlugs.has(p.slug)).map(p => pageKey(p.slug)));
  const issue = navigationIssue(body.entries, available);
  if (issue) return c.json({ success: false, code: issue, error: "请检查导航分组、页面及外链" }, 400);
  try {
    await updateConfigRow(db, schema.siteConfigs, "site", stored => {
      const current = JSON.stringify(safeNavigation(stored.navigation));
      if (current !== JSON.stringify(body.previous) && current !== JSON.stringify(body.entries)) throw new NavigationConflict();
      return { ...stored, navigation: body.entries };
    });
    return c.json({ success: true });
  } catch (err) {
    if (err instanceof NavigationConflict) return c.json({ success: false, code: "CONFLICT", error: "导航已更改，请重新加载" }, 409);
    return c.json({ success: false, error: "导航保存失败" }, 503);
  }
});
