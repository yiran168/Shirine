import { sql } from "drizzle-orm";
import { storedTags } from "../../../shared/content-tags";
import type { PostDirectoryDto } from "../../../shared/dto";
import { cardIds, type CardRange } from "../../../shared/post-listing";
import { getDb, schema } from "../db";
import { contentOffset, rankedContentWindow } from "./content-window";

const posts = schema.posts;
export const postWordCount = sql<number>`length(replace(replace(replace(replace(${posts.content},
  ' ', ''), char(9), ''), char(10), ''), char(13), ''))`.as("word_count");

// Use one allowlist for the D1 byte budget and the rows themselves. Never
// select a cover, password, draft document, excerpt or purchase for this view.
const columns = {
  id: posts.id, slug: posts.slug, alias: posts.alias, permalink: posts.permalink,
  title: posts.title, category: posts.category, tags: posts.tags, pinned: posts.pinned,
  createdAt: posts.createdAt, updatedAt: posts.updatedAt,
};

type Database = ReturnType<typeof getDb>;

/** Bound the size scan to one window plus a lookahead. Only integer keys
 * and sizes enter SQLite's window functions. Project text and calculate
 * words after the byte limit, within the same D1 statement and snapshot. */
async function directoryWindow(db: Database, cursor: string | undefined,
  includeWords: boolean, cards: boolean) {
  const offset = contentOffset(cursor);
  const { ranked, available, matches } = rankedContentWindow(db, posts, {
    where: sql`${posts.draft} = 0`, order: "directory", offset, maximum: 500,
    projection: cards ? "metadata" : Object.keys(columns),
  });
  const fields = includeWords ? { ...columns, words: postWordCount } : columns;
  const rows = await db.select({ ...fields, available }).from(ranked).innerJoin(posts, matches)
    .orderBy(sql`${ranked.position}`);
  const data: PostDirectoryDto[] = rows.map(({ available: _available, ...row }) => ({
    ...row, tags: storedTags(row.tags), pinned: row.pinned === 1,
  }));
  const nextOffset = (rows[0]?.available ?? 0) > data.length ? offset + data.length : null;
  return { data, offset, nextOffset };
}

export async function publicPostDirectory(db: Database, cursor?: string, includeWords = true) {
  const { data, nextOffset } = await directoryWindow(db, cursor, includeWords, false);
  return { success: true, data, nextOffset };
}

export async function planPostCards(db: Database, cursor: string | undefined,
  range: CardRange, includeWords: boolean) {
  const { data, offset, nextOffset } = await directoryWindow(db, cursor, includeWords, true);
  const ids = cardIds(data, offset, range);
  const where = sql`${posts.draft} = 0 AND ${posts.id} IN (SELECT value FROM json_each(${JSON.stringify(ids)}))`;
  return { data, ids, where, nextOffset };
}
