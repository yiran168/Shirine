import type { PostDirectoryDto } from "./dto";

// The database uses the numeric ID to keep cursors stable. The published
// blog uses the slug for entries sharing both the pin state and timestamp.
export function comparePostSlugs(a: string, b: string) {
  return a.localeCompare(b);
}

export type CardRange = { start: number; size: number };
export const maxCardRange = 50;

export function readCardRange(start?: string, size?: string): CardRange | null {
  if (!start || !size || !/^\d{1,9}$/.test(start) || !/^\d{1,2}$/.test(size)) return null;
  if (Number(size) < 1 || Number(size) > maxCardRange) return null;
  return { start: Number(start), size: Number(size) };
}

/** Select by ID after applying the same tie-break as the reader. A tie
 * spanning two database windows is rechecked against the final page by SSR. */
export function cardIds(rows: readonly PostDirectoryDto[], offset: number, range: CardRange) {
  const start = Math.max(0, range.start - offset);
  const end = Math.min(rows.length, range.start + range.size - offset);
  if (end <= start) return [];
  const sorted = [...rows].sort((a, b) =>
    Number(b.pinned) - Number(a.pinned)
    || new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    || comparePostSlugs(a.slug, b.slug));
  return sorted.slice(start, end).map(row => row.id);
}
