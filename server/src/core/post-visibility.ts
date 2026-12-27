import { sql } from "drizzle-orm";
import { memberContent } from "../../../shared/member-content";
import { MEDIA_LINKS } from "../../../shared/media-references";
import { schema } from "../db";
import type { resolvePostAccess } from "./content-access";

type Article = typeof schema.posts.$inferSelect;
type Cover = Pick<Article, "image" | "coverFocus"> & { content?: string; coverSource?: string | null };
type Access = Awaited<ReturnType<typeof resolvePostAccess>>;

// Only ambiguous covers need a Markdown check when reading metadata. Limit
// the total working set, even on a 500-card index. Null means a potential
// member-only cover could not be verified and must stay hidden.
export function coverSource(limit: number) {
  const { content, image } = schema.posts;
  const budget = Math.floor(6_000_000 / Math.max(1, limit));
  const path = sql`replace(substr(${image},1,instr(${image} || '?','?')-1),'/api/upload/blob/','/api/blob/')`;
  return sql<string | null>`CASE
    WHEN coalesce(${image}, '') = '' OR instr(${content}, ':::') = 0 OR instr(lower(${content}), 'login') = 0 THEN ''
    WHEN length(cast(${content} AS blob)) <= ${budget} THEN ${content}
    WHEN instr(replace(${content},'/api/upload/blob/','/api/blob/'),
      CASE WHEN instr(${path},'/api/blob/') THEN substr(${path},instr(${path},'/api/blob/')) ELSE ${path} END) > 0
      OR instr(${content}, '%') OR instr(${path}, '%') THEN NULL
    ELSE '' END`.as("cover_source");
}

function mediaPath(source: string) {
  const path = source.split(/[?#]/, 1)[0].replace("/api/upload/blob/", "/api/blob/");
  const start = path.indexOf("/api/blob/");
  if (start < 0) return path;
  try { return decodeURIComponent(path.slice(start)); } catch { return path.slice(start); }
}

// If a body contains a protected section, omit duplicate references to
// its media in public galleries and video covers. Compute each set once.
export function hiddenMedia(text: string, visible: string) {
  const paths = new Set((text.match(MEDIA_LINKS) || []).map(mediaPath));
  for (const url of visible.match(MEDIA_LINKS) || []) paths.delete(mediaPath(url));
  return (source: string) => paths.has(mediaPath(source));
}

function onlyInMemberText(post: Cover) {
  if (post.coverSource === null) return true;
  const text = post.content ?? post.coverSource;
  if (!post.image || !text?.includes(":::")) return false;
  const visible = memberContent(text, false, false);
  if (visible === text) return false;
  if (post.image.includes("/api/blob/") || post.image.includes("/api/upload/blob/") || /^https?:\/\//i.test(post.image))
    return hiddenMedia(text,visible)(post.image);
  return text.includes(post.image) && !visible.includes(post.image);
}

export function postCover(post: Cover, unlocked: boolean, signedIn: boolean) {
  return unlocked && (signedIn || !onlyInMemberText(post))
    ? { image: post.image, coverFocus: post.coverFocus }
    : { image: "", coverFocus: "" };
}

// Every grant endpoint must withhold content AND the cover until the last gate.
export function postGrant(post: Article, access: Access, signedIn: boolean) {
  return {
    isUnlocked: access.allGatesSatisfied,
    isPurchased: access.isPurchased,
    lockReason: access.lockReason,
    content: access.allGatesSatisfied ? post.content : null,
    ...postCover(post, access.allGatesSatisfied, signedIn),
    title: post.title,
  };
}
