import { momentInteractions, interaction } from "../core/interaction";
import { contentTags, storedTags } from "../../../shared/content-tags";
import { Hono } from "hono";
import { eq, desc, count, and, sql } from "drizzle-orm";
import { digest } from "../core/oauth-config";
import type { Env, Variables } from "../types";
import { getDb, schema } from "../db";
import { positiveId } from "../core/positive-id";
import { requireAdmin, requireEditor } from "../core/middleware";
import { initialDiscussion, validPolicy } from "../core/initial-discussion";
import type { MomentDto, MomentImageDto } from "../types/dto";

export const momentsRouter = new Hono<{ Bindings: Env; Variables: Variables }>();

const momentFields = ["content", "mood", "location", "images", "tags", "pinned", "draft"] as const;
const momentToken = (moment: typeof schema.moments.$inferSelect) =>
  digest(JSON.stringify([moment.id, ...momentFields.map(key => moment[key])]));

function normalizeMomentImages(raw: any): MomentImageDto[] {
  if (!raw) return [];
  let list = raw;
  if (typeof raw === "string") {
    try {
      list = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(list)) return [];

  return list
    .map((item) => {
      if (typeof item === "string") {
        return { src: item.trim(), alt: "" };
      }
      if (item && typeof item === "object" && typeof item.src === "string") {
        return { src: item.src.trim(), alt: String(item.alt || "") };
      }
      return null;
    })
    .filter((x): x is MomentImageDto => x !== null && x.src.length > 0);
}

function validMomentFields(body: unknown): body is Record<string, any> {
  if (!body || typeof body !== "object" || Array.isArray(body)) return false;
  const fields = body as Record<string, unknown>;
  if (["location", "mood"].some(key => key in fields && typeof fields[key] !== "string")) return false;
  if (["draft", "pinned"].some(key => key in fields && typeof fields[key] !== "boolean" && fields[key] !== 0 && fields[key] !== 1)) return false;
  if ("tags" in fields && !Array.isArray(fields.tags)) return false;
  // Keep both the legacy stringified array and the photos alias. Never turn
  // an invalid payload into a successful save that erases existing images.
  for (const name of ["images", "photos"]) {
    if (!(name in fields)) continue;
    let list = fields[name];
    if (typeof list === "string") {
      try { list = JSON.parse(list); } catch { return false; }
    }
    if (!Array.isArray(list) || list.some(item => typeof item === "string" ? !item.trim()
      : !item || typeof item.src !== "string" || !item.src.trim() ||
        (item.alt != null && typeof item.alt !== "string"))) return false;
  }
  return true;
}

function duplicateContent(error: unknown): boolean {
  // Drizzle can wrap the database error in a "Failed query" error.
  for (let depth = 0; error instanceof Error && depth < 4; depth++, error = error.cause) {
    if (error.message.includes("UNIQUE constraint failed: moments.content")) return true;
  }
  return false;
}
const duplicate = { success: false, code: "MOMENT_DUPLICATE", error: "已有相同正文的动态，请修改内容后重试" };

// List moments
momentsRouter.get("/", async (c) => {
  try {
    const user = c.get("user");
    const db = getDb(c.env.DB);
    if (c.req.query("view") === "count") {
      const [row] = await db.select({ total: count() }).from(schema.moments).where(eq(schema.moments.draft, 0));
      return c.json({ success: true, total: row.total });
    }
    const isAdmin = user && (user.role === "superadmin" || user.role === "admin");

    if (c.req.query("view") === "interactions") {
      // One request for all mounted and as-yet unmounted cards on account change.
      const summaries = await momentInteractions(c);
      return c.json({ success: true, data: Object.fromEntries(summaries), authenticated: !!user },
        200, { "Cache-Control": "private, no-store" });
    }

    const [allMoments, summaries] = await Promise.all([
      db.query.moments.findMany({
        where: !isAdmin ? eq(schema.moments.draft, 0) : undefined,
        orderBy: [desc(schema.moments.pinned), desc(schema.moments.createdAt), desc(schema.moments.id)],
      }),
      momentInteractions(c),
    ]);

    const formatted: MomentDto[] = await Promise.all(allMoments.map(async (m) => {
      return {
        id: m.id,
        interaction: summaries.get("moment:" + m.id) ?? interaction(null, !!user),
        editToken: isAdmin ? await momentToken(m) : undefined,
        content: m.content,
        location: m.location || "",
        mood: m.mood || "",
        images: normalizeMomentImages(m.images),
        tags: storedTags(m.tags),
        pinned: m.pinned === 1,
        draft: m.draft === 1,
        createdAt: m.createdAt,
        updatedAt: m.updatedAt,
      };
    }));

    return c.json({ success: true, data: formatted });
  } catch (err: any) {
    return c.json({ success: false, error: "Failed to fetch moments" }, 500);
  }
});

// Admin: Create moment (accepts photos or images #25, #26, #51)
momentsRouter.post("/", requireEditor, async (c) => {
  try {
    const user = c.get("user")!;
    const db = getDb(c.env.DB);
    const body = await c.req.json();
    if (!validMomentFields(body)) return c.json({ success: false, error: "动态格式无效" }, 400);
    const { content, location = "", mood = "", images, photos, tags = [], pinned = false, draft = false } = body;

    if (!content || typeof content !== "string" || !content.trim()) {
      return c.json({ success: false, error: "Content is required" }, 400);
    }

    const rawImages = images || photos || [];
    const normalizedImages = normalizeMomentImages(rawImages);

    const { commentPolicy } = body;
    if (commentPolicy !== undefined && !validPolicy(commentPolicy)) {
      return c.json({ success: false, error: "评论权限无效" }, 400);
    }
    const insert = db
      .insert(schema.moments)
      .values({
        content: content.trim(),
        location: location?.trim() || "",
        mood: mood?.trim() || "",
        images: JSON.stringify(normalizedImages),
        tags: JSON.stringify(contentTags(tags)),
        pinned: pinned ? 1 : 0,
        draft: draft ? 1 : 0,
        uid: user.id,
      });
    let moment;
    if (commentPolicy === undefined) {
      [moment] = await insert.returning();
    } else {
      const query = insert.toSQL();
      const [created] = await c.env.DB.batch([
        c.env.DB.prepare(query.sql).bind(...query.params),
        initialDiscussion(c.env.DB, "moment", commentPolicy),
      ]);
      moment = await db.query.moments.findFirst({ where: eq(schema.moments.id, created.meta.last_row_id) });
    }

    return c.json({
      success: true,
      data: moment,
      moment,
    });
  } catch (err: any) {
    if (duplicateContent(err)) return c.json(duplicate, 409);
    return c.json({ success: false, error: "Failed to create moment" }, 500);
  }
});

// Admin: Update moment
momentsRouter.put("/:id", requireEditor, async (c) => {
  try {
    const db = getDb(c.env.DB);
    const id = positiveId(c.req.param("id"));
    if (id === null) {
      return c.json({ success: false, error: "Invalid moment ID" }, 400);
    }

    const existing = await db.query.moments.findFirst({
      where: eq(schema.moments.id, id),
    });
    if (!existing) {
      return c.json({ success: false, error: "Moment not found" }, 404);
    }

    const body = await c.req.json();

    if (!validMomentFields(body)) return c.json({ success: false, error: "动态格式无效" }, 400);
    const updates: Partial<typeof schema.moments.$inferInsert> = {
      updatedAt: new Date(),
    };
    const conflict = { success: false, code: "MOMENT_CONFLICT", error: "动态已在其他窗口修改，请暂存后重新打开" };
    if (body.editToken !== undefined && body.editToken !== await momentToken(existing)) return c.json(conflict, 409);
    if (body.content !== undefined && (typeof body.content !== "string" || !body.content.trim())) {
      return c.json({ success: false, error: "动态内容不能为空" }, 400);
    }
    if (body.content !== undefined) updates.content = body.content.trim();
    if (body.location !== undefined) updates.location = body.location.trim();
    if (body.mood !== undefined) updates.mood = body.mood.trim();
    if (body.images !== undefined || body.photos !== undefined) {
      const raw = body.images || body.photos || [];
      updates.images = JSON.stringify(normalizeMomentImages(raw));
    }
    if (body.tags !== undefined) {
      updates.tags = JSON.stringify(contentTags(body.tags));
    }
    if (body.pinned !== undefined) updates.pinned = body.pinned ? 1 : 0;
    if (body.draft !== undefined) updates.draft = body.draft ? 1 : 0;

    const updated = await db
      .update(schema.moments)
      .set(updates)
      .where(and(eq(schema.moments.id, id), ...momentFields.map(key => sql`${schema.moments[key]} IS ${existing[key]}`)))
      .returning();
    if (!updated[0]) return c.json(conflict, 409);

    return c.json({
      success: true,
      data: updated[0],
      moment: updated[0],
    });
  } catch (err: any) {
    if (duplicateContent(err)) return c.json(duplicate, 409);
    return c.json({ success: false, error: "Failed to update moment" }, 500);
  }
});

// Admin: Delete moment
momentsRouter.delete("/:id", requireAdmin, async (c) => {
  try {
    const db = getDb(c.env.DB);
    const id = positiveId(c.req.param("id"));
    if (id === null) {
      return c.json({ success: false, error: "Invalid moment ID" }, 400);
    }

    const existing = await db.query.moments.findFirst({
      where: eq(schema.moments.id, id),
    });
    if (!existing) {
      return c.json({ success: false, error: "Moment not found" }, 404);
    }

    await db.delete(schema.moments).where(eq(schema.moments.id, id));
    return c.json({ success: true, message: "Moment deleted successfully" });
  } catch (err: any) {
    return c.json({ success: false, error: "Failed to delete moment" }, 500);
  }
});
