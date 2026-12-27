import type { ReaderSnapshot } from "../../../../shared/reader";
import type { PageSection } from "../../../../shared/site-sections";
import type { Env } from "../../types";
import { legalKey, resolveLegalLinks, storedLegal } from "../legal-pages";
import { snapshotOrigins } from "../r2-config";
import { publicNavigation, publishedMoments, publishedPages, type PublishedPage } from "../reader-index";
import { systemForReader, systemStatement } from "./public-system";
import { readerLayout, readerLayoutKeys } from "./read-site";
import type { ConfigRow } from "./store";

/** One D1 round trip for a full reader document. Each statement returns a
 * projection, never a full page, post, user or administrative config. */
export async function readReaderSnapshot(env: Env, url: string, section: PageSection | undefined, stats: boolean) {
  const db = env.DB;
  const keys = [...readerLayoutKeys(section), "publicR2Url"];
  const statements = [
    db.prepare("SELECT key,value FROM site_configs WHERE key IN (" +
      keys.map(() => "?").join(",") + ")").bind(...keys),
    systemStatement(db, "reader"),
    publishedPages(db, true),
  ];
  if (stats) statements.push(publishedMoments(db));
  const result = await db.batch(statements);
  if (result.length !== statements.length || result.some(row => !row.success || !Array.isArray(row.results))) {
    throw new Error("Incomplete reader configuration");
  }
  const site = result[0].results as ConfigRow[];
  const system = result[1].results as ConfigRow[];
  const pages = result[2].results as PublishedPage[];
  const policies = storedLegal(system.find(row => row.key === legalKey)?.value);
  const { links } = resolveLegalLinks(policies, pages.filter(page => page.hasBody === 1));
  const layout = readerLayout(site, section, url, env);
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
  // Kept outside the wire contract and only used by response middleware.
  const origins = snapshotOrigins(env, {
    override_url: site.find(row => row.key === "publicR2Url")?.value,
    site: site.find(row => row.key === "site")?.value,
    system_url: system.find(row => row.key === "publicR2Url")?.value,
  });
  return { data, origins };
}
