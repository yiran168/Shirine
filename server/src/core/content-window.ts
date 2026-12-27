import { getTableColumns, sql, type SQL } from "drizzle-orm";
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
