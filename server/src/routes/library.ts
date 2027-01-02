import { Hono } from "hono";
import type { Env, Variables } from "../types";
import { requireEditor, requireAdmin, matchReader } from "../core/middleware";
import { activeManager } from "../core/review-access";
import { authAttemptBudget } from "../core/auth-attempt-budget";
import { positiveId } from "../core/positive-id";
import { digest, randomValue } from "../core/crypto";
import { hashPassword, verifyPassword, generateSalt } from "../core/auth";
import { memberContent } from "../../../shared/member-content";
import { publishedPublicSql } from "../core/content-policy";
import { related } from "../core/related";
import { canManage } from "../../../shared/workspace-access";
type App = { Bindings: Env; Variables: Variables };
const bad = { success: false, error: "请核对内容，或刷新后重试" };
export const invites = new Hono<App>();
async function original(db: D1Database, id: number) {
  const row = await db
    .prepare(
      `SELECT title,content FROM posts WHERE draft=1 AND id=? AND NOT EXISTS
    (SELECT 1 FROM content_trash WHERE kind='post' AND target_id=posts.id)`,
    )
    .bind(id)
    .first<{ title: string; content: string }>();
  if (!row) return;
  const body = memberContent(row.content, false, false).replace(
    /(?:https?:\/\/|\/api\/(?:upload\/)?blob\/)[^\s)>"']+/gi,
    "[…]",
  );
  return { title: row.title, body, fingerprint: await digest(JSON.stringify(row)) };
}
invites.post("/", authAttemptBudget(12, 300), async (c) => {
  const { token, password } = await c.req.json(),
    db = c.env.DB;
  const denied = { success: false, error: "访问码无效、预览已过期或原稿已更改" };
  if (
    typeof token !== "string" ||
    token.length !== 43 ||
    typeof password !== "string" ||
    password.length > 128
  )
    return c.json(denied, 403);
  const valid = `token=? AND remaining>0 AND expires>unixepoch() AND EXISTS(SELECT 1 FROM users WHERE id=owner AND ${activeManager})`;
  const key = await digest(token);
  const row = await db
    .prepare("SELECT * FROM draft_invitations WHERE " + valid)
    .bind(key)
    .first<{ post_id: number; fingerprint: string; secret: string; salt: string }>();
  if (!row || (row.secret && !(await verifyPassword(password, row.salt, row.secret))))
    return c.json(denied, 403);
  const post = await original(db, row.post_id);
  if (
    !post ||
    post.fingerprint !== row.fingerprint ||
    !(await db
      .prepare("UPDATE draft_invitations SET remaining=remaining-1 WHERE " + valid + " RETURNING id")
      .bind(key)
      .first())
  )
    return c.json(denied, 403);
  return c.json({ success: true, data: { title: post.title, body: post.body } });
});
export const library = new Hono<App>();
library.use("*", requireEditor, matchReader);
library.post("/suggest",authAttemptBudget(45,60,"library-suggest"),async c=>{
  const b=await c.req.json();
  if(typeof b?.q!=="string"||b.q.length>600)return c.json(bad,400);
  const except=Number.isSafeInteger(b.exclude)?b.exclude:0;
  const data=b.mode==="title"?(await c.env.DB.prepare(`SELECT id,title,slug FROM posts WHERE ${publishedPublicSql()}
    AND instr(lower(title),lower(?))>0 AND id!=? AND NOT EXISTS(SELECT 1 FROM content_trash WHERE kind='post' AND target_id=posts.id)
    ORDER BY title=? DESC, updated_at DESC LIMIT 7`).bind(b.q,except,b.q).all()).results:await related(c.env.DB,b.q,except);
  return c.json({success:true,data});
});
library.get("/", async (c) => {
  const db = c.env.DB,
    u = c.get("user")!,
    q = c.req.query("q")?.slice(0, 90) || "";
  const [items, posts, shares] = await db.batch([
    db
      .prepare(
        "SELECT id,name,kind,value,updated FROM desk_library WHERE actor=? OR kind='block' ORDER BY updated DESC LIMIT 80",
      )
      .bind(u.id),
    db
      .prepare(
        `SELECT id,title,slug FROM posts WHERE ${publishedPublicSql()} AND instr(lower(title),lower(?))>0 ORDER BY id DESC LIMIT 40`,
      )
      .bind(q),
    db
      .prepare(
        "SELECT id,post_id post,remaining,expires FROM draft_invitations WHERE owner=? AND expires>unixepoch() ORDER BY id DESC LIMIT 30",
      )
      .bind(u.id),
  ]);
  return c.json({
    success: true,
    data: { items: items.results, posts: posts.results, shares: shares.results, canShare: canManage(u) },
  });
});
library.put("/", async (c) => {
  const u = c.get("user")!,
    db = c.env.DB,
    b = await c.req.json();
  if (b.kind === "block" && !canManage(u)) return c.json(bad, 403);
  if (
    !["block", "template", "snippet"].includes(b.kind) ||
    typeof b.name !== "string" ||
    !b.name.trim() ||
    b.name.length > 72 ||
    typeof b.value !== "string" ||
    !b.value.trim() ||
    b.value.length > 24000
  )
    return c.json(bad, 400);
  if (
    b.kind === "block" &&
    (/[\[\]<>#_*\x60{}\\]|:::|https?:|\/api\/|^\s*[-+!]/im.test(b.value) || b.value.length > 2000)
  )
    return c.json(
      { success: false, error: "公共内容块只允许 2000 字内的纯文字，不能包含链接或排版语法。" },
      400,
    );
  const row = await db
    .prepare(
      `INSERT INTO desk_library(actor,kind,name,value,updated) VALUES(?,?,?,?,unixepoch())
    ON CONFLICT(actor,kind,name) DO UPDATE SET value=excluded.value,updated=unixepoch() WHERE desk_library.updated=? RETURNING id`,
    )
    .bind(u.id, b.kind, b.name.trim(), b.value, b.updated || -1)
    .first();
  return row
    ? c.json({ success: true })
    : c.json({ success: false, error: "同名内容已存在，请刷新后选择编辑" }, 409);
});
library.delete("/:id", async (c) => {
  const id = positiveId(c.req.param("id"));
  if (!id) return c.json(bad, 400);
  const row = await c.env.DB.prepare(
    `DELETE FROM desk_library WHERE actor=? AND id=? AND (kind<>'block' OR
    (?=1 AND NOT EXISTS(SELECT 1 FROM posts WHERE instr(content,?)>0))) RETURNING id`,
  )
    .bind(c.get("user")!.id, id, +canManage(c.get("user")), "{{shirine:" + id + "}}")
    .first();
  return row ? c.json({ success: true }) : c.json({ success: false, error: "内容仍被引用或没有权限" }, 409);
});
library.post("/invite", requireAdmin, authAttemptBudget(12, 300), async (c) => {
  const b = await c.req.json(),
    u = c.get("user")!,
    db = c.env.DB;
  if (b.revoke && Number.isSafeInteger(b.revoke)) {
    await db.prepare("DELETE FROM draft_invitations WHERE owner=? AND id=?").bind(u.id, b.revoke).run();
    return c.json({ success: true });
  }
  if (
    !Number.isSafeInteger(b.id) ||
    !Number.isSafeInteger(b.hours) ||
    b.hours < 1 ||
    b.hours > 168 ||
    !Number.isSafeInteger(b.views) ||
    b.views < 1 ||
    b.views > 100 ||
    typeof b.password !== "string" ||
    b.password.length > 128 ||
    (b.password && b.password.length < 6)
  )
    return c.json(bad, 400);
  const row = await original(db, b.id);
  if (!row) return c.json({ success: false, error: "只能分享已保存的博文草稿" }, 400);
  const token = randomValue(),
    salt = generateSalt();
  await db
    .prepare(
      "INSERT INTO draft_invitations(owner,post_id,token,secret,salt,remaining,expires,fingerprint) VALUES(?,?,?,?,?,?,unixepoch()+?,?)",
    )
    .bind(
      u.id,
      b.id,
      await digest(token),
      b.password ? await hashPassword(b.password, salt) : "",
      salt,
      b.views,
      b.hours * 3600,
      row.fingerprint,
    )
    .run();
  return c.json({ success: true, token });
});
export async function expandBlocks(db: D1Database, source: string) {
  const pattern = /^\{\{shirine:([1-9]\d{0,9})\}\}$/gm;
  const ids = Array.from(new Set([...source.matchAll(pattern)].map((r) => Number(r[1])))).slice(0, 40);
  if (!ids.length) return source;
  const rows = await db
    .prepare(
      "SELECT id,value FROM desk_library WHERE kind='block' AND id IN (SELECT value FROM json_each(?))",
    )
    .bind(JSON.stringify(ids))
    .all<{ id: number; value: string }>();
  const blocks = new Map(rows.results.map((r) => [r.id, r.value]));
  let left = 80000;
  return source.replace(pattern, (_, id) => {
    const body = blocks.get(Number(id)) || "";
    left -= body.length;
    return left >= 0 ? body : "";
  });
}
