import { Hono } from "hono";
import type { Env, Variables } from "../types";
import { articles } from "../core/studio";
import { target } from "../core/reader-target";
import { actor } from "../core/interaction";
import { compareArticle,applyReport } from "../core/reader-revisions";
import {digest} from "../core/crypto";
import { requireAdmin,matchReader, requireAuth, requireEditor } from "../core/middleware";
import { authAttemptBudget } from "../core/auth-attempt-budget";
import { positiveId } from "../core/positive-id";
import { publishedPublicSql } from "../core/content-policy";
import { canEdit } from "../../../shared/workspace-access";
export const readerTools = new Hono<{ Bindings: Env; Variables: Variables }>();
const invalid = { success: false, error: "内容不可用或请求已过期" };
const text = (v: unknown, max: number) => (typeof v === "string" && v.length <= max ? v.trim() : "");
readerTools.use("*", matchReader);
readerTools.use("*", async (c, next) =>
  c.req.method === "GET" ? next() : authAttemptBudget(60, 60, "reader-tools")(c, next),
);
readerTools.put("/trail", requireAuth, async (c) => {
  const { key, remove } = await c.req.json(),
    u = c.get("user")!.id,
    db = c.env.DB;
  if (remove === true) {
    if (key === "all") await db.prepare("DELETE FROM reader_trail WHERE user_id=?").bind(u).run();
    else await db.prepare("DELETE FROM reader_trail WHERE user_id=? AND target=?").bind(u, key).run();
  } else {
    if (typeof key !== "string" || !(await target(c, key))) return c.json(invalid, 404);
    await db.batch([
      db.prepare("INSERT OR REPLACE INTO reader_trail VALUES(?,?,unixepoch())").bind(u, key),
      db
        .prepare(
          "DELETE FROM reader_trail WHERE user_id=? AND target IN (SELECT target FROM reader_trail WHERE user_id=? ORDER BY visited DESC,rowid DESC LIMIT -1 OFFSET 100)",
        )
        .bind(u, u),
    ]);
  }
  return c.json({ success: true });
});
readerTools.get("/trail", requireAuth, async (c) => {
  const cursor = positiveId(c.req.query("offset")) || 0;
  const rows = await c.env.DB.prepare(
    "SELECT target,visited FROM reader_trail WHERE user_id=? ORDER BY visited DESC,rowid DESC LIMIT 9 OFFSET ?",
  )
    .bind(c.get("user")!.id, cursor)
    .all<{ target: string; visited: number }>();
  const links = await Promise.all(
    rows.results.slice(0, 8).map(async (r) => {
      const t = await target(c, r.target);
      return t ? { ...r, title: t.title, slug: t.slug, kind: t.kind, id: t.id } : r;
    }),
  );
  return c.json({ success: true, data: links, more: rows.results.length > 8 });
});
readerTools.get("/messages", requireAuth, async (c) => {
  const db = c.env.DB,
    u = c.get("user")!.id;
  const [likes, events, applications] = await db.batch<Record<string, unknown>>([
    db
      .prepare(
        `SELECT c.thread_key target,c.id,count(*) likes,substr(c.content,1,180) content,c.created_at created FROM discussion_likes l JOIN discussion_comments c ON l.comment_id=c.id
      WHERE c.user_id=? AND c.deleted=0 AND l.actor<>? GROUP BY c.id ORDER BY c.id DESC LIMIT 8`,
      )
      .bind(u, "user:" + u),
    db
      .prepare(
        "SELECT id,created,unfamiliar,label,NOT EXISTS(SELECT 1 FROM device_notice_reads n WHERE n.device_id=d.id) unread FROM login_devices d WHERE user_id=? AND unfamiliar>0 ORDER BY unread DESC,id DESC LIMIT 8",
      )
      .bind(u),
    db
      .prepare(
        "SELECT id,name,accepted,return_reason reason,updated_at created FROM friends WHERE applicant_id=? ORDER BY updated_at DESC LIMIT 8",
      )
      .bind(u),
  ]);
  const rows = await Promise.all(
    likes.results.map(async (r) => {
      const t = await target(c, String(r.target));
      return t && t.policy !== "off" ? { ...r, title: t.title, slug: t.slug } : null;
    }),
  );
  return c.json({
    success: true,
    data: { likes: rows.filter(Boolean), events: events.results, applications: applications.results },
  });
});
readerTools.get("/reports", requireEditor, async (c) => {
  const rows = await c.env.DB.prepare(
    `SELECT r.id,r.post_id post,r.excerpt,r.note,r.created,p.title FROM reader_marks r JOIN posts p ON p.id=r.post_id
    WHERE r.kind='report' AND r.status='open' AND NOT EXISTS(SELECT 1 FROM content_trash t WHERE t.kind='post' AND t.target_id=p.id)
    ORDER BY r.id LIMIT 40`,
  ).all();
  return c.json({ success: true, data: rows.results });
});
readerTools.get("/reports/:id/version", requireAdmin, async c=>{
  const id=positiveId(c.req.param("id"));
  const row=id&&await c.env.DB.prepare("SELECT p.content FROM reader_marks m JOIN posts p ON p.id=m.post_id WHERE m.id=? AND m.kind='report' AND m.status='open'").bind(id).first<{content:string}>();
  return row?c.json({success:true,data:await digest(row.content)}):c.json(invalid,409);
});
readerTools.put("/reports/:id/adopt",requireAdmin,async c=>{
  const id=positiveId(c.req.param("id"));
  const b=await c.req.json();
  return id&&typeof b?.version==="string"?applyReport(c,id,b.version):c.json(invalid,400);
});
readerTools.put("/compare/:id",requireAuth,async c=>{
  const id=positiveId(c.req.param("id")), b=await c.req.json();
  return id&&["compare","save","forget"].includes(b?.action)?compareArticle(c,id,b.action):c.json(invalid,400);
});
readerTools.put("/reports/:id", requireEditor, async (c) => {
  const id = positiveId(c.req.param("id"));
  if (!id) return c.json(invalid, 400);
  const result = await c.env.DB.prepare(
    "UPDATE reader_marks SET status='resolved' WHERE id=? AND kind='report' AND status='open' RETURNING id",
  )
    .bind(id)
    .first();
  return result ? c.json({ success: true }) : c.json(invalid, 409);
});
readerTools.get("/post/:id", async (c) => {
  const id = positiveId(c.req.param("id")),
    db = c.env.DB;
  const post = id && (await target(c, "post:" + id));
  if (!post) return c.json(invalid, 404);
  const u = c.get("user"),
    who = await actor(c);
  const [marks, notes, polls, links] = await db.batch<Record<string, unknown>>([
    db
      .prepare(
        "SELECT id,kind,note,excerpt,status,created FROM reader_marks WHERE user_id=? AND post_id=? ORDER BY id DESC LIMIT 80",
      )
      .bind(u?.id ?? -1, id),
    db
      .prepare(
        "SELECT id,version,summary,details,created FROM release_notes WHERE post_id=? ORDER BY id DESC LIMIT 15",
      )
      .bind(id),
    db
      .prepare(
        `SELECT b.*,(SELECT count(*) FROM ballot_votes WHERE ballot=b.id) voters,
      (SELECT choices FROM ballot_votes WHERE ballot=b.id AND voter=?) voted FROM post_ballots b WHERE post_id=?`,
      )
      .bind(who, id),
    db
      .prepare(
        `SELECT p.id,p.title,p.slug FROM posts p JOIN posts dest ON dest.id=? WHERE ${publishedPublicSql("p.")}
      AND p.id!=dest.id AND (instr(p.content,'/posts/'||dest.slug||'/')>0 OR instr(p.content,'/posts/'||?||'/')>0 OR EXISTS(SELECT 1 FROM post_redirects r WHERE r.post_id=dest.id AND instr(p.content,'/posts/'||r.path||'/')>0))
      AND instr(p.content,':::')=0 AND NOT EXISTS(SELECT 1 FROM content_trash tr WHERE tr.kind='post' AND tr.target_id=p.id)
      ORDER BY p.id DESC LIMIT 12`,
      )
      .bind(
        id,
        encodeURIComponent(post.slug || "")
          .replace(/\(/g, "%28")
          .replace(/\)/g, "%29"),
      ),
  ]);
  const poll = polls.results[0];
  if (poll) {
    const choices = JSON.parse(String(poll.choices));
    const tally = await db
      .prepare(
        "SELECT j.value item,count(*) votes FROM ballot_votes v,json_each(v.choices) j WHERE v.ballot=? GROUP BY j.value",
      )
      .bind(poll.id)
      .all<{ item: number; votes: number }>();
    poll.choices = choices;
    poll.totals = choices.map((_: string, i: number) => tally.results.find((t) => t.item === i)?.votes || 0);
    poll.voted = !!poll.voted;
  }
  const translations = await db
    .prepare(
      "SELECT sources,language,content FROM studio_results WHERE task='translate' AND post_id=? AND state='approved' ORDER BY id DESC LIMIT 16",
    )
    .bind(id)
    .all<{ sources: string; language: string; content: string }>();
  const available: Record<string, string> = {};
  if (translations.results.length) {
    const source = (await articles(db, "", [id]))[0];
    for (const r of translations.results)
      if (source && JSON.parse(r.sources)[0]?.stamp === source.stamp) available[r.language] ??= r.content;
  }
  return c.json({
    success: true,
    data: {
      translations: available,
      marks: marks.results,
      notes: notes.results,
      poll,
      links: links.results,
      editor: canEdit(u),
    },
  });
});
readerTools.put("/post/:id", async (c) => {
  const id = positiveId(c.req.param("id")),
    u = c.get("user"),
    db = c.env.DB,
    b = await c.req.json();
  if (!id || !(await target(c, "post:" + id))) return c.json(invalid, 404);
  if (b.action === "vote") {
    if (
      !Array.isArray(b.selected) ||
      !b.selected.length ||
      b.selected.length > 12 ||
      !b.selected.every((n: unknown) => Number.isInteger(n) && Number(n) >= 0) ||
      !Number.isSafeInteger(b.poll) ||
      new Set(b.selected).size !== b.selected.length
    )
      return c.json(invalid, 400);
    const row = await db
      .prepare(
        `INSERT OR IGNORE INTO ballot_votes(ballot,voter,choices) SELECT id,?,? FROM post_ballots
      WHERE id=? AND post_id=? AND deadline>unixepoch() AND (members=0 OR ?=1) AND (multiple=1 OR ?=1)
      AND json_array_length(choices)>? RETURNING ballot`,
      )
      .bind(
        await actor(c),
        JSON.stringify(b.selected),
        b.poll,
        id,
        +!!u,
        b.selected.length,
        Math.max(...b.selected),
      )
      .first();
    return row ? c.json({ success: true }) : c.json(invalid, 409);
  }
  if (!u) return c.json(invalid, 401);
  if (b.action === "remove" && Number.isSafeInteger(b.mark)) {
    await db
      .prepare("DELETE FROM reader_marks WHERE user_id=? AND post_id=? AND id=?")
      .bind(u.id, id, b.mark)
      .run();
    return c.json({ success: true });
  }
  if (b.action === "note" || b.action === "report") {
    const excerpt = text(b.excerpt, 400),
      body = text(b.note, 1200);
    if (!excerpt || (!body && b.action === "report")) return c.json(invalid, 400);
    const added = await db
      .prepare(
        `INSERT INTO reader_marks(user_id,post_id,kind,excerpt,note)
      SELECT ?,?,?,?,? WHERE (SELECT count(*) FROM reader_marks WHERE user_id=? AND post_id=?)<80 RETURNING id`,
      )
      .bind(u.id, id, b.action, excerpt, body, u.id, id)
      .first();
    return added ? c.json({ success: true }) : c.json(invalid, 409);
  }
  if (!canEdit(u)) return c.json(invalid, 403);
  if (b.action === "poll") {
    const choices = Array.isArray(b.choices) ? b.choices.map((s: unknown) => text(s, 80)) : [];
    const q = text(b.question, 160);
    if (
      !q ||
      choices.length < 2 ||
      choices.length > 12 ||
      choices.includes("") ||
      new Set(choices).size !== choices.length ||
      !Number.isSafeInteger(b.deadline) ||
      b.deadline <= Date.now() / 1000
    )
      return c.json(invalid, 400);
    const row = await db
      .prepare(
        "INSERT OR IGNORE INTO post_ballots(post_id,question,choices,multiple,members,deadline) VALUES(?,?,?,?,?,?) RETURNING id",
      )
      .bind(id, q, JSON.stringify(choices), +(b.multiple === true), +(b.members !== false), b.deadline)
      .first();
    return row ? c.json({ success: true }) : c.json(invalid, 409);
  }
  if (b.action === "close" && Number.isSafeInteger(b.poll)) {
    await db
      .prepare(
        "UPDATE post_ballots SET deadline=unixepoch() WHERE post_id=? AND id=? AND deadline>unixepoch()",
      )
      .bind(id, b.poll)
      .run();
    return c.json({ success: true });
  }
  if (b.action === "release" && text(b.version, 40) && text(b.summary, 240) && text(b.details, 3000)) {
    await db
      .prepare("INSERT INTO release_notes(post_id,version,summary,details) VALUES(?,?,?,?)")
      .bind(id, b.version.trim(), b.summary.trim(), b.details.trim())
      .run();
    return c.json({ success: true });
  }
  if (b.action === "withdraw" && Number.isSafeInteger(b.noteId)) {
    await db.prepare("DELETE FROM release_notes WHERE post_id=? AND id=?").bind(id, b.noteId).run();
    return c.json({ success: true });
  }
  return c.json(invalid, 400);
});
