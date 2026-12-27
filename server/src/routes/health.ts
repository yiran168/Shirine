import { Hono } from "hono";
import type { Env, Variables } from "../types";
import { requireEditor } from "../core/middleware";
import { positiveId } from "../core/positive-id";
import { authAttemptBudget } from "../core/auth-attempt-budget";
import {
  articleForMaintenance,
  maintenanceContext,
  maintenanceProposal,
  questionClause,
  saveSupplement,
  unrestricted,
} from "../core/content-health";
import { checkPublication } from "../core/publication-check";
import { externalWebAddress } from "../../../shared/external-web-address";
import { safeContext, publicReference } from "../../../shared/writing-sources";
import { embeddedImages } from "../../../shared/publication-check";
import { ageChoices, type HealthRow } from "../../../shared/content-health";
import { mediaKeyFromUrl, mediaProxyOrigins } from "../core/media-access";
import { mediaOrigins } from "../core/r2-config";

export const health = new Hono<{ Bindings: Env; Variables: Variables }>();
health.use("*", requireEditor);
const stale = { success: false, code: "CHANGED", error: "文章、读者提问或模型设置已变化，请重新检查" };
const invalid = { success: false, error: "请检查文章和补充内容" };
health.get("/", async c => {
  const before = positiveId(c.req.query("before")) ?? Number.MAX_SAFE_INTEGER;
  const days = Number(c.req.query("days") ?? 180),
    filter = c.req.query("filter") || "all";
  if (!ageChoices.some(v => v === days) || !["all", "old", "duplicate", "question"].includes(filter))
    return c.json(invalid, 400);
  const cond =
    filter === "duplicate"
      ? "duplicate IS NOT NULL"
      : filter === "question"
        ? "questions>0"
        : filter === "old"
          ? "updatedAt<=unixepoch()-" + days * 86400
          : "1";
  const { results } = await c.env.DB.prepare(
    `WITH rows AS (
    SELECT p.id,substr(p.title,1,180) title,p.updated_at updatedAt,(${unrestricted}) public,
      CASE WHEN ${unrestricted} THEN (SELECT count(*) FROM discussion_comments d WHERE ${questionClause}) ELSE 0 END questions,
      coalesce(
        (SELECT b.id FROM posts b WHERE b.draft=0 AND b.id!=p.id
          AND substr(lower(trim(b.title)),1,96)=substr(lower(trim(p.title)),1,96)
          AND lower(trim(b.title))=lower(trim(p.title)) ORDER BY b.id LIMIT 1),
        CASE WHEN length(substr(p.content,1,21))=21 THEN
          (SELECT b.id FROM posts b WHERE b.draft=0 AND b.id!=p.id
            AND length(CAST(b.content AS BLOB))=length(CAST(p.content AS BLOB))
            AND substr(b.content,1,96)=substr(p.content,1,96)
            AND b.content=p.content ORDER BY b.id LIMIT 1)
        END
      ) duplicate
    FROM posts p WHERE p.draft=0 AND p.id<?
    ) SELECT * FROM rows WHERE ${cond} ORDER BY id DESC LIMIT 31`,
  )
    .bind(before)
    .all<HealthRow>();
  return c.json({
    success: true,
    data: results.slice(0, 30).map(r => ({ ...r, public: !!r.public })),
    more: results.length > 30,
  });
});

health.get("/:id", async c => {
  const post = await articleForMaintenance(c.env, positiveId(c.req.param("id")) ?? 0, c.get("user")!.id);
  if (!post) return c.json(stale, 404);
  const doc = {
    kind: "post" as const,
    id: post.id,
    content: post.content,
    description: post.description,
    title: post.title,
    cover: post.image,
    restricted: !post.allowed,
  };
  const check = await checkPublication(c.env, c.req.url, doc);
  const { origin, model, excerpt, questions, consent } = await maintenanceContext(c.env, post);
  const remote = new Set<string>(),
    origins = mediaProxyOrigins(c.env, c.req.url),
    bases = await mediaOrigins(c.env);
  if (post.allowed) {
    const publicBody = safeContext(post.content).refs;
    for (const url of [...publicBody, ...embeddedImages({ ...doc, description: "", content: "" })]) {
      if (remote.size >= 25) break;
      // Only list public HTTPS links that carry no query, token or fragment.
      const publicUrl = externalWebAddress(url);
      if (
        publicUrl &&
        !publicUrl.search &&
        !publicUrl.hash &&
        !origins.includes(publicUrl.origin) &&
        publicReference(url) &&
        !mediaKeyFromUrl(url, bases, origins)
      )
        remote.add(url);
    }
  }
  return c.json({
    success: true,
    data: {
      id: post.id,
      revision: post.revision,
      check,
      draft: !!post.draft,
      remote: [...remote],
      origin,
      model,
      excerpt,
      questions,
      consent,
    },
  });
});

health.post("/:id/propose", authAttemptBudget(10, 60, "content-health"), async c => {
  const body = await c.req.json().catch(() => null);
  const post = await articleForMaintenance(c.env, positiveId(c.req.param("id")) ?? 0, c.get("user")!.id);
  if (!post?.allowed || !body?.consent || body.revision !== post.revision) return c.json(stale, 409);
  const context = await maintenanceContext(c.env, post);
  if (!context.origin || context.consent !== body.consent || !context.excerpt) return c.json(stale, 409);
  const lang = ["zh_CN", "zh_TW", "ja", "en"].includes(body.lang) ? body.lang : "zh_CN";
  try {
    const data = await maintenanceProposal(c.env, context, lang);
    const after = await articleForMaintenance(c.env, post.id, c.get("user")!.id);
    if (!after?.allowed || after.revision !== post.revision) return c.json(stale, 409);
    return c.json({ success: true, data });
  } catch {
    return c.json({ success: false, error: "未生成可用的修订建议，请检查模型设置后重试" }, 502);
  }
});
health.post("/:id/draft", authAttemptBudget(20, 60, "maintenance-draft"), async c => {
  const body = await c.req.json().catch(() => null);
  const actor = c.get("user")!.id,
    post = await articleForMaintenance(c.env, positiveId(c.req.param("id")) ?? 0, actor);
  if (!post?.allowed || body?.revision !== post.revision) return c.json(stale, 409);
  const status = await saveSupplement(c.env, post, actor, body.supplement);
  if (status === "invalid") return c.json(invalid, 400);
  if (status === "oversize") return c.json({ success: false, error: "已超过暂存稿容量，请缩短后重试" }, 413);
  if (status !== "ok")
    return c.json({ success: false, error: "已有个人暂存稿或原文已变更，请先打开编辑器核对" }, 409);
  return c.json({ success: true });
});
