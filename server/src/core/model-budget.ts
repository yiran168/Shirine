import {usageReporter,type UsageReporter} from "./token-usage";
import { AIInputError, type resolveAI } from "./ai-config";
import type { Env } from "../types";

export const tasks = [
  "writing",
  "moderation",
  "answers",
  "style",
  "links",
  "alt",
  "translate",
  "comments",
  "weekly",
  "review",
] as const;
export type StudioTask = (typeof tasks)[number];
export type ModelPlan = {
  models: Partial<Record<StudioTask, string>>;
  backup: string;
  budget: number;
  rate: number;
  weekly: string[];
  owner: number;
};
type Service = Awaited<ReturnType<typeof resolveAI>>;
export const initialPlan: ModelPlan = { models: {}, backup: "", budget: 0, rate: 0, weekly: [], owner: 0 };
const key = "studio_plan_v1";
const validName = (n: unknown) => typeof n === "string" && /^[\w:.+\/@-]{0,150}$/.test(n);
export function modelPlan(raw: any, owner: number): ModelPlan | null {
  if (
    !raw ||
    !validName(raw.backup) ||
    !raw.models ||
    typeof raw.models !== "object" ||
    !Array.isArray(raw.weekly) ||
    raw.weekly.some((s: unknown) => !["comments", "weekly", "review"].includes(String(s))) ||
    !Number.isFinite(raw.rate) ||
    raw.rate < 0 ||
    raw.rate > 10000 ||
    !Number.isFinite(raw.budget) ||
    raw.budget < 0 ||
    raw.budget > 100000 ||
    (raw.budget > 0 && raw.rate <= 0)
  )
    return null;
  const models: ModelPlan["models"] = {};
  for (const t of tasks)
    if (raw.models[t]) {
      if (!validName(raw.models[t])) return null;
      models[t] = raw.models[t];
    }
  return {
    models,
    backup: raw.backup,
    budget: raw.budget,
    rate: raw.rate,
    weekly: [...new Set<string>(raw.weekly)],
    owner,
  };
}
export async function getPlan(db: D1Database) {
  const value = await db
    .prepare("SELECT value FROM system_configs WHERE key=?")
    .bind(key)
    .first<string>("value");
  if (!value) return initialPlan;
  const obj = JSON.parse(value);
  const plan = modelPlan(obj, obj.owner);
  if (!plan) throw new AIInputError("请检查模型用量设置");
  return plan;
}
export async function setPlan(db: D1Database, plan: ModelPlan, previous: unknown) {
  const prior = JSON.stringify(previous);
  if (!prior) return false;
  const result = await db
    .prepare(
      `INSERT INTO system_configs(key,value)
    SELECT ?,? WHERE ?=? OR EXISTS(SELECT 1 FROM system_configs WHERE key=? AND value=?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value WHERE value=? RETURNING key`,
    )
    .bind(key, JSON.stringify(plan), prior, JSON.stringify(initialPlan), key, prior, prior)
    .first();
  return !!result;
}
export const monthKey = () => new Date().toISOString().slice(0, 7);

// Reserve before every attempt, including retries. Conservatively count UTF-8
// input bytes plus the requested output ceiling, never record prompts or keys.
export async function metered<T>(
  env: Env,
  task: StudioTask,
  service: Service,
  input: unknown,
  max: number,
  perform: (s: Service & {reportUsage:UsageReporter}) => Promise<T>,
  allowBackup = true,
  custom = false,
): Promise<T> {
  const db = env.DB,
    plan = await getPlan(db);
  const primary = (!custom && plan.models[task]) || service.model;
  const units = new TextEncoder().encode(JSON.stringify(input)).length + max + 128;
  const cost = Math.ceil(units * plan.rate),
    limit = Math.floor(plan.budget * 1e6);
  const models =
    allowBackup && !custom && plan.backup && plan.backup !== primary ? [primary, plan.backup] : [primary];
  for (const model of models) {
    const month = monthKey();
    const id = await db
      .prepare(
        `INSERT INTO studio_spend(month,task,model,units,cost,status)
        SELECT ?,?,?,?,?,'started' WHERE (?=0 OR
        coalesce((SELECT sum(cost) FROM studio_spend WHERE month=?),0)+?<=?)
        AND coalesce((SELECT value FROM system_configs WHERE key=?),?)=? RETURNING id`,
      )
      .bind(
        month,
        task,
        validName(model) ? model : "custom",
        units,
        cost,
        plan.budget,
        month,
        cost,
        limit,
        key,
        JSON.stringify(initialPlan),
        JSON.stringify(plan),
      )
      .first<number>("id");
    if (!id) throw new AIInputError("超出本月估算预算或配置已变化，请检查模型用量");
    let status = "failed";
    try {
      const value = await perform({ ...service, model,reportUsage:usageReporter(db,id) });
      status = value instanceof Response&&!value.ok?"failed":"sent";
      return value;
    } catch (error) {
      if (model === models.at(-1)) throw error;
    } finally {
      await db
        .prepare("UPDATE studio_spend SET status=? WHERE id=?")
        .bind(status, id)
        .run()
        .catch(() => {});
    }
  }
  throw new AIInputError("模型不可用");
}
