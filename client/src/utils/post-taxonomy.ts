import { contentTags, inputTags } from "../../../shared/content-tags";

export type Taxonomy = "tag" | "category";
export type TaxonomyStatus = "ready" | "saved" | "skipped" | "conflict" | "failed";
type Article = { id: number; title: string; tags: unknown; category?: string; draft: boolean };
export type TaxonomyRow = {
  id: number; title: string; status: TaxonomyStatus; draft: boolean;
  before: string[]; after: string[]; category: string;
};
export type TaxonomyPlan = { kind: Taxonomy; from: string; to: string; rows: TaxonomyRow[] };
const values = (post: Article, kind: Taxonomy) =>
  kind === "category" ? contentTags([post.category]) :
    typeof post.tags === "string" ? inputTags(post.tags) : contentTags(post.tags);

function snapshot(post: Article, kind: Taxonomy, from: string, to: string): TaxonomyRow {
  const before = values(post, kind);
  const fill = !from && !before.length && !!to;
  const after = fill ? [to] : contentTags(before.map(value => value === from ? to : value));
  const status = fill || (from !== to && before.includes(from)) ? "ready" : "skipped";
  return { id: post.id, title: post.title, draft: !!post.draft, category: post.category ?? "", before, after, status };
}

export function taxonomyPreview(posts: Article[], kind: Taxonomy, from: string, to: string): TaxonomyPlan {
  const rows = posts.map(post => snapshot(post, kind, from, to)).filter(row => row.status === "ready");
  return { kind, from, to, rows };
}

/** A retry re-displays the latest metadata for the original selection only.
 * Completed writes and newly created posts never enter the retry queue. */
export function retryTaxonomy(previous: TaxonomyPlan, posts: Article[]): TaxonomyPlan {
  const { kind, from, to } = previous;
  const byId = new Map(posts.map(post => [post.id,post]));
  const rows = previous.rows.map(row => {
    if (row.status === "saved" || row.status === "skipped") return row;
    const latest = byId.get(row.id);
    if (!latest) return { ...row, status: "skipped" as const };
    return snapshot(latest, kind, from, to);
  });
  return { kind, from, to, rows };
}

type Save = (id: number, data: object) => Promise<{ success: boolean; code?: string }>;
export async function runTaxonomy(plan: TaxonomyPlan, save: Save, cancelled: () => boolean) {
  for (const row of plan.rows) {
    if (cancelled()) break;
    if (row.status !== "ready") continue;
    const metadata = plan.kind === "tag"
      ? { previousTags: row.before, tags: row.after }
      : { previousCategory: row.category, category: plan.to };
    try {
      const saved = await save(row.id, { ...metadata, previousDraft: row.draft, taxonomyOnly: true });
      row.status = saved.success ? "saved" : (saved.code === "POST_CONFLICT" || saved.code === "MOMENT_CONFLICT") ? "conflict" : "failed";
    } catch {
      row.status = "failed";
      // Avoid issuing further writes when the outcome of this request is unknown.
      break;
    }
  }
}
