import type { Env } from "../types";
import { sanitizeR2Url } from "../utils/url";

/** Only recognize origins for this deployment. Never hard-code another site's bucket. */
export function defaultR2Origin(env: Env): string {
  return sanitizeR2Url(env.PUBLIC_R2_URL) || sanitizeR2Url(env.MANAGED_R2_ORIGIN);
}

export async function mediaOrigins(env: Env, includeCustom = true): Promise<string[]> {
  return configuredOrigins(env, includeCustom ? await getPublicR2Url(env) : "");
}

function configuredOrigins(env: Env, custom: string) {
  const origins = [
    custom,
    sanitizeR2Url(env.PUBLIC_R2_URL),
    sanitizeR2Url(env.MANAGED_R2_ORIGIN),
  ];
  return [...new Set(origins.filter(Boolean))].sort((a, b) => b.length - a.length);
}

type OriginRows = { override_url?: string | null; site?: string | null; system_url?: string | null };

function activeOrigin(env: Env, row: OriginRows | null) {
  const fallback = defaultR2Origin(env);
  // Clearing the standalone override explicitly disables the older settings.
  if (row?.override_url != null) return storedUrl(row.override_url) || fallback;
  if (row?.site) {
    try {
      const siteUrl = sanitizeR2Url(JSON.parse(row.site)?.publicR2Url);
      if (siteUrl) return siteUrl;
    } catch { /* malformed legacy site configuration */ }
  }
  return row?.system_url ? storedUrl(row.system_url) || fallback : fallback;
}

// A reader render already has these rows. Reuse the very same snapshot for
// rewriting media rather than looking up origins again after a settings edit.
export function snapshotOrigins(env: Env, row: OriginRows) {
  return configuredOrigins(env, activeOrigin(env, row));
}

function storedUrl(raw: string): string {
  let value: unknown = raw;
  try {
    const parsed = JSON.parse(raw);
    value = typeof parsed === "string" ? parsed : parsed?.url || parsed?.publicR2Url;
  } catch { /* old records can be plain URLs */ }
  return sanitizeR2Url(value);
}

/** Resolve legacy R2 origins with a single round trip on every media request. */
export async function getPublicR2Url(env: Env): Promise<string> {
  const fallback = defaultR2Origin(env);
  if (!env.DB) return fallback;
  try {
    const row = await env.DB.prepare(`SELECT
      (SELECT value FROM site_configs WHERE key='publicR2Url') AS override_url,
      (SELECT value FROM site_configs WHERE key='site') AS site,
      (SELECT value FROM system_configs WHERE key='publicR2Url') AS system_url`
    ).first<OriginRows>();
    return activeOrigin(env, row);
  } catch {
    console.error("Unable to resolve media origin from site configuration");
  }
  return fallback;
}
