import { desc, eq, lt, sql, and } from "drizzle-orm";
import { storedTags } from "../../../shared/content-tags";
import type { MomentEntry, PostEntry } from "../../../shared/writing";
import type { WritingKind } from "../../../shared/writing-calendar";
import { getDb, schema } from "../db";
import type { UserPayload } from "../types";
import { live } from "./content-lifecycle";
import { rankedContentWindow } from "./content-window";
import { momentListFields } from "./moment-document";
import { writingMarkers } from "./review-access";

const { posts, moments } = schema;
const postFields = {
  id: posts.id, title: posts.title, slug: posts.slug, category: posts.category,
  tags: posts.tags, permissionType: posts.permissionType, requiredPoints: posts.requiredPoints,
  draft: posts.draft, pinned: posts.pinned, createdAt: posts.createdAt,
  updatedAt: posts.updatedAt, publishedAt: posts.publishedAt,
  hasCover: sql<number>`coalesce(${posts.image},'') != ''`,
  requiresPassword: sql<number>`(${posts.permissionType}='password' OR ${posts.encrypted}<>0
    OR coalesce(${posts.password},'')!='')`,
};

// Page on the immutable primary key. Editing a pin, saving, or removing a
// preceding row cannot shift another record past the cursor. The client
// sorts the completed index for display. Select sizes and data in one
// snapshot so a write can't grow the selected page past its D1 budget.
type Selection = { before?: number; item?: number };
function pageWindow(db: ReturnType<typeof getDb>, tab: WritingKind, { before, item }: Selection) {
  const table = schema[tab];
  const kind = tab === "posts" ? "post" : "moment";
  return {
    ...rankedContentWindow(db, table, {
      where: and(live(kind, table.id), before ? lt(table.id, before) : undefined,
        item ? eq(table.id, item) : undefined),
      maximum: tab === "posts" ? 500 : 100,
      projection: tab === "posts" ? Object.keys(postFields) : undefined,
      order: "id",
    }),
    comments: sql<number>`(SELECT count(*) FROM discussion_comments c
      WHERE c.thread_key=${kind + ":"} || ${table.id} AND c.deleted=0)`,
  };
}

function page<T extends { id: number }>(data: T[], available = 0) {
  return { success: true, data, before: available > data.length ? data.at(-1)!.id : null };
}

export async function writingList(d1: D1Database, user: UserPayload, tab: WritingKind, selection: Selection) {
  const db = getDb(d1);
  const { ranked, available, matches, comments } = pageWindow(db, tab, selection);
  if (tab === "moments") {
    const rows = await db.select({ row: moments, available, comments }).from(ranked)
      .innerJoin(moments, matches).orderBy(desc(moments.id));
    return page<MomentEntry>(rows.map(({ row, comments }) => ({
      ...momentListFields(row), commentCount: comments,
      createdAt: row.createdAt, updatedAt: row.updatedAt,
      ...(!row.draft ? { publishedAt: row.publishedAt ?? row.createdAt } : {}),
    })), rows[0]?.available);
  }
  const rows = await db.select({ ...postFields, available, comments }).from(ranked)
    .innerJoin(posts, matches).orderBy(desc(posts.id));
  const markers = await writingMarkers(d1, user, rows.map(row => row.id));
  return page<PostEntry>(rows.map(({ available: _, comments, publishedAt, ...row }) => ({
    ...row, ...markers.get(row.id), commentCount: comments,
    tags: storedTags(row.tags), draft: !!row.draft, pinned: !!row.pinned,
    requiresPassword: !!row.requiresPassword, hasCover: !!row.hasCover,
    ...(!row.draft ? { publishedAt: publishedAt ?? row.createdAt } : {}),
  })), rows[0]?.available);
}
