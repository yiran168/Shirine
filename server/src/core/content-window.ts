import { desc, getTableColumns, sql, type SQL, type SQLWrapper } from "drizzle-orm";
import { getDb, schema } from "../db";

type Table = typeof schema.moments | typeof schema.pages | typeof schema.albums | typeof schema.posts;
type Db = ReturnType<typeof getDb>;

// Keep enough space for escaping JSON, generating signatures and the public
// response. SQLite measures the UTF-8 bytes without sending any bodies to JS.
// Fetching a bounded list of sizes works equally for legacy and new records.
export const responseTarget = 2_500_000;
export function contentOffset(cursor?: string) {
  return /^\d{1,9}$/.test(cursor ?? "") ? Number(cursor) : 0;
}

type Projection = "metadata" | readonly string[];
export function contentRowSize(table: Table, projection?: Projection) {
  const lengths = Object.entries(getTableColumns(table))
    .filter(([key,column]) => column.dataType === "string" &&
      (!projection || (projection === "metadata" ? key !== "content" : projection.includes(key))))
    .map(([,column]) => sql`coalesce(length(cast(${column} as blob)),0)`);
  return sql<number>`1024 + ${sql.join(lengths,sql` + `)}`.as("byte_count");
}

// Rank only keys and byte counts. The caller joins the chosen columns in
// this same statement, so concurrent writes cannot invalidate the size scan.
// The first row always fits by itself within the database row limit.
export function rankedContentWindow(db: Db, table: typeof schema.posts | typeof schema.moments,
  options: {
    where: SQL | undefined; maximum: number; projection?: Projection;
    order: "directory" | "id"; offset?: number;
  }) {
  const { maximum, projection, order, where, offset = 0 } = options;
  const directory = order === "directory";
  const keys = { id: table.id, pinned: table.pinned, createdAt: table.createdAt };
  const sort = (row: Record<keyof typeof keys, SQLWrapper>) => directory
    ? [desc(row.pinned), desc(row.createdAt), desc(row.id)] : [desc(row.id)];
  const candidates = db.select({ ...keys, size: contentRowSize(table, projection) })
    .from(table).where(where).orderBy(...sort(keys)).limit(maximum + 1).offset(offset).as("candidates");
  const ordering = sql`ORDER BY ${sql.join(sort(candidates), sql`, `)}`;
  const ranked = db.select({
    id: candidates.id,
    position: sql<number>`row_number() OVER (${ordering})`.as("position"),
    bytes: sql<number>`sum(${candidates.size}) OVER (${ordering} ROWS UNBOUNDED PRECEDING)`.as("running_bytes"),
    available: sql<number>`count(*) OVER ()`.as("available"),
  }).from(candidates).as("ranked");
  return {
    ranked, available: ranked.available,
    matches: sql`${table.id} = ${ranked.id} AND ${ranked.position} <= ${maximum}
      AND (${ranked.position} = 1 OR ${ranked.bytes} <= ${responseTarget})`,
  };
}

export async function contentWindow(db: Db, table: Table, where: SQL | undefined, orderBy: SQL[],
  cursor?: string, maximum=200, projection?: Projection) {
  const offset = contentOffset(cursor);
  const size = contentRowSize(table, projection);
  const rows = await db.select({ size }).from(table).where(where).orderBy(...orderBy)
    .limit(maximum+1).offset(offset);
  let total = 0, limit = 0;
  for (const row of rows) {
    if (limit >= maximum || (limit && total + row.size > responseTarget)) break;
    total += row.size;
    limit++;
  }
  return {
    offset, limit, nextOffset: rows.length > limit ? offset+limit : null,
  };
}
