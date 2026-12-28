import { momentImages } from "../../../shared/moment-images";
import { momentVideo, momentVideos, readMomentVideos, storedMomentVideos } from "../../../shared/moment-video";
import { storedTags } from "../../../shared/content-tags";
import type { schema } from "../db";
import { digest } from "./crypto";

export const momentFields = ["content", "category", "mood", "location", "images", "video", "tags", "pinned", "draft"] as const;
export const momentToken = (moment: typeof schema.moments.$inferSelect) =>
  digest(JSON.stringify([moment.id, ...momentFields.map(key => moment[key])]));

export function normalizeMomentImages(raw: unknown) {
  return momentImages(raw, "preview") ?? [];
}

type Row = Pick<typeof schema.moments.$inferSelect, "id" | typeof momentFields[number]>;

function fields(row: Row) {
  return {
    id: row.id, content: row.content, location: row.location || "", mood: row.mood || "",
    category: row.category || "", tags: storedTags(row.tags), draft: row.draft === 1, pinned: row.pinned === 1,
  };
}

export function momentListFields(row: Row) {
  return { ...fields(row), images: normalizeMomentImages(row.images), videos: readMomentVideos(row.video) };
}

// Never open a partial media array for editing. A subsequent full save
// would otherwise erase the missing items or move a video past a photo.
export function momentAttachments(row: Pick<Row, "images" | "video">) {
  const images = momentImages(row.images || "[]", "edit");
  if (!images) return null;
  const videos = storedMomentVideos(row.video, images.length);
  return videos ? { images, videos } : null;
}

export function momentFieldsForWriting(row: Row) {
  const attachments = momentAttachments(row);
  return attachments ? { ...fields(row), ...attachments } : null;
}

type MediaColumns = Pick<Row, "images" | "video">;
type MediaInput = { images?: unknown; photos?: unknown; videos?: unknown; video?: unknown };
type MediaResult = { changes: Partial<MediaColumns> } | { issue: "invalid" | "conflict" | "unreadable" };

// Keep the exact stored representation on a no-op. Rewriting a legacy photo
// string or single video as an array would notify followers of a false edit.
export function prepareMomentMedia(
  input: MediaInput, previous?: MediaColumns, publishing = false,
): MediaResult {
  const hasImages = input.images !== undefined || input.photos !== undefined;
  const hasVideos = input.videos !== undefined || input.video !== undefined;
  if (previous && !hasImages && !hasVideos && !publishing) return { changes: {} };
  const changes: Partial<MediaColumns> = {};
  const original = momentImages(previous?.images || "[]", "edit");
  const images = hasImages ? momentImages(input.images !== undefined ? input.images : input.photos, "edit") : original;
  if (!images) return { issue: hasImages ? "invalid" : "unreadable" };
  if (input.images !== undefined && input.photos !== undefined && !momentImages(input.photos, "edit"))
    return { issue: "invalid" };
  if (hasImages) {
    const encoded = JSON.stringify(images);
    if (!previous || encoded !== JSON.stringify(original)) changes.images = encoded;
  }

  const before = storedMomentVideos(previous?.video ?? null, Number.MAX_SAFE_INTEGER);
  if (input.videos !== undefined) {
    if (input.video !== undefined) return { issue: "invalid" };
    const videos = momentVideos(input.videos, images.length);
    if (!videos) return { issue: "invalid" };
    const encoded = JSON.stringify(videos);
    if (!previous || encoded !== JSON.stringify(before)) changes.video = encoded;
  } else if (input.video !== undefined) {
    const video = momentVideo(input.video);
    if (!video && input.video !== null) return { issue: "invalid" };
    // A single-video client cannot express multiple or interleaved videos.
    if (before && (before.length > 1 || before[0]?.after > 0)) return { issue: "conflict" };
    const next = video ? [{ ...video, after: 0 }] : [];
    if (!previous || JSON.stringify(next) !== JSON.stringify(before))
      changes.video = video ? JSON.stringify(video) : "";
  } else {
    // Older clients may remove photos without sending unchanged videos.
    // Move only valid placements beyond the new end. Never silently repair
    // damaged originals when a partial update just sets draft to false.
    if (!before || before.some(v => v.after > (original ?? images).length)) return { issue: "unreadable" };
    if (before.some(v => v.after > images.length))
      changes.video = JSON.stringify(before.map(v => ({ ...v, after: Math.min(images.length, v.after) })));
  }
  return { changes };
}
