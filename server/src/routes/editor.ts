import { activeAutosave } from "../core/content-lifecycle";
import { reviewRouter } from "./post-review";
import { momentVideo, momentVideos } from "../../../shared/moment-video";
import { storedTags } from "../../../shared/content-tags";
import { validFocus } from "../../../shared/cover-focus";
import { Hono } from "hono";
import type { Env, Variables } from "../types";
import { requireAdmin } from "../core/middleware";
import { positiveId } from "../core/positive-id";
import { authAttemptBudget } from "../core/auth-attempt-budget";
import { backfillPublicText } from "../core/post-search";
import { writingDocument, writingSuggestions } from "../core/writing-document";

// Admin-only. Drafts belong to the current editor. Historical published text is shared by admins.
export const editorRouter = new Hono<{ Bindings: Env; Variables: Variables }>();
editorRouter.route("/reviews", reviewRouter);
editorRouter.post("/search-index", requireAdmin, authAttemptBudget(90, 60, "editor-index"), async c => {
  const remaining = await backfillPublicText(c.env.DB);
  return c.json({ success: true, remaining });
});

const invalid = { success: false, error: "无效的文稿或版本编号" };
const conflict = { success: false, error: "其他窗口已修改暂存稿，当前内容仍在编辑器中，请先备份再重新打开" };
const validSlot = (slot: string) => {
  const key = slot.replace(/^moment-/, "");
  return key === "new" || positiveId(key) !== null;
};
const ttl = 30 * 86400;

editorRouter.get("/document/:kind/:id", async c => {
  const kind = c.req.param("kind");
  const id = positiveId(c.req.param("id"));
  if (!id || (kind !== "post" && kind !== "moment")) return c.json(invalid, 400);
  const data = await writingDocument(c.env.DB, c.get("user")!, kind, id);
  if (data === null)
    return c.json({ success: false, code: "INVALID_ATTACHMENTS", error: "无法完整读取动态附件，已保留原始数据。" }, 422);
  if (!data) return c.json(invalid, 404);
  return c.json({ success: true, data });
});

editorRouter.get("/labels/:kind", async c => {
  const kind = c.req.param("kind");
  if (kind !== "post" && kind !== "moment") return c.json(invalid, 400);
  return c.json({ success: true, data: await writingSuggestions(c.env.DB, kind) });
});

editorRouter.get("/history/:id", async c => {
  const id = positiveId(c.req.param("id"));
  if (!id) return c.json(invalid, 400);
  const versions = await c.env.DB.prepare(`SELECT id, substr(title,1,120) title, length(content) size, created_at AS createdAt
    FROM post_revisions WHERE post_id = ? AND NOT EXISTS (SELECT 1 FROM content_trash WHERE kind='post' AND target_id=post_id) ORDER BY id DESC LIMIT 10`).bind(id).all();
  return c.json({ success: true, versions: versions.results });
});

editorRouter.get("/history/:id/:version", async c => {
  const id = positiveId(c.req.param("id"));
  const version = positiveId(c.req.param("version"));
  if (!id || !version) return c.json(invalid, 400);
  const row = await c.env.DB.prepare(`SELECT title,content,description,category,tags,image,cover_focus AS coverFocus,created_at AS createdAt
    FROM post_revisions WHERE post_id = ? AND NOT EXISTS (SELECT 1 FROM content_trash WHERE kind='post' AND target_id=post_id) AND id = ?`).bind(id, version).first<{ tags: string }>();
  if (!row) return c.json(invalid, 404);
  const tags = storedTags(row.tags).join(", ");
  return c.json({ success: true, document: { ...row, tags } });
});

editorRouter.get("/draft/:slot", async c => {
  const slot = c.req.param("slot");
  if (!validSlot(slot)) return c.json(invalid, 400);
  const row = await c.env.DB.prepare(`SELECT version,document,updated_at AS updatedAt FROM editor_drafts
    WHERE ${activeAutosave} AND user_id=? AND slot=? AND updated_at > unixepoch()-?`)
    .bind(c.get("user")!.id, slot, ttl).first<{ version: string; document: string; updatedAt: number }>();
  return c.json({ success: true, draft: row ? { ...row, document: JSON.parse(row.document) } : null });
});

editorRouter.put("/draft/:slot", authAttemptBudget(80, 60, "editor-drafts"), async c => {
  const slot = c.req.param("slot");
  const userId = c.get("user")!.id;
  const body = await c.req.json().catch(() => null);
  const source = body?.document;
  if (!validSlot(slot) || !source || typeof source.content !== "string" ||
    typeof body.version !== "string" || body.version.length > 40) return c.json(invalid, 400);
  const moment = slot.startsWith("moment-");
  const doc: Record<string, string | string[] | NonNullable<ReturnType<typeof momentVideos>>> = {};
  // No passwords, access configuration, signed tokens or arbitrary form fields.
  for (const key of moment ? ["content", "location", "mood", "tags", "category"] : ["title", "content", "description", "category", "tags", "image"]) {
    if (typeof source[key] === "string") doc[key] = source[key];
  }
  if (!moment && validFocus(source.coverFocus)) doc.coverFocus = source.coverFocus;
  if (moment && source.videos!==undefined) {
    const videos=momentVideos(source.videos,Array.isArray(source.photos)?source.photos.length:0);
    if (!videos || source.videoUrl || source.videoCover || source.videoTitle) return c.json(invalid,400);
    doc.videos=videos;
  } else if (moment && (source.videoUrl || source.videoCover || source.videoTitle)) {
    const video = momentVideo({ url:source.videoUrl, cover:source.videoCover, title:source.videoTitle });
    if (!video) return c.json(invalid, 400);
    doc.videoUrl = video.url;
    doc.videoTitle = video.title;
    doc.videoCover = video.cover;
  }
  if (moment && "photos" in source) {
    if (!Array.isArray(source.photos) || source.photos.some((s: unknown) => typeof s !== "string" || !s.trim())) return c.json(invalid, 400);
    doc.photos = source.photos;
    if ("captions" in source) {
      if (!Array.isArray(source.captions) || source.captions.length !== source.photos.length ||
          source.captions.some((s: unknown) => typeof s !== "string")) return c.json(invalid, 400);
      doc.captions = source.captions;
    }
  }
  const serialized = JSON.stringify(doc);
  if (new TextEncoder().encode(serialized).length > 1_000_000) {
    return c.json({ success: false, error: "文稿大于 1 MB，暂存已暂停，请下载备份" }, 413);
  }
  const db = c.env.DB;
  const postId = positiveId(slot);
  const momentId = moment ? positiveId(slot.slice(7)) : null;
  const version = crypto.randomUUID();
  const write = body.version
    ? db.prepare(`UPDATE editor_drafts SET document=?, version=?, updated_at=unixepoch()
        WHERE ${activeAutosave} AND user_id=? AND slot=? AND version=?`).bind(serialized, version, userId, slot, body.version)
    : db.prepare(`INSERT OR IGNORE INTO editor_drafts(user_id,slot,post_id,moment_id,version,document)
        SELECT ?,?,?,?,?,? WHERE (? IS NULL OR EXISTS(SELECT 1 FROM posts WHERE id=? AND NOT EXISTS(SELECT 1 FROM content_trash WHERE kind='post' AND target_id=posts.id)))
        AND (? IS NULL OR EXISTS(SELECT 1 FROM moments WHERE id=? AND NOT EXISTS(SELECT 1 FROM content_trash WHERE kind='moment' AND target_id=moments.id)))`)
        .bind(userId, slot, postId, momentId, version, serialized, postId, postId, momentId, momentId);
  const result = await db.batch([
    db.prepare("DELETE FROM editor_drafts WHERE updated_at <= unixepoch()-?").bind(ttl),
    write,
  ]);
  if (!result[1].meta.changes) return c.json(conflict, 409);
  return c.json({ success: true, version });
});

editorRouter.delete("/draft/:slot", async c => {
  const slot = c.req.param("slot");
  const version = c.req.query("version");
  if (!validSlot(slot) || !version || version.length > 40) return c.json(invalid, 400);
  const result = await c.env.DB.prepare(`DELETE FROM editor_drafts WHERE ${activeAutosave} AND user_id=? AND slot=? AND version=?`)
    .bind(c.get("user")!.id, slot, version).run();
  return result.meta.changes ? c.json({ success: true }) : c.json(conflict, 409);
});
