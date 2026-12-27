import { sql, type SQL } from "drizzle-orm";
import { storedTags } from "../../../shared/content-tags";
import type { PostDirectoryDto } from "../../../shared/dto";
import { cardIds, type CardRange } from "../../../shared/post-listing";
import { getDb, schema } from "../db";
import { contentOffset, contentRowSize, responseTarget } from "./content-window";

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
async function directoryWindow(db: Database, orderBy: SQL[], cursor: string | undefined,
  includeWords: boolean, cards: boolean) {
  const offset = contentOffset(cursor);
  const maximum = 500;
  const candidates = db.select({
    id: posts.id, pinned: posts.pinned, createdAt: posts.createdAt,
    size: contentRowSize(posts, cards ? "metadata" : Object.keys(columns)),
  }).from(posts).where(sql`${posts.draft} = 0`).orderBy(...orderBy).limit(maximum + 1).offset(offset).as("candidates");
  const ordering = sql`ORDER BY ${candidates.pinned} DESC, ${candidates.createdAt} DESC, ${candidates.id} DESC`;
  const ranked = db.select({
    id: candidates.id,
    position: sql<number>`row_number() OVER (${ordering})`.as("position"),
    bytes: sql<number>`sum(${candidates.size}) OVER (${ordering} ROWS UNBOUNDED PRECEDING)`.as("running_bytes"),
    available: sql<number>`count(*) OVER ()`.as("available"),
  }).from(candidates).as("ranked");
  const fields = includeWords ? { ...columns, words: postWordCount } : columns;
  const rows = await db.select({ ...fields, available: ranked.available }).from(ranked)
    .innerJoin(posts, sql`${posts.id} = ${ranked.id}`)
    .where(sql`${ranked.position} <= ${maximum} AND (${ranked.position} = 1 OR ${ranked.bytes} <= ${responseTarget})`)
    .orderBy(sql`${ranked.position}`);
  const data: PostDirectoryDto[] = rows.map(({ available: _available, ...row }) => ({
    ...row, tags: storedTags(row.tags), pinned: row.pinned === 1,
  }));
  const nextOffset = (rows[0]?.available ?? 0) > data.length ? offset + data.length : null;
  return { data, offset, nextOffset };
}

export async function publicPostDirectory(db: Database, orderBy: SQL[], cursor?: string, includeWords = true) {
  const { data, nextOffset } = await directoryWindow(db, orderBy, cursor, includeWords, false);
  return { success: true, data, nextOffset };
}

export async function planPostCards(db: Database, orderBy: SQL[], cursor: string | undefined,
  range: CardRange, includeWords: boolean) {
  const { data, offset, nextOffset } = await directoryWindow(db, orderBy, cursor, includeWords, true);
  const ids = cardIds(data, offset, range);
  const where = sql`${posts.draft} = 0 AND ${posts.id} IN (SELECT value FROM json_each(${JSON.stringify(ids)}))`;
  return { data, ids, where, nextOffset };
}
