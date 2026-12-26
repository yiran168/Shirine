import { dayStart, siteDay } from "../../../shared/writing-calendar";
import { initialPolicy, workModes, workLifetime, type WorkMode, type WorkKind, type WorkPolicy, type WorkStats } from "../../../shared/workbench";
import { aiDestination, resolveAI, savedAI } from "./ai-config";
import type { Env, UserPayload } from "../types";

export class WorkError extends Error {
  constructor(public code: string, public status: 400 | 403 | 404 | 409 | 429 | 503 = 400) { super(code); }
}
export function changed(): never { throw new WorkError("changed", 409); }

export const managerCheck = "(role='superadmin' OR (role='admin' AND workspace_access='manage')) AND status='active'";
export const ruleCheck = "EXISTS(SELECT 1 FROM users WHERE id=r.owner_id AND " + managerCheck + ")";
export type Actor = Pick<UserPayload,"id"|"sessionVersion">;
type RuleRow = {
  mode: WorkMode; version: number; enabled: number; comments: number; articles: number; members: number;
  threshold: number; daily_limit: number; model: string; endpoint: string; owner_id: number | null;
  active: number;
};
export function readRules(db: D1Database) {
  return db.prepare("SELECT r.*," + ruleCheck + " AS active FROM workbench_rules r WHERE id=1").first<RuleRow>();
}
function policy(row: RuleRow | null): WorkPolicy {
  if (!row) return { ...initialPolicy };
  return { mode: row.mode, version: row.version, enabled: !!row.enabled, comments: !!row.comments, articles: !!row.articles,
    members: !!row.members, threshold: row.threshold, dailyLimit: row.daily_limit };
}

export async function context(env: Env, rules?: RuleRow | null) {
  const [row, saved] = await Promise.all([rules === undefined ? readRules(env.DB) : rules, savedAI(env)]);
  const service = aiDestination(saved);
  // Legacy configurations can include /chat/completions, trailing slashes
  // or whitespace. Match the exact stored strings in the transaction guard
  // below. The actual request still uses the validated, canonical endpoint.
  const binding = { endpoint: saved.apiUrl || service.apiUrl, model: saved.model || service.model };
  const matched = !!row && !!row.active && row.endpoint === binding.endpoint && row.model === binding.model;
  return { policy: policy(row), matched, service, saved, binding, owner: row?.owner_id };
}
export type WorkContext = Awaited<ReturnType<typeof context>>;
export function ensureActive(info: WorkContext) {
  if (!info.policy.enabled || !info.matched || !info.service.configured) throw new WorkError("paused", 409);
}


// Recheck both the authorizing manager and the acting session in the same D1
// transaction as each write. A changed provider requires fresh consent.
export const actorCheck = "EXISTS (SELECT 1 FROM users WHERE id=? AND (? IS NULL OR session_version=?) AND " + managerCheck + ")";
export function actorArgs(actor: Actor) {
  return [actor.id, actor.sessionVersion ?? null, actor.sessionVersion ?? null];
}
const policyCheck = (version:"?"|"j.version") => `EXISTS (SELECT 1 FROM workbench_rules r
  WHERE r.id=1 AND r.version=${version} AND r.enabled=1 AND ${ruleCheck} AND EXISTS (
    SELECT 1 FROM system_configs WHERE key='ai_config' AND json_valid(value)
      AND COALESCE(json_extract(value,'$.enabled'),1)=1
      AND COALESCE(NULLIF(json_extract(value,'$.encryptedKey'),''),NULLIF(json_extract(value,'$.apiKey'),'')) IS NOT NULL
      AND COALESCE(NULLIF(json_extract(value,'$.apiUrl'),''),'https://api.openai.com/v1')=r.endpoint
      AND COALESCE(NULLIF(json_extract(value,'$.model'),''),'gpt-4o-mini')=r.model))`;

export const activeCheck = policyCheck("?");

export async function setRules(env: Env, actor: Actor, data: Record<string, unknown>) {
  const keys = ["enabled","articles","members","comments"];
  if (!workModes.some(mode=>mode===data.mode) || keys.some(k => typeof data[k] !== "boolean") ||
      (data.mode !== "full" && (data.members || data.articles)) ||
      (data.mode === "confirm" && data.comments) || (data.mode === "review" && !data.comments) ||
      typeof data.version !== "number" || !Number.isSafeInteger(data.version) || data.version < 0 ||
      typeof data.threshold !== "number" || !Number.isInteger(data.threshold) || data.threshold < 80 || data.threshold > 100 ||
      typeof data.dailyLimit !== "number" || !Number.isInteger(data.dailyLimit) || data.dailyLimit < 1 || data.dailyLimit > 500)
    throw new WorkError("invalid");
  const current = await context(env);
  if (current.policy.version !== data.version) changed();
  if (data.enabled) {
    if (!current.service.configured) throw new WorkError("configure", 409);
    if (data.model !== current.service.model || data.origin !== new URL(current.service.apiUrl).origin) changed();
    await resolveAI(env, {}, current.saved);
  }
  const flags = keys.map(k => data[k] ? 1 : 0);
  const result = await env.DB.prepare(`INSERT INTO workbench_rules
      (id,version,mode,enabled,articles,members,comments,threshold,daily_limit,owner_id,endpoint,model)
      SELECT 1,?,?,?,?,?,?,?,?,?,?,? WHERE ${actorCheck}
      ON CONFLICT(id) DO UPDATE SET version=excluded.version, mode=excluded.mode, enabled=excluded.enabled,
        comments=excluded.comments, articles=excluded.articles, members=excluded.members,
        threshold=excluded.threshold, daily_limit=excluded.daily_limit, owner_id=excluded.owner_id,
        endpoint=excluded.endpoint, model=excluded.model, updated_at=unixepoch()
      WHERE workbench_rules.version=?`).bind(data.version + 1, data.mode, ...flags, data.threshold, data.dailyLimit,
        actor.id, current.binding.endpoint, current.binding.model, ...actorArgs(actor), data.version).run();
  if (!result.meta.changes) changed();
}

export const stalledAfter = 180;
export async function expireJobs(db: D1Database) {
  await db.batch([
    db.prepare("DELETE FROM workbench_trash WHERE expires_at<=unixepoch()"),
    db.prepare("DELETE FROM workbench_undo WHERE expires_at<=unixepoch()"),
    db.prepare(`UPDATE workbench_jobs SET state='expired',reason='timeout',payload='',stamp=NULL,finished_at=unixepoch()
      WHERE state='running' AND created_at<=unixepoch()-${stalledAfter} OR state='ready' AND created_at<=unixepoch()-${workLifetime}`),
    db.prepare("DELETE FROM workbench_jobs WHERE id IN (SELECT id FROM workbench_jobs WHERE created_at<unixepoch()-7776000 LIMIT 200)"),
  ]);
}
// Expired or superseded previews remain in history. Count only jobs that
// still belong to the enabled policy, even before the cleanup pass runs.
export const currentPolicy = policyCheck("j.version");
export const awaitingConfirmation = `j.state='ready' AND j.created_at>unixepoch()-${workLifetime} AND ${currentPolicy}`;

export async function overview(env: Env): Promise<WorkStats> {
  const [cfg, counts] = await Promise.all([context(env), env.DB.prepare(`SELECT count(*) AS used,
      COALESCE(sum(state='done'),0) AS completed, COALESCE(sum(state='restored'),0) AS restored,
      COALESCE(sum(state='failed'),0) AS failed,
      (SELECT count(*) FROM workbench_jobs j WHERE ${awaitingConfirmation}) AS pending
    FROM workbench_jobs WHERE created_at>=?`).bind(dayStart(siteDay())).first<Pick<WorkStats,"used"|"completed"|"restored"|"failed"|"pending">>()]);
  return { policy: cfg.policy, model: cfg.service.model, origin: new URL(cfg.service.apiUrl).origin,
    configured: cfg.service.configured, matched: cfg.matched, ...counts! };
}

export async function reserve(env: Env, actor: Actor, cfg: WorkContext, key: string,
  kind: WorkKind, target: number | null, direct: boolean, stamp: string | null) {
  const result = await env.DB.prepare(`INSERT INTO workbench_jobs
    (request_key,author_id,version,kind,target_id,automatic,stamp)
    SELECT ?,?,?,?,?,?,? WHERE ${actorCheck} AND ${activeCheck}
      AND (SELECT count(*) FROM workbench_jobs WHERE created_at>=?) < ?
    ON CONFLICT(request_key) DO NOTHING`)
    .bind(key, actor.id, cfg.policy.version, kind, target, Number(direct), stamp, ...actorArgs(actor),
      cfg.policy.version, dayStart(siteDay()), cfg.policy.dailyLimit).run();
  if (result.meta.changes) return result.meta.last_row_id;
  const duplicate = await priorJob(env.DB, key);
  if (duplicate) return null;
  if ((await overview(env)).used >= cfg.policy.dailyLimit) throw new WorkError("quota", 429);
  return changed();
}
export async function priorJob(db: D1Database, key: string) {
  return (await db.prepare("SELECT id FROM workbench_jobs WHERE request_key=?").bind(key).first<{id:number}>())?.id;
}
