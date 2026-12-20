import { storedTags } from "../../../shared/content-tags";

/** Compare just the metadata shown in the management preview. The write
 * still checks the full revision, including unrelated concurrent changes. */
export function validateTaxonomy(body: Record<string, unknown>,
  current: {draft: number | null; category: string | null; tags: string | null}) {
  if (body.taxonomyOnly === true) {
    const category = body.previousCategory !== undefined;
    const keys = new Set(["taxonomyOnly","previousDraft",...(category ? ["previousCategory","category"] : ["previousTags","tags"])]);
    if (typeof body.previousDraft !== "boolean" || Object.keys(body).some(key => !keys.has(key)) ||
      (!category && (body.previousTags === undefined || !Array.isArray(body.tags) ||
        body.tags.some(tag => typeof tag !== "string")))) return "invalid";
    if (body.previousDraft !== !!current.draft) return "changed";
  }
  if (body.previousCategory !== undefined) {
    if (typeof body.previousCategory !== "string" || typeof body.category !== "string") return "invalid";
    if (body.previousCategory !== (current.category ?? "")) return "changed";
  }
  if (body.previousTags !== undefined) {
    const before = body.previousTags;
    if (!Array.isArray(body.tags) || !Array.isArray(before) || before.some(tag => typeof tag !== "string")) return "invalid";
    const tags = storedTags(current.tags);
    if (before.length !== tags.length || tags.some((tag,i) => before[i] !== tag)) return "changed";
  }
  return "ok";
}
