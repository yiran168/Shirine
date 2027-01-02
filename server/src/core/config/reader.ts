import type { ReaderSnapshot } from "../../../../shared/reader";
import type { PageSection } from "../../../../shared/site-sections";
import type { Env } from "../../types";
import { legalKey, resolveLegalLinks, storedLegal } from "../legal-pages";
import { snapshotOrigins } from "../r2-config";
import { publicNavigation, publishedMoments, publishedPages, type PublishedPage } from "../reader-index";
import { readerPolicy, systemForReader, systemStatement } from "./public-system";
import { readerLayout, readerLayoutKeys } from "./read-site";
import type { ConfigRow } from "./store";

function layoutStatement(db: D1Database, section?: PageSection) {
  const keys = [...readerLayoutKeys(section), "publicR2Url"];
  return db.prepare("SELECT key,value FROM site_configs WHERE key IN (" +
    keys.map(() => "?").join(",") + ")").bind(...keys);
}

// Layout and media rewriting must see the same configuration. Never put
// an origin or an unfiltered settings row in either public response.
async function readLayout(env: Env, url: string, section: PageSection | undefined,
  systemQuery: D1PreparedStatement, extra: D1PreparedStatement[]) {
  const db = env.DB;
  const statements = [layoutStatement(db, section), systemQuery, ...extra];
  const result = await db.batch(statements);
  if (result.length !== statements.length || result.some(row => !row.success || !Array.isArray(row.results))) {
    throw new Error("Incomplete reader configuration");
  }
  const site = result[0].results as ConfigRow[];
  const system = result[1].results as ConfigRow[];
  const layout = readerLayout(site, section, url, env);
  const origins = snapshotOrigins(env, {
    override_url: site.find(row => row.key === "publicR2Url")?.value,
    site: site.find(row => row.key === "site")?.value,
    system_url: system.find(row => row.key === "publicR2Url")?.value,
  });
  return { layout, origins, system, result };
}

// Visits do not need to re-read navigation, legal pages, mascot or statistics.
export async function readVisitLayout(env: Env, url: string, section?: PageSection) {
  const switches = env.DB.prepare(
    "SELECT key,value FROM system_configs WHERE key IN ('registration','reading_counts_v1','publicR2Url','desk_preferences_v1')");
  const { layout, origins, system } = await readLayout(env, url, section, switches, []);
  return { layout, origins, policy: readerPolicy(system) };
}

/** One D1 round trip for a full reader document. Each statement returns a
 * projection, never a full page, post, user or administrative config. */
export async function readReaderSnapshot(env: Env, url: string, section: PageSection | undefined, stats: boolean) {
  const db = env.DB;
  const extra = [publishedPages(db, true)];
  if (stats) extra.push(publishedMoments(db));
  const { layout, origins, system, result } = await readLayout(env, url, section, systemStatement(db, "reader"), extra);
  const pages = result[2].results as PublishedPage[];
  const policies = storedLegal(system.find(row => row.key === legalKey)?.value);
  const { links } = resolveLegalLinks(policies, pages.filter(page => page.hasBody === 1));
  const data: ReaderSnapshot = {
    version: 1,
    layout,
    system: systemForReader(system, layout.site.liquidGlassMode, links),
    navigation: publicNavigation(pages, policies),
  };
  if (stats) {
    const total = (result[3].results[0] as { total?: number })?.total;
    if (typeof total !== "number" || !Number.isSafeInteger(total) || total < 0) throw new Error("Missing moment count");
    data.momentCount = total;
  }
  return { data, origins };
}
