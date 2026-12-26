import { releaseInfo, type Health, type SiteDeployment } from "../../../shared/deployment";
import type { Env } from "../types";
import { storageAdapter, storageConfig } from "./storage";

async function check(action: () => Promise<unknown>): Promise<Health> {
  try { await action(); return "ok"; }
  catch { return "failed"; }
}

export async function deploymentStatus(env: Env): Promise<SiteDeployment> {
  // Resolve both old and newly added columns without returning application rows.
  const database = check(() => env.DB.prepare(`SELECT u.workspace_access, p.post_id, p.reviewer_id, w.expires_at, j.prepared_at, j.effect,
    n.channel, r.day, s.post_id, m.category FROM users u, post_reviews p, workbench_undo w, workbench_jobs j,
    notification_deliveries n, content_reads r, post_public_text s, moments m LIMIT 0`).all());
  const r2 = env.STORAGE ? check(() => env.STORAGE!.list({limit:1, prefix:"_shirine_check/"})) : "missing";
  let enabled: number | null = null;
  let defaultProvider: SiteDeployment["defaultProvider"] = null;
  let s3: Health = "unchecked";
  try {
    const config = await storageConfig(env);
    const active = config.channels.filter(item => item.enabled);
    enabled = active.length;
    defaultProvider = config.defaultId === "r2" ? "r2" : "s3";
    if (defaultProvider === "s3") {
      if (!active.some(item => item.id === config.defaultId)) s3 = "missing";
      else s3 = await check(async () => {
        const { bucket } = await storageAdapter(env, config.defaultId, AbortSignal.timeout(6500));
        await bucket.list({ limit: 1 });
      });
    } else if (!enabled) s3 = "missing";
  } catch { s3 = "failed"; }
  return { database: await database, r2: await r2, s3, enabled, defaultProvider,
    server: releaseInfo(env.SHIRINE_RELEASE), checkedAt: Date.now() };
}
