// Administrative activity, check-ins and the overview all use UTC+8.
// The integer is the number of days since the local 1970-01-01.
export const DAY_SECONDS = 86400;
export const SITE_OFFSET = 8 * 3600;
export const calendarSpan = 12 * 7;
export const siteDay = (ms: number = Date.now()) => Math.floor((ms / 1000 + SITE_OFFSET) / DAY_SECONDS);
export const dayStart = (day: number) => day * DAY_SECONDS - SITE_OFFSET;
export const dayDate = (day: number) => new Date(day * DAY_SECONDS * 1000);
export const weekStart = (day: number) => day - (day + 3) % 7;
export type WritingKind = "posts" | "moments";
export type WritingMeasure = "published" | "updated";
export type WritingFilter = { day: number; measure: WritingMeasure };
export type WritingCount = WritingFilter & { kind: WritingKind; total: number };

type Item = {
  id: number; draft?: boolean; createdAt?: string; publishedAt?: string;
  updatedAt?: string; commentCount?: number; interaction?: {comments?: number};
};
export function writingDay(item: Item, filter: WritingFilter | null) {
  if (!filter) return true;
  if (item.draft) return false;
  const first = siteDay(Date.parse(item.publishedAt || item.createdAt || ""));
  if (filter.measure === "published") return first === filter.day;
  return first < filter.day && filter.day === siteDay(Date.parse(item.updatedAt || ""));
}
export function commentTotal(item: Item) {
  return item.commentCount ?? item.interaction?.comments ?? 0;
}
export function orderWriting<T extends Item>(items: T[], order: string) {
  if (!order) return items;
  const value = (item: Item) => order === "comments" ? commentTotal(item)
    : Date.parse((order === "updatedAt" ? item.updatedAt : order === "publishedAt"
      ? item.publishedAt || item.createdAt : item.createdAt) || "") || 0;
  return items.sort((a,b) => (order === "publishedAt" ? Number(!!a.draft) - Number(!!b.draft) : 0)
    || value(b) - value(a) || b.id - a.id);
}
