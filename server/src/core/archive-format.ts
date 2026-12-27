import { isAccessMode, validPointCost } from "../../../shared/content-access";
import { fitsContentRow } from "../../../shared/content-size";
import { validFocus } from "../../../shared/cover-focus";
import { isPageSlug } from "../../../shared/page-path";
import { momentVideo, momentVideos } from "../../../shared/moment-video";
import { validArchiveKind, type ArchiveRecord, type BackupRow } from "../../../shared/content-backup";
import { validPolicy } from "./initial-discussion";
import { reservedPageSlugs } from "./reader-index";

// Only these columns can cross the archive boundary in either direction.
// Passwords, user IDs, API tokens, balance and grant versions stay local.
const dates = ["created_at", "updated_at"];
const issued = [...dates, "published_at"];
const access = ["permission_type", "required_points", "encrypted", "cover_focus", "tags", "description"];
export const columns = {
  post: [
    "title",
    "slug",
    "alias",
    "permalink",
    "content",
    "image",
    "category",
    "lang",
    "pinned",
    "hide_home_content",
    ...access,
    ...issued,
  ],
  moment: ["content", "category", "video", "location", "mood", "images", "tags", "pinned", ...issued],
  page: ["title", "slug", "content", "icon", ...dates],
  album: ["title", "slug", "cover", "layout", "columns", "hidden", ...access, ...dates],
  series: ["title", "summary", "updated_at"],
};
export const photoColumns = ["url", "alt", "title", "description", "tags", "created_at"];
const flag = (n: unknown) => n === 0 || n === 1;
const identifier = (id: unknown) =>
  typeof id === "number" && Number.isSafeInteger(id) && id > 0 && id <= 2147483647;
const isObject = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);
const dateColumn = (key: string) => issued.includes(key);
const validDate = (key: string, value: unknown) =>
  (key === "published_at" && value === null) ||
  (typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= 253402300799);
const exact = (row: BackupRow, allowed: string[]) =>
  isObject(row) &&
  Object.keys(row).every(key => allowed.includes(key)) &&
  allowed.every(key =>
    dateColumn(key) ? !Object.hasOwn(row, key) || validDate(key, row[key]) : Object.hasOwn(row, key),
  ) &&
  Object.values(row).every(v => v === null || typeof v === "string" || Number.isSafeInteger(v)) &&
  fitsContentRow(row);
const text = (value: unknown): value is string => typeof value === "string" && !!value.trim();
function address(value: unknown) {
  if (
    !text(value) ||
    !/^(?:https:\/\/|\/(?!\/))/i.test(value) ||
    /[\\<>"\x00-\x1f\x7f]/.test(value) ||
    value.length > 4096
  )
    return false;
  try {
    const parsed = new URL(value, "https://shirine.invalid/");
    return !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}
function tags(value: unknown) {
  if (typeof value !== "string") return false;
  const data = JSON.parse(value);
  return Array.isArray(data) && data.every(item => typeof item === "string");
}
function route(value: unknown) {
  return (
    value === null ||
    (typeof value === "string" &&
      value.length <= 1024 &&
      !/^(?:[a-z]+:|\/\/)/i.test(value) &&
      !/[\x00-\x1f\x7f\\?#]/.test(value) &&
      !value.split("/").some(segment => segment === "." || segment === ".."))
  );
}
function photo(record: BackupRow) {
  return (
    exact(record, photoColumns) &&
    address(record.url) &&
    tags(record.tags) &&
    [record.alt, record.title, record.description].every(v => typeof v === "string")
  );
}

export function validateArchiveRecord(value: unknown): value is ArchiveRecord {
  if (!isObject(value) || !validArchiveKind(value.kind) || !identifier(value.id)) return false;
  const { kind, record: r, posts, photos, policy } = value as unknown as ArchiveRecord;
  const allowed = [
    "kind",
    "id",
    "record",
    ...(kind === "series"
      ? ["posts"]
      : kind === "page"
        ? []
        : kind === "album"
          ? ["photos", "policy"]
          : ["policy"]),
  ];
  if (Object.keys(value).some(k => !allowed.includes(k)) || !exact(r, columns[kind])) return false;
  try {
    if (kind !== "moment" && !text(r.title)) return false;
    if (kind === "series")
      return (
        String(r.title).length <= 80 &&
        typeof r.summary === "string" &&
        r.summary.length <= 320 &&
        Array.isArray(posts) &&
        posts.length <= 300 &&
        posts.every(p => isObject(p) && identifier(p.id) && text(p.slug) && p.slug.length <= 1024) &&
        new Set(posts.map(p => p.id)).size === posts.length
      );
    if (kind !== "album" && !text(r.content)) return false;
    if (kind === "page")
      return (
        typeof r.icon === "string" &&
        text(r.slug) &&
        isPageSlug(r.slug) &&
        !reservedPageSlugs.has(r.slug.toLowerCase())
      );
    if (!validPolicy(policy) || !tags(r.tags)) return false;
    if (kind !== "album" && (!flag(r.pinned) || typeof r.category !== "string")) return false;
    if (kind === "moment") {
      if (![r.location, r.mood, r.images, r.video].every(v => typeof v === "string")) return false;
      const images = JSON.parse(String(r.images));
      if (
        !Array.isArray(images) ||
        !images.every(item =>
          typeof item === "string"
            ? address(item)
            : isObject(item) &&
              address(item.src) &&
              (item.alt === undefined || typeof item.alt === "string") &&
              Object.keys(item).every(k => k === "src" || k === "alt"),
        )
      )
        return false;
      if (!r.video) return true;
      const videos = JSON.parse(String(r.video));
      return !!(Array.isArray(videos) ? momentVideos(videos, images.length) : momentVideo(videos));
    }
    if (
      !isAccessMode(r.permission_type) ||
      !flag(r.encrypted) ||
      !validPointCost(r.required_points) ||
      typeof r.required_points !== "number" ||
      !validFocus(r.cover_focus) ||
      typeof r.description !== "string" ||
      (r.permission_type === "password" && !r.encrypted)
    )
      return false;
    if (kind === "post")
      return (
        text(r.slug) &&
        route(r.slug) &&
        route(r.alias) &&
        route(r.permalink) &&
        typeof r.lang === "string" &&
        flag(r.hide_home_content) &&
        (r.image === "" || address(r.image))
      );
    return (
      flag(r.hidden) &&
      (r.slug === null || (text(r.slug) && route(r.slug))) &&
      (r.layout === "masonry" || r.layout === "grid") &&
      [2, 3, 4].includes(Number(r.columns)) &&
      typeof r.columns === "number" &&
      (r.cover === "" || address(r.cover)) &&
      Array.isArray(photos) &&
      photos.every(photo) &&
      new Set(photos.map(p => p.url)).size === photos.length
    );
  } catch {
    return false;
  }
}
export function needsNewPassword(item: ArchiveRecord) {
  return item.record.encrypted === 1 || item.record.permission_type === "password";
}
