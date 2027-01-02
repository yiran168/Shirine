import { defaultMascotModel } from "../../../../shared/mascot-models";
import { readGlass } from "../../../../shared/appearance";
import type { LegalLinks } from "../../../../shared/legal-pages";
import type { PublicSystemConfig, ReaderPolicy } from "../../../../shared/reader";
import { isSettingsObject } from "../../../../shared/site-sections";
import type { Env } from "../../types";
import { legalKey, publicLegal, storedLegal } from "../legal-pages";
import { commentTurnstileEnabled, recoveryTurnstileEnabled } from "../turnstile";
import { defaultSystemConfig } from "./defaults";
import { readActiveMascot } from "./mascot";
import type { ConfigRow } from "./store";

// The standalone endpoint reads only the site's glass setting. A full
// document already has it, and takes the legacy storage override instead.
export function systemStatement(db: D1Database, mode: "system" | "reader") {
  const extra = mode === "reader"
    ? "SELECT key,value FROM system_configs WHERE key='publicR2Url'"
    : `SELECT 'glass', json_quote(CASE WHEN json_valid(value) THEN json_extract(value,'$.liquidGlassMode') END)
         FROM site_configs WHERE key='site'`;
  // Strip the verification secret and the inactive models before the D1
  // result leaves the database. The response below also allowlists fields.
  return db.prepare(`SELECT key, CASE
    WHEN key IN ('turnstile','live2d') AND NOT json_valid(value) THEN '{}'
    WHEN key='turnstile' THEN json_remove(value,'$.secretKey')
    WHEN key='live2d' THEN json_remove(value,'$.models')
    ELSE value END AS value FROM system_configs
    WHERE key IN ('registration','turnstile','i18n','live2d','reading_counts_v1','desk_preferences_v1',?)
    UNION ALL ${extra}`).bind(legalKey);
}

function setting(rows: ConfigRow[], key: string, fallback?: unknown) {
  const row = rows.find(r => r.key === key);
  if (!row) return fallback;
  try { return JSON.parse(row.value) as unknown; }
  catch { return key === "registration" ? { enabled: false } : fallback; }
}

export function readerPolicy(rows: ConfigRow[]): ReaderPolicy {
  const extras=setting(rows,"desk_preferences_v1");
  const opts=isSettingsObject(extras)?extras:{};
  const registration = setting(rows, "registration", defaultSystemConfig.registration);
  return {
    ...(opts.maintenance===true?{maintenance:true}:{}),
    ...(opts.performance===true?{performance:true}:{}),
    ...(opts.search===true?{searchAnalytics:true}:{}),
    ...(opts.model==="light"||opts.model==="auto"?{mascotQuality:opts.model as "light"|"auto"}:{}),
    readingCountsEnabled: rows.some(row => row.key === "reading_counts_v1" && row.value === "true"),
    registrationEnabled: isSettingsObject(registration) && registration.enabled === true,
  };
}

export function systemForReader(rows: ConfigRow[], glass: unknown, links: LegalLinks): PublicSystemConfig {
  const security = setting(rows, "turnstile");
  const turnstile = isSettingsObject(security) ? security : defaultSystemConfig.turnstile;
  const lang = setting(rows, "i18n");
  const mascot = readActiveMascot(setting(rows, "live2d"));
  // Never pass through the private keys, inactive model library or raw rows.
  return {
    liquidGlassMode: readGlass(glass),
    ...(Object.keys(links).length ? { legalLinks: links } : {}),
    ...readerPolicy(rows),
    turnstileEnabled: Boolean(turnstile.enabled),
    commentTurnstileEnabled: commentTurnstileEnabled(turnstile),
    recoveryTurnstileEnabled: recoveryTurnstileEnabled(turnstile),
    turnstileSiteKey: typeof turnstile.siteKey === "string" ? turnstile.siteKey : "",
    defaultLang: isSettingsObject(lang) && typeof lang.defaultLang === "string"
      ? lang.defaultLang : defaultSystemConfig.i18n.defaultLang,
    live2dGuestEnabled: mascot.guestEnabled,
    live2dAdminEnabled: mascot.adminEnabled,
    live2dModel: readerPolicy(rows).mascotQuality==="light"?defaultMascotModel:mascot.model,
    live2dLang: mascot.lang,
    live2dQuotes: mascot.quotes,
  };
}

export async function readPublicSystem(env: Env) {
  const { results } = await systemStatement(env.DB, "system").all<ConfigRow>();
  const policies = storedLegal(results.find(row => row.key === legalKey)?.value);
  const { links } = await publicLegal(env, policies);
  return systemForReader(results, setting(results, "glass"), links);
}
