import type { MediaTarget, Replacement, ReplacementPage, ReplacementResult } from "../../../shared/media-references";

export type Selection = MediaTarget & Replacement;
export const targetId = ({kind,id}: Pick<MediaTarget,"kind"|"id">) => kind+":"+id;
export const editable = (row: MediaTarget): row is Selection => !!row.revision;

// Never silently adopt a fresh revision for an item the manager already saw.
export function addTargets(picked: Selection[], rows: MediaTarget[]) {
  const merged = new Map(picked.map(item => [targetId(item), item]));
  for (const row of rows) {
    const key = targetId(row);
    const previous = merged.get(key);
    if (previous && previous.revision !== row.revision) return null;
    if (editable(row)) merged.set(key, row);
  }
  return [...merged.values()];
}

export async function allTargets(
  initial: ReplacementPage,
  picked: Selection[],
  read: (page: number) => Promise<ReplacementPage | null>,
  progress: (checked: number) => void,
) {
  const seen = new Set<string>();
  let selected = picked;
  if (!initial.snapshot || initial.total > 800) return null;
  for (let page=1; page<=100; page++) {
    const response = await read(page);
    if (!response || response.snapshot !== initial.snapshot || response.total !== initial.total) return null;
    for (const target of response.targets) {
      const key = targetId(target);
      if (seen.has(key)) return null;
      seen.add(key);
    }
    const merged = addTargets(selected, response.targets);
    if (!merged) return null;
    selected = merged;
    progress(seen.size);
    if (!response.more) return seen.size === initial.total && selected.every(item => seen.has(targetId(item))) ? selected : null;
  }
  return null;
}

// A missing, malformed or ambiguous result is never a success. When the
// transport fails, keep the original revision so retry cannot overwrite an edit.
export function batchOutcome(rows: Selection[], results?: ReplacementResult[]) {
  const updated: Selection[] = [], changed: Selection[] = [], failed: Selection[] = [];
  for (const target of rows) {
    const matches = Array.isArray(results) ? results.filter(r => r && targetId(r) === targetId(target)) : [];
    const status = matches.length === 1 ? matches[0].status : "failed";
    (status === "updated" ? updated : status === "changed" ? changed : failed).push(target);
  }
  return {updated,changed,failed};
}
