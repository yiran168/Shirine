import { contentTags, inputTags } from "../../../shared/content-tags";
import { momentImages } from "../../../shared/moment-images";
import { isAccessMode } from "../../../shared/content-access";
import { publicExcerpt } from "../../../shared/content-excerpt";
import type { MomentEntry, PostEntry } from "../../../shared/writing";
import { orderWriting, writingDay, type WritingFilter } from "../../../shared/writing-calendar";

type WireDates = { createdAt: string; updatedAt: string; publishedAt?: string };
type Entry = { id: number; [key: string]: unknown };
type Dated<T> = Omit<T, keyof WireDates> & WireDates;
export type PostRow = Dated<PostEntry> & { kind: "post" };
export type MomentRow = Dated<MomentEntry> & { kind: "moment" };
export type WritingRow = PostRow | MomentRow;

export function postTags(value: unknown) {
  return typeof value === "string" ? inputTags(value) : contentTags(value);
}

function validBase(row: Entry) {
  return (typeof row.draft === "boolean" || row.draft === 1 || row.draft === 0)
    && (row.category == null || typeof row.category === "string")
    && (row.tags == null || typeof row.tags === "string" || Array.isArray(row.tags));
}

// Normalize the complete response once. Avoid parsing tags, mapping legacy
// photo fields and rebuilding search values on each keystroke or each cell.
export function postRows(items: Entry[]): PostRow[] | null {
  const rows: PostRow[] = [];
  for (const item of items) {
    if (!validBase(item) || typeof item.title !== "string" || typeof item.slug !== "string" ||
        !isAccessMode(item.permissionType)) return null;
    rows.push({ ...item, kind: "post", draft: Boolean(item.draft), category: item.category ?? "",
      tags: postTags(item.tags) } as PostRow);
  }
  return rows;
}

export function momentRows(items: Entry[]): MomentRow[] | null {
  const rows: MomentRow[] = [];
  for (const item of items) {
    if (!validBase(item) || typeof item.content !== "string") return null;
    const photos = item.images ?? item.photos ?? [];
    if (!Array.isArray(photos)) return null;
    const images = momentImages(photos, "edit");
    if (!images) return null;
    if (item.videos != null && !Array.isArray(item.videos)) return null;
    rows.push({ ...item, kind: "moment", images, videos: item.videos ?? (item.video ? [item.video] : []),
      draft: Boolean(item.draft), category: item.category ?? "",
      tags: postTags(item.tags) } as MomentRow);
  }
  return rows;
}

type Labeled = { category?: string; tags: string[] };
export type Labels = ReturnType<typeof writingLabels>;
export function writingLabels(rows: readonly Labeled[], custom?: string[]) {
  const tags = new Map<string, number>();
  const categories = new Map<string, number>();
  const missing = { category: 0, tag: 0 };
  for (const name of custom ?? []) tags.set(name, 0);
  for (const row of rows) {
    const category = row.category?.trim();
    if (category) categories.set(category, (categories.get(category) ?? 0) + 1);
    else missing.category++;
    if (!row.tags.length) missing.tag++;
    for (const tag of row.tags) tags.set(tag, (tags.get(tag) ?? 0) + 1);
  }
  const counts = (map: Map<string, number>, preserveOrder = false) => [...map]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || (preserveOrder ? 0 : a.name.localeCompare(b.name)));
  return { category: counts(categories), tag: counts(tags, !!custom), missing };
}

// Only the bulk preview needs a title for every moment. Listing, filtering
// and editing one item shouldn't parse the text of the entire timeline.
export function taxonomyItems(items: WritingRow[]) {
  return items.map(item => ({
    id: item.id, draft: item.draft, category: item.category, tags: item.tags,
    title: item.kind === "post" ? item.title : publicExcerpt(item.content).slice(0, 80) || "#" + item.id,
  }));
}

// A separate false value keeps real labels such as "all" or "未分类" selectable.
export interface WritingQuery {
  search: string; status: string; order: string; day: WritingFilter | null;
  category: string | false; tag: string | false;
}

export function initialWritingQuery(): WritingQuery {
  return { search: "", day: null, status: "all", order: "", category: "", tag: "" };
}

// Database windows use immutable ids, while the dashboard defaults to pins,
// then newest first. Restore that order only once after a complete read.
export function initialWritingOrder(a: WritingRow, b: WritingRow) {
  return Number(b.pinned) - Number(a.pinned) ||
    Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.id - a.id;
}

// Only an explicitly acknowledged, empty item response means "removed".
// No partial pages are ever applied to a complete management index.
export function updateWritingRows<T extends WritingRow>(previous: T[], rows: T[], item?: number): T[] {
  const next = item ? [...previous.filter(row => row.id !== item), ...rows] : rows;
  return next.sort(initialWritingOrder);
}

export function filterWriting<T extends WritingRow>(items: T[], query: WritingQuery): T[] {
  const term = query.search.trim().toLowerCase();
  const { day, order, status, category, tag } = query;
  return orderWriting(items.filter(item => {
    if (!writingDay(item, day)) return false;
    if (status === "review" && (item.kind !== "post" || !item.reviewState)) return false;
    if (status === "submitted" && (item.kind !== "post" || !item.reviewMine)) return false;
    if ((status === "assigned" || status === "returned") &&
        (item.kind !== "post" || item.reviewTask !== status)) return false;
    if (status === "changed" && (item.kind !== "post" || !item.unpublishedChanges)) return false;
    if (status === "pinned" && !item.pinned || status === "draft" && !item.draft ||
        status === "published" && item.draft) return false;
    if (status === "restricted" && (item.kind !== "post" ||
        (!item.requiresPassword && item.permissionType === "public"))) return false;
    const name = item.category.trim();
    if (category === false ? !!name : category && category !== name) return false;
    if (tag === false ? item.tags.length > 0 : tag && !item.tags.includes(tag)) return false;
    if (!term) return true;
    const fields = item.kind === "post" ? [item.title, item.slug] : [item.content, item.location, item.mood];
    return [name, ...fields, ...item.tags].some(field => typeof field === "string" && field.toLowerCase().includes(term));
  }), order);
}
