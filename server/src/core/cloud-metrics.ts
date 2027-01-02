import type { Env } from "../types";
import { readBoundedJson } from "./response-json";

export function cloudReady(env: Env) {
  return !!(
    env.ANALYTICS_TOKEN &&
    env.ANALYTICS_ACCOUNT &&
    (env.ANALYTICS_SCRIPT || env.ANALYTICS_DATABASE || env.ANALYTICS_BUCKET)
  );
}
export const metricKeys = [
  "requests",
  "errors",
  "rowsRead",
  "rowsWritten",
  "objectCount",
  "payloadSize",
] as const;
export type CloudUsage = Partial<Record<(typeof metricKeys)[number], number>>;
export async function cloudLimits(db: D1Database): Promise<CloudUsage> {
  const saved = await db
    .prepare("SELECT value FROM system_configs WHERE key='daily_alerts'")
    .first<string>("value");
  return saved ? JSON.parse(saved) : {};
}
export async function captureCloud(env: Env) {
  if (!cloudReady(env)) return;
  const day = new Date().toISOString().slice(0, 10),
    start = day + "T00:00:00Z",
    end = new Date().toISOString();
  const vars: Record<string, string> = { account: env.ANALYTICS_ACCOUNT! };
  const defs = ["$account:string!"],
    fields = [];
  if (env.ANALYTICS_SCRIPT || env.ANALYTICS_BUCKET) {
    defs.push("$start:Time!", "$end:Time!");
    Object.assign(vars, { start, end });
  }
  if (env.ANALYTICS_SCRIPT) {
    defs.push("$script:string!");
    vars.script = env.ANALYTICS_SCRIPT;
    fields.push(
      "worker:workersInvocationsAdaptive(limit:1,filter:{scriptName:$script,datetime_geq:$start,datetime_leq:$end}){sum{requests errors}}",
    );
  }
  if (env.ANALYTICS_DATABASE) {
    defs.push("$db:string!", "$date:Date!");
    vars.db = env.ANALYTICS_DATABASE;
    vars.date = day;
    fields.push(
      "database:d1AnalyticsAdaptiveGroups(limit:1,filter:{databaseId:$db,date_geq:$date,date_leq:$date}){sum{rowsRead rowsWritten}}",
    );
  }
  if (env.ANALYTICS_BUCKET) {
    defs.push("$bucket:string!");
    vars.bucket = env.ANALYTICS_BUCKET;
    fields.push(
      "bucket:r2StorageAdaptiveGroups(limit:1,filter:{bucketName:$bucket,datetime_geq:$start,datetime_leq:$end}){max{objectCount payloadSize}}",
    );
  }
  const response = await fetch("https://api.cloudflare.com/client/v4/graphql", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(8500),
    headers: { Authorization: "Bearer " + env.ANALYTICS_TOKEN, "Content-Type": "application/json" },
    body: JSON.stringify({
      query: `query Limits(${defs.join(",")}){viewer{accounts(filter:{accountTag:$account}){${fields.join(" ")}}}}`,
      variables: vars,
    }),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw Error("metrics");
  }
  const data = await readBoundedJson(response, 50000),
    account = data?.data?.viewer?.accounts?.[0];
  if (!account || data.errors?.length) throw Error("metrics");
  const usage: CloudUsage = {},
    limits = await cloudLimits(env.DB);
  const row = { ...account.worker?.[0]?.sum, ...account.database?.[0]?.sum, ...account.bucket?.[0]?.max };
  let warn = false;
  for (const k of metricKeys)
    if (Number.isFinite(row[k]) && row[k] >= 0) {
      usage[k] = row[k];
      if (limits[k] && row[k] >= limits[k]!) warn = true;
    }
  await env.DB.prepare("INSERT OR REPLACE INTO cloud_usage(day,payload) VALUES(?,?)")
    .bind(day, JSON.stringify(usage))
    .run();
  return warn;
}
