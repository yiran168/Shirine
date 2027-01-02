import type { Context } from "hono";
import type { Env, Variables } from "../types";
import { and, eq } from "drizzle-orm";
import { getDb, schema } from "../db";
import { publishedPublicSql } from "./content-policy";
import { live } from "./content-lifecycle";
import { recordChange } from "./journal";
import { digest } from "./crypto";
import { updateWithRevision } from "./editor";
import { safeContext } from "../../../shared/writing-sources";
import { publicSelection, malformedLogin } from "../../../shared/member-content";
import { fitsContentRow } from "../../../shared/content-size";
type C = Context<{ Bindings: Env; Variables: Variables }>;

const visible =
  publishedPublicSql("p.") +
  " AND NOT EXISTS(SELECT 1 FROM content_trash WHERE kind='post' AND target_id=p.id)";
export async function compareArticle(c: C, id: number, action: string) {
  const u = c.get("user")!.id,
    db = c.env.DB;
  if (action === "forget") {
    await db.prepare("DELETE FROM reader_baselines WHERE user_id=? AND post_id=?").bind(u, id).run();
    return c.json({ success: true });
  }
  // Never use author-only editor revisions. The baseline must have been
  // readable and explicitly saved by this reader while the post was public.
  const row = await db
    .prepare(
      `SELECT p.content,b.body,b.saved FROM posts p LEFT JOIN reader_baselines b ON b.post_id=p.id AND b.user_id=?
      WHERE p.id=? AND ${visible} AND length(CAST(p.content AS BLOB))<=400000`,
    )
    .bind(u, id)
    .first<{ content: string; body: string | null; saved: number | null }>();
  if (
    !row ||
    row.content.includes(":::") ||
    row.content.includes("{{shirine:") ||
    malformedLogin(row.content) ||
    safeContext(row.content).hidden
  )
    return c.json({ success: false, error: "仅支持没有受限段落的公开文章" }, 403);
  const body = safeContext(row.content).clean.replace(/⟦URL\d+⟧/g, "[…]");
  if (action === "save") {
    const result = await db
      .prepare(
        `INSERT OR REPLACE INTO reader_baselines(user_id,post_id,body)
     SELECT ?,p.id,? FROM posts p WHERE p.id=? AND ${visible} AND p.content=?
     AND (EXISTS(SELECT 1 FROM reader_baselines WHERE user_id=? AND post_id=p.id) OR
     (SELECT count(*) FROM reader_baselines WHERE user_id=?)<100)`,
      )
      .bind(u, body, id, row.content, u, u)
      .run();
    if (!result.meta.changes) return c.json({ success: false, error: "版本已变化或已达到 100 篇上限" }, 409);
    return c.json({ success: true });
  }
  return c.json({
    success: true,
    data: { saved: row.saved, previous: row.body, current: row.body === null ? null : body },
  });
}

export async function applyReport(c: C, id: number, version: string) {
  const d1 = c.env.DB,
    db = getDb(d1);
  const r = await d1
    .prepare("SELECT post_id,excerpt,note FROM reader_marks WHERE id=? AND kind='report' AND status='open'")
    .bind(id)
    .first<{ post_id: number; excerpt: string; note: string }>();
  const post =
    r &&
    (await db.query.posts.findFirst({
      where: and(eq(schema.posts.id, r.post_id), live("post", schema.posts.id)),
    }));
  const conflict = { success: false, error: "原文已变化、已处理或无法唯一定位，请打开编辑器核对" };
  if (!r || !post || (await digest(post.content)) !== version) return c.json(conflict, 409);
  const start = post.content.indexOf(r.excerpt),
    end = start + r.excerpt.length;
  if (
    start < 0 ||
    start !== post.content.lastIndexOf(r.excerpt) ||
    !publicSelection(post.content, start, end) ||
    !r.note.trim() ||
    r.excerpt === r.note ||
    r.note.length > 400 ||
    !/^[\p{L}\p{M}\p{N} ，。？！、；「」『』“”‘’《》（）…—,.!?]+$/u.test(r.note) ||
    !/^[\p{L}\p{M}\p{N} ，。？！、；「」『』“”‘’《》（）…—,.!?]+$/u.test(r.excerpt) ||
    /[<>\[\]{}\x60\\/:=|]/.test(
      post.content.slice(
        post.content.lastIndexOf("\n", start) + 1,
        post.content.indexOf("\n", end) < 0 ? undefined : post.content.indexOf("\n", end),
      ),
    ) ||
    /^(?:\s{4}|\t)/.test(post.content.slice(post.content.lastIndexOf("\n", start) + 1, start)) ||
    (post.content.slice(0, start).match(/^\s*(?:\x60{3,}|~{3,})/gm)?.length || 0) % 2
  )
    return c.json(conflict, 409);
  const content = post.content.slice(0, start) + r.note + post.content.slice(end);
  if (!fitsContentRow({ ...post, content }) || malformedLogin(content)) return c.json(conflict, 409);
  const change = { content, updatedAt: new Date() };
  const result = await updateWithRevision(d1, db, post, change, undefined, c.get("user")!.id, id);
  if (!result) return c.json(conflict, 409);
  await recordChange(c, "post", post.id, "edit", post, change);
  return c.json({ success: true });
}
