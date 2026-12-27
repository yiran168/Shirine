import { legalIds, type LegalSettings } from "../../../shared/legal-pages";
import type { NavigationPage } from "../../../shared/reader";
import { legalKey } from "./legal-pages";

export const managedPageSlugs = new Set(["skills", "projects", "devices"]);
export const reservedPageSlugs = new Set([
  "admin",
  "api",
  "posts",
  "albums",
  "moments",
  "friends",
  "tags",
  "categories",
  "archive",
  "rss",
  "atom",
  "pages",
  "page",
  "404",
  "timeline",
  "anime",
  "compass",
  ...managedPageSlugs,
]);

export type PublishedPage = NavigationPage & { id: number; hasBody?: number };

export function publishedMoments(db: D1Database) {
  return db.prepare("SELECT count(*) AS total FROM moments WHERE draft=0");
}

export function publishedPages(db: D1Database, includeLegal = false) {
  // Only inspect the bodies of linked policy pages. Do not transfer a page
  // body or read all long documents just to render the navigation.
  const legal = includeLegal ? `, CASE WHEN id IN (
    SELECT atom FROM json_tree((SELECT CASE WHEN json_valid(value) THEN value END
      FROM system_configs WHERE key=?), '$.pages') WHERE type IN ('integer', 'real')
    ) THEN length(trim(content))>0 ELSE 0 END AS hasBody` : "";
  const query = db.prepare(`SELECT id,slug,title,icon${legal}
    FROM pages WHERE draft=0 ORDER BY created_at DESC,id DESC`);
  return includeLegal ? query.bind(legalKey) : query;
}

export function publicNavigation(pages: PublishedPage[], policies: LegalSettings): NavigationPage[] {
  const hidden = new Set(policies.inMenu ? [] : legalIds(policies));
  return pages.filter(page => !managedPageSlugs.has(page.slug) && !hidden.has(page.id))
    .map(({ slug, title, icon }) => ({ slug, title, icon }));
}
