import { Hono } from "hono";
import type { Env, Variables } from "../types";
import { matchReader, requireAdmin } from "../core/middleware";
import { positiveId } from "../core/positive-id";
import { AIInputError } from "../core/ai-config";
import { authAttemptBudget } from "../core/auth-attempt-budget";
import { articles, generate, validSources } from "../core/studio";
import { getPlan, modelPlan, monthKey, setPlan } from "../core/model-budget";

export const studio = new Hono<{ Bindings: Env; Variables: Variables }>();
const conflict = { success: false, error: "来源或设置已变更，请刷新重试" };
studio.use("*", requireAdmin, matchReader);
studio.get("/", async (c) => {
  const db = c.env.DB,
    plan = await getPlan(db),
    month = monthKey();
  const [usage, results, runs] = await db.batch<Record<string, unknown>>([
    db
      .prepare(
        `SELECT date(s.created,'unixepoch') day,task,model,count(*) calls,sum(units) units,sum(cost) cost,sum(status='failed') failed,
        sum(u.input_tokens) input,sum(u.output_tokens) output,sum(u.total_tokens) tokens,sum(u.usd_micros) billed,
        count(u.total_tokens) measured,count(u.usd_micros) priced
        FROM studio_spend s LEFT JOIN studio_usage u ON u.spend_id=s.id WHERE month=?
        GROUP BY day,task,model ORDER BY day DESC,cost DESC`,
      )
      .bind(month),
    db.prepare(
      "SELECT id,task,language,sources,content,state,created,revision FROM studio_results ORDER BY id DESC LIMIT 15",
    ),
    db.prepare("SELECT task,status,created FROM studio_runs ORDER BY created DESC LIMIT 6"),
  ]);
  const ids = [
    ...new Set<number>(
      results.results.flatMap((r) => JSON.parse(String(r.sources)).map((s: { id: number }) => s.id)),
    ),
  ];
  const current = new Map<number, string>();
  for (let i = 0; i < ids.length; i += 8)
    for (const r of await articles(db, "", ids.slice(i, i + 8))) current.set(r.id, r.stamp);
  const list = results.results.map((r) => {
    const refs = JSON.parse(String(r.sources));
    const stale = refs.some((a: { id: number; stamp: string }) => a.stamp !== current.get(a.id));
    return { ...r, sources: refs, stale };
  });
  return c.json({ success: true, data: { plan, usage: usage.results, list, month, runs: runs.results } });
});
studio.get("/sources", async (c) => {
  const rows = await articles(c.env.DB, c.req.query("q")?.trim().slice(0, 100) || "");
  return c.json({
    success: true,
    data: rows.map(({ id, title, content }) => ({ id, title, sample: content.slice(0, 100) })),
  });
});
studio.put("/plan", async (c) => {
  const b = await c.req.json(),
    plan = modelPlan(b.plan, c.get("user")!.id);
  if (!plan) return c.json({ success: false, error: "请检查模型名称、单价和预算" }, 400);
  return (await setPlan(c.env.DB, plan, b.previous)) ? c.json({ success: true }) : c.json(conflict, 409);
});
studio.put("/generate", authAttemptBudget(8, 60, "studio"), async (c) => {
  const b = await c.req.json();
  try {
    const id = await generate(c.env, c.get("user")!.id, b.task, b.language, b.sources, b.question, b.image);
    if(b.task==="links"&&id){
      const info=await c.env.DB.prepare("SELECT content,sources FROM studio_results WHERE id=? AND actor=?").bind(id,c.get("user")!.id).first<{content:string;sources:string}>();
      if(info&&await validSources(c.env.DB,info.sources))return c.json({success:true,id,data:{content:info.content,sources:JSON.parse(info.sources)}});
    }
    return c.json({ success: true, id });
  } catch (e) {
    return c.json(
      {
        success: false,
        error: e instanceof AIInputError ? e.message : "未取得有效结果，请检查模型配置和可用性",
      },
      422,
    );
  }
});
studio.put("/review/:id", async (c) => {
  const id = positiveId(c.req.param("id")),
    b = await c.req.json(),
    db = c.env.DB;
  const row =
    id &&
    (await db
      .prepare("SELECT task,sources FROM studio_results WHERE id=? AND revision=?")
      .bind(id, b.revision)
      .first<{ task: string; sources: string }>());
  if (
    !row ||
    !["approved", "draft", "hidden"].includes(b.state) ||
    typeof b.content !== "string" ||
    !b.content.trim() ||
    b.content.length > (row.task==="translate"?160000:24000) ||
    (b.state === "approved" && !(await validSources(db, row.sources)))
  )
    return c.json(conflict, 409);
  const done = await db
    .prepare(
      "UPDATE studio_results SET state=?,content=?,reviewed=?,revision=revision+1 WHERE id=? AND revision=? RETURNING id",
    )
    .bind(b.state, b.content.trim(), c.get("user")!.id, id, b.revision)
    .first();
  return done ? c.json({ success: true }) : c.json(conflict, 409);
});
