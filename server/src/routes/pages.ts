import { isPageSlug, normalizePageSlug } from "../../../shared/page-path";
import { contentWindow } from "../core/content-window";
import { fitsContentRow, tooLarge } from "../../../shared/content-size";
import { legalSettings } from "../core/legal-pages";
import { legalIds, legalSlug } from "../../../shared/legal-pages";
import { canManage } from "../../../shared/workspace-access";
import { Hono } from "hono";
import { eq, desc, and, notInArray } from "drizzle-orm";
import type { Env, Variables } from "../types";
import { getDb, schema } from "../db";
import { requireAdmin, requireEditor } from "../core/middleware";
import type { PageDto } from "../types/dto";

export const pagesRouter = new Hono<{ Bindings: Env; Variables: Variables }>();

const MANAGED_SLUGS = new Set(["skills", "projects", "devices"]);

const RESERVED_SLUGS = new Set([
  "admin",
  "api",
  "posts",
  "albums",
  "moments",
  "friends",
  "tags",
  "categories",
  "archive",
  "rss",
  "atom",
  "pages",
  "page",
  "404",
  "timeline",
  "anime",
  "compass",
  ...MANAGED_SLUGS,
]);

// List all pages
pagesRouter.get("/", async (c) => {
  try {
    const user = c.get("user");
    const db = getDb(c.env.DB);
    const isAdmin = user && (user.role === "superadmin" || user.role === "admin");

    // Navigation is public, including when rendered on behalf of an administrator.
    if (c.req.query("view") === "navigation") {
      const [policies,items] = await Promise.all([legalSettings(c.env),db.query.pages.findMany({
        columns: { id: true, slug: true, title: true, icon: true },
        where: eq(schema.pages.draft, 0),
        orderBy: [desc(schema.pages.createdAt), desc(schema.pages.id)],
      })]);
      const hidden = new Set(policies.inMenu ? [] : legalIds(policies));
      return c.json({ success: true, data: items.filter(p => !MANAGED_SLUGS.has(p.slug) && !hidden.has(p.id))
        .map(({slug,title,icon}) => ({slug,title,icon})) });
    }

    const where = and(isAdmin ? undefined : eq(schema.pages.draft, 0), notInArray(schema.pages.slug,[...MANAGED_SLUGS]));
    const orderBy = [desc(schema.pages.createdAt), desc(schema.pages.id)];
    const {offset,limit,nextOffset} = await contentWindow(db,schema.pages,where,orderBy,c.req.query("offset"));
    const allPages = limit ? await db.query.pages.findMany({where, orderBy, limit, offset}) : [];

    // Dedicated feature managers own these routes. Keep legacy rows intact,
    // but do not advertise a second editor or duplicate navigation entry.
    const formatted: (PageDto & { status?: string })[] = allPages.map((p) => ({
      id: p.id,
      slug: p.slug,
      title: p.title,
      content: p.content,
      icon: p.icon || "",
      draft: p.draft === 1,
      status: p.draft === 1 ? "draft" : "published",
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
    }));

    const policies = isAdmin ? await legalSettings(c.env) : null;
    return c.json({ success: true, data: formatted, nextOffset, ...(policies ? {
      linkedPages: legalIds(policies), ...(canManage(user) ? { legal: policies } : {}),
    } : {}) });
  } catch (err: any) {
    return c.json({ success: false, error: "Failed to fetch pages" }, 500);
  }
});

// Get page by slug
pagesRouter.get("/:slug", async (c) => {
  try {
    const user = c.get("user");
    const db = getDb(c.env.DB);
    const slug = c.req.param("slug");
    const isAdmin = user && (user.role === "superadmin" || user.role === "admin");

    const page = await db.query.pages.findFirst({
      where: eq(schema.pages.slug, slug),
    });

    if (!page) {
      return c.json({ success: false, error: "Page not found" }, 404);
    }

    if (page.draft === 1 && !isAdmin) {
      return c.json({ success: false, error: "Page not published" }, 404);
    }

    const pageDto: PageDto = {
      id: page.id,
      slug: page.slug,
      title: page.title,
      content: page.content,
      icon: page.icon || "",
      draft: page.draft === 1,
      createdAt: page.createdAt,
      updatedAt: page.updatedAt,
    };

    return c.json({
      success: true,
      data: pageDto,
      page: pageDto,
    });
  } catch (err: any) {
    return c.json({ success: false, error: "Failed to fetch page" }, 500);
  }
});

// Admin: Create page (with reserved route check #65 and duplicate 409 check #66)
pagesRouter.post("/", requireEditor, async (c) => {
  try {
    const user = c.get("user")!;
    const db = getDb(c.env.DB);
    const body = await c.req.json();
    const { slug, title, content, icon = "" } = body;
    const isDraft = body.draft !== undefined ? Boolean(body.draft) : body.status === "draft";

    if (!slug || typeof slug !== "string" || !slug.trim()) {
      return c.json({ success: false, error: "Slug is required" }, 400);
    }
    if (!title || typeof title !== "string" || !title.trim()) {
      return c.json({ success: false, error: "Title is required" }, 400);
    }
    if (!content || typeof content !== "string") {
      return c.json({ success: false, error: "Content is required" }, 400);
    }

    const cleanSlug = normalizePageSlug(slug);
    if (!isPageSlug(cleanSlug)) return c.json({ success: false, code: "INVALID_PAGE_SLUG", error: "Invalid page slug" }, 400);
    if (RESERVED_SLUGS.has(cleanSlug)) {
      return c.json(
        {
          success: false,
          error: `Slug "${cleanSlug}" is reserved for system routes. Please pick another slug.`,
        },
        400
      );
    }

    // Check if slug exists
    const existing = await db.query.pages.findFirst({
      where: eq(schema.pages.slug, cleanSlug),
    });
    if (existing) {
      return c.json({ success: false, error: `Page slug "${cleanSlug}" already exists` }, 409);
    }

    if (!fitsContentRow({title,slug:cleanSlug,content,icon})) return c.json(tooLarge,413);
    const inserted = await db
      .insert(schema.pages)
      .values({
        slug: cleanSlug,
        title: title.trim(),
        content,
        icon: typeof icon === "string" ? icon.trim() : "",
        draft: isDraft ? 1 : 0,
        uid: user.id,
      })
      .returning();

    return c.json({
      success: true,
      data: inserted[0],
      page: inserted[0],
    });
  } catch (err: any) {
    if (err.message?.includes("UNIQUE")) {
      return c.json({ success: false, error: "Page slug already exists" }, 409);
    }
    return c.json({ success: false, error: "Failed to create page" }, 500);
  }
});

// Admin: Update page
pagesRouter.put("/:idOrSlug", requireEditor, async (c) => {
  try {
    const db = getDb(c.env.DB);
    const idOrSlug = c.req.param("idOrSlug") || "";
    if (!idOrSlug) {
      return c.json({ success: false, error: "Page slug or ID is required" }, 400);
    }
    const isId = /^\d+$/.test(idOrSlug);

    let existing = null;
    if (isId) {
      existing = await db.query.pages.findFirst({
        where: eq(schema.pages.id, parseInt(idOrSlug, 10)),
      });
    }
    if (!existing) {
      existing = await db.query.pages.findFirst({
        where: eq(schema.pages.slug, idOrSlug),
      });
    }

    if (!existing) {
      return c.json({ success: false, error: "Page not found" }, 404);
    }

    const body = await c.req.json();
    const updates: Partial<typeof schema.pages.$inferInsert> = {
      updatedAt: new Date(),
    };

    if (body.title !== undefined) updates.title = body.title.trim();
    if (body.content !== undefined) updates.content = body.content;
    if (body.icon !== undefined) updates.icon = typeof body.icon === "string" ? body.icon.trim() : "";
    if (body.draft !== undefined) {
      updates.draft = body.draft ? 1 : 0;
    } else if (body.status !== undefined) {
      updates.draft = body.status === "draft" ? 1 : 0;
    }
    if (body.slug !== undefined) {
      const cleanSlug = normalizePageSlug(body.slug);
      if (cleanSlug !== existing.slug && !isPageSlug(cleanSlug)) {
        return c.json({ success: false, code: "INVALID_PAGE_SLUG", error: "Invalid page slug" }, 400);
      }
      if (cleanSlug !== existing.slug && RESERVED_SLUGS.has(cleanSlug)) {
        return c.json({ success: false, error: `Slug "${cleanSlug}" is reserved` }, 400);
      }
      updates.slug = cleanSlug;
    }

    if (legalIds(await legalSettings(c.env)).includes(existing.id)) {
      if (updates.draft && body.confirmLegalPage !== existing.id) return c.json({
        success:false, code:"LEGAL_PAGE_IN_USE",error:"页面已用于注册与页脚，撤回后会隐藏相关链接",
      },409);
      if (updates.slug !== undefined && !legalSlug(updates.slug)) return c.json({success:false,error:"请使用有效的独立页路径"},400);
      if (!updates.draft && body.content !== undefined && (typeof body.content !== "string" || !body.content.trim()))
        return c.json({success:false,error:"已关联页面的正文不能为空"},400);
    }
    if (!fitsContentRow({...existing,...updates})) return c.json(tooLarge,413);
    const updated = await db
      .update(schema.pages)
      .set(updates)
      .where(eq(schema.pages.id, existing.id))
      .returning();

    return c.json({
      success: true,
      data: updated[0],
      page: updated[0],
    });
  } catch (err: any) {
    if (err.message?.includes("UNIQUE")) {
      return c.json({ success: false, error: "Page slug already exists" }, 409);
    }
    return c.json({ success: false, error: "Failed to update page" }, 500);
  }
});

// Admin: Delete page
pagesRouter.delete("/:idOrSlug", requireAdmin, async (c) => {
  try {
    const db = getDb(c.env.DB);
    const idOrSlug = c.req.param("idOrSlug") || "";
    if (!idOrSlug) {
      return c.json({ success: false, error: "Page slug or ID is required" }, 400);
    }
    const isId = /^\d+$/.test(idOrSlug);

    let existing = null;
    if (isId) {
      existing = await db.query.pages.findFirst({
        where: eq(schema.pages.id, parseInt(idOrSlug, 10)),
      });
    }
    if (!existing) {
      existing = await db.query.pages.findFirst({
        where: eq(schema.pages.slug, idOrSlug),
      });
    }

    if (!existing) {
      return c.json({ success: false, error: "Page not found" }, 404);
    }

    if (legalIds(await legalSettings(c.env)).includes(existing.id) && c.req.query("confirmLegalPage") !== String(existing.id))
      return c.json({success:false,code:"LEGAL_PAGE_IN_USE",error:"页面已用于注册与页脚，删除后会隐藏相关链接"},409);
    await db.delete(schema.pages).where(eq(schema.pages.id, existing.id));
    return c.json({ success: true, message: "Page deleted successfully" });
  } catch (err: any) {
    return c.json({ success: false, error: "Failed to delete page" }, 500);
  }
});
