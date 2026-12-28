import { live, moveToTrash } from "../core/content-lifecycle";
import { recordChange } from "../core/journal";
import { momentSummary } from "../../../shared/content-summary";
import { parseMemberContent } from "../../../shared/member-content";
import { hiddenMedia } from "../core/post-visibility";
import { contentWindow } from "../core/content-window";
import { fitsContentRow, tooLarge } from "../../../shared/content-size";
import { momentVideo, momentVideos, videoFields, readMomentVideos } from "../../../shared/moment-video";
import { momentInteractions, interaction } from "../core/interaction";
import { validateTaxonomy } from "../core/content-taxonomy";
import { contentTags, storedTags } from "../../../shared/content-tags";
import { Hono } from "hono";
import { eq, desc, and, sql } from "drizzle-orm";
import { publishedMoments } from "../core/reader-index";
import { digest } from "../core/crypto";
import type { Env, Variables } from "../types";
import { getDb, schema } from "../db";
import { positiveId } from "../core/positive-id";
import { requireAdmin, requireEditor } from "../core/middleware";
import { initialDiscussion, validPolicy } from "../core/initial-discussion";
import type { MomentDto, MomentImageDto } from "../types/dto";

export const momentsRouter = new Hono<{ Bindings: Env; Variables: Variables }>();

const momentFields = ["content", "category", "mood", "location", "images", "video", "tags", "pinned", "draft"] as const;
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
  if (["location", "mood", "category"].some(key => key in fields && typeof fields[key] !== "string")) return false;
  if (["draft", "pinned"].some(key => key in fields && typeof fields[key] !== "boolean" && fields[key] !== 0 && fields[key] !== 1)) return false;
  if (fields.video != null && !momentVideo(fields.video)) return false;
  if ("videos" in fields && ("video" in fields || !Array.isArray(fields.videos))) return false;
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

// Return filter choices without transferring or rendering the rest of the
// timeline. A malformed legacy tag list must not break the first ten cards.
// Limit the number and length of chips rendered on the first screen. Later
// cards still contribute their own tags, and direct links are never truncated.
async function publicFilters(db: D1Database) {
  const [total, categories, tags] = await db.batch<{total?:number; label?:string}>([
    publishedMoments(db),
    db.prepare(`SELECT DISTINCT category AS label FROM moments
      WHERE draft=0 AND length(category) BETWEEN 1 AND 160 ORDER BY label LIMIT 300`),
    db.prepare(`SELECT DISTINCT trim(j.value) AS label FROM moments m,
        json_each(CASE WHEN json_valid(m.tags) THEN
          CASE WHEN json_type(m.tags)='array' THEN m.tags ELSE '[]' END ELSE '[]' END) j
      WHERE m.draft=0 AND j.type='text' AND length(trim(j.value)) BETWEEN 1 AND 160
      ORDER BY label LIMIT 300`),
  ]);
  return {
    total: Number(total.results[0]?.total),
    categories: categories.results.map(row=>String(row.label)),
    tags: tags.results.map(row=>String(row.label)),
  };
}

async function formatMoment(
  m: typeof schema.moments.$inferSelect, summaries: Awaited<ReturnType<typeof momentInteractions>>,
  authenticated: boolean, staffCounts?: Map<string,number>,
): Promise<MomentDto> {
  const parsed = parseMemberContent(m.content, authenticated);
  const media = videoFields(m.video);
  let images = normalizeMomentImages(m.images);
  if (!authenticated && parsed.hasMemberContent) {
    const hidden = hiddenMedia(m.content, parsed.content);
    // Count the remaining photos before each video to preserve mixed order.
    const kept = [0];
    images = images.filter(image => {
      const visible = !hidden(image.src);
      kept.push(kept[kept.length-1]+Number(visible));
      return visible;
    });
    media.videos = media.videos.filter(item => !hidden(item.url)).map(item => ({
      ...item, cover: hidden(item.cover) ? "" : item.cover,
      after: kept[item.after] ?? images.length,
    }));
    media.video = media.videos.length ? momentVideo(media.videos[0]) : null;
  }
  return {
    id: m.id,
    ...(staffCounts ? { commentCount: staffCounts.get("moment:" + m.id) ?? 0 } : {}),
    ...(staffCounts && !m.draft ? { publishedAt: m.publishedAt ?? m.createdAt } : {}),
    interaction: summaries.get("moment:" + m.id) ?? interaction(null, authenticated),
    editToken: staffCounts ? await momentToken(m) : undefined,
    content: staffCounts ? m.content : parsed.content,
    ...(parsed.hasMemberContent ? { hasMemberContent:true, publicSummary:momentSummary(m.content) } : {}),
    location: m.location || "",
    mood: m.mood || "",
    category: m.category || "",
    images,
    ...media,
    tags: storedTags(m.tags),
    pinned: m.pinned === 1,
    draft: m.draft === 1,
    createdAt: m.createdAt,
    updatedAt: m.updatedAt,
  };
}

// Always read the public version, even if an administrator opens the share link.
momentsRouter.get("/:id", async c => {
  const id = positiveId(c.req.param("id"));
  const unavailable = { success: false, error: "Moment not found" };
  if (!id) return c.json(unavailable,404);
  const row = await getDb(c.env.DB).query.moments.findFirst({
    where: and(eq(schema.moments.id,id), eq(schema.moments.draft,0)),
  });
  if (!row) return c.json(unavailable,404);
  const summaries = await momentInteractions(c, undefined, [id]);
  return c.json({ success: true, data: await formatMoment(row, summaries, !!c.get("user")) },
    200, { "Cache-Control": "private, no-store" });
});

// List moments
momentsRouter.get("/", async (c) => {
  try {
    const user = c.get("user");
    const db = getDb(c.env.DB);
    if (c.req.query("view") === "count") {
      const total = await publishedMoments(c.env.DB).first<number>("total");
      return c.json({ success: true, total });
    }
    const feed = c.req.query("feed") === "1";
    const isAdmin = !feed && c.req.query("public") !== "1" && user && (user.role === "superadmin" || user.role === "admin");

    if (c.req.query("view") === "interactions") {
      // One request for all mounted and as-yet unmounted cards on account change.
      const summaries = await momentInteractions(c);
      return c.json({ success: true, data: Object.fromEntries(summaries), authenticated: !!user },
        200, { "Cache-Control": "private, no-store" });
    }

    const staffCounts = isAdmin ? new Map<string,number>() : undefined;
    const where = isAdmin ? live("moment",schema.moments.id) : eq(schema.moments.draft, 0);
    const orderBy = [desc(schema.moments.createdAt), desc(schema.moments.id)];
    if (!feed) orderBy.unshift(desc(schema.moments.pinned));
    const {offset,limit,nextOffset} = await contentWindow(db,schema.moments,where,orderBy,c.req.query("offset"),
      c.req.query("initial")==="1" ? 10 : 100);
    if (feed) {
      const rows = limit ? await db.query.moments.findMany({ where, orderBy, limit, offset,
        columns: {id:true,content:true,createdAt:true} }) : [];
      return c.json({ success:true, data:rows.map(({id,content,createdAt}) =>
        ({id,content:momentSummary(content),createdAt})) });
    }
    const allMoments = limit ? await db.query.moments.findMany({ where, orderBy, limit, offset }) : [];
    const summaries = await momentInteractions(c, staffCounts, allMoments.map(row=>row.id));

    const formatted = await Promise.all(allMoments.map(row => formatMoment(row, summaries, !!user, staffCounts)));

    const filters = !isAdmin && !offset && nextOffset !== null && c.req.query("initial")==="1"
      ? await publicFilters(c.env.DB).catch(() => undefined) : undefined;
    return c.json({ success: true, data: formatted, nextOffset, filters });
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
    const videos=body.videos===undefined?undefined:momentVideos(body.videos,normalizedImages.length);
    if (videos===null) return c.json({success:false,error:"视频链接或位置无效"},400);

    const { commentPolicy } = body;
    if (commentPolicy !== undefined && !validPolicy(commentPolicy)) {
      return c.json({ success: false, error: "评论权限无效" }, 400);
    }
    const values = {
        content: content.trim(),
        location: location?.trim() || "",
        mood: mood?.trim() || "",
        category: body.category?.trim() || "",
        images: JSON.stringify(normalizedImages),
        video: videos ? JSON.stringify(videos) : body.video == null ? "" : JSON.stringify(momentVideo(body.video)),
        tags: JSON.stringify(contentTags(tags)),
        pinned: pinned ? 1 : 0,
        draft: draft ? 1 : 0,
        uid: user.id,
    };
    if (!fitsContentRow(values)) return c.json(tooLarge,413);
    const insert = db.insert(schema.moments).values(values);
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

    if (moment) await recordChange(c,"moment",moment.id,"create",{},moment);
    return c.json({
      success: true,
      data: moment ? { ...moment, ...videoFields(moment.video) } : moment,
      moment: moment ? { ...moment, ...videoFields(moment.video) } : moment,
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
      where: and(eq(schema.moments.id, id), live("moment", schema.moments.id)),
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
    const taxonomy = validateTaxonomy(body, existing);
    if (taxonomy === "invalid") return c.json({ success: false, error: "动态分类或标签格式无效" }, 400);
    if (taxonomy === "changed") return c.json(conflict, 409);
    if (body.content !== undefined && (typeof body.content !== "string" || !body.content.trim())) {
      return c.json({ success: false, error: "动态内容不能为空" }, 400);
    }
    if (body.content !== undefined) updates.content = body.content.trim();
    if (body.category !== undefined) updates.category = body.category.trim();
    if (body.location !== undefined) updates.location = body.location.trim();
    if (body.mood !== undefined) updates.mood = body.mood.trim();
    if (body.images !== undefined || body.photos !== undefined) {
      const raw = body.images || body.photos || [];
      updates.images = JSON.stringify(normalizeMomentImages(raw));
    }
    if (body.tags !== undefined) {
      updates.tags = JSON.stringify(contentTags(body.tags));
    }
    if (body.videos!==undefined) {
      const videos=momentVideos(body.videos,normalizeMomentImages(updates.images??existing.images).length);
      if (!videos) return c.json({success:false,error:"视频链接或位置无效"},400);
      // Reopening a legacy single-video entry should not count as a new publication.
      if (JSON.stringify(videos) !== JSON.stringify(readMomentVideos(existing.video))) {
        updates.video=JSON.stringify(videos);
      }
    } else if (body.video!==undefined) {
      const previous=readMomentVideos(existing.video);
      if (previous.length>1 || previous[0]?.after>0) return c.json(conflict,409);
      const next = body.video === null ? "" : JSON.stringify(momentVideo(body.video));
      if (JSON.stringify(previous) !== JSON.stringify(readMomentVideos(next))) updates.video = next;
    } else if (updates.images!==undefined) {
      const count=normalizeMomentImages(updates.images).length;
      const videos=readMomentVideos(existing.video);
      if(videos.some(v=>v.after>count))updates.video=JSON.stringify(videos.map(v=>({...v,after:Math.min(count,v.after)})));
    }
    if (body.pinned !== undefined) updates.pinned = body.pinned ? 1 : 0;
    if (body.draft !== undefined) {
      updates.draft = body.draft ? 1 : 0;
      // Anchor an old publication before withdrawal. A genuine draft receives
      // its first publication day only when released, even on a later date.
      if (!existing.publishedAt && updates.draft !== existing.draft)
        updates.publishedAt = existing.draft ? updates.updatedAt : existing.createdAt;
    }

    if (!fitsContentRow({...existing,...updates})) return c.json(tooLarge,413);
    const updated = await db
      .update(schema.moments)
      .set(updates)
      .where(and(eq(schema.moments.id, id), ...momentFields.map(key => sql`${schema.moments[key]} IS ${existing[key]}`)))
      .returning();
    if (!updated[0]) return c.json(conflict, 409);
    await recordChange(c,"moment",id,"edit",existing,updates);
    if (body.taxonomyOnly === true) return c.json({ success: true });

    return c.json({
      success: true,
      data: { ...updated[0], ...videoFields(updated[0].video) },
      moment: { ...updated[0], ...videoFields(updated[0].video) },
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
      where: and(eq(schema.moments.id, id), live("moment", schema.moments.id)),
    });
    if (!existing) {
      return c.json({ success: false, error: "Moment not found" }, 404);
    }

    return await moveToTrash(c, "moment", id, existing.draft);
  } catch (err: any) {
    return c.json({ success: false, error: "Failed to delete moment" }, 500);
  }
});
