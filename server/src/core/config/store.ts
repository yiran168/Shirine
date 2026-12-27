import { and, eq } from "drizzle-orm";
import { getDb, schema } from "../../db";

export type ConfigDb = ReturnType<typeof getDb>;
export type ConfigRow = { key: string; value: string };

// Older releases saved the announcement as a JSON string. Adapt it on read
// and only persist the object form when a user actually edits this setting.
export function siteValue(key: string, value: unknown) {
  return key === "announcement" && typeof value === "string" ? { content: value } : value;
}

// A domain is one JSON row. Compare the original bytes rather than the
// second-resolution timestamp. Retry against the latest row on a collision.
export async function updateConfigRow(
  db: ConfigDb,
  table: typeof schema.siteConfigs | typeof schema.systemConfigs,
  key: string,
  merge: (current: Record<string, unknown>) => object | Promise<object>,
  write?: (previous:string|undefined, value:string) => Promise<boolean>,
) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const [row] = await db.select({ value: table.value }).from(table).where(eq(table.key, key)).limit(1);
    const parsed = row ? JSON.parse(row.value) : {};
    const current = table === schema.siteConfigs ? siteValue(key, parsed) : parsed;
    if (!current || typeof current !== "object" || Array.isArray(current)) throw new Error("Invalid settings");
    const value = JSON.stringify(await merge(current));
    if (row?.value === value) return;
    const saved = write ? await write(row?.value,value) : await compareAndWrite(db, table, key, row?.value, value);
    if (saved) return;
  }
  throw new Error("Settings changed while saving");
}

/** Atomic for both an absent key and a row another editor has already changed. */
export async function compareAndWrite(
  db: ConfigDb,
  table: typeof schema.siteConfigs | typeof schema.systemConfigs,
  key: string,
  previous: string | undefined,
  value: string,
) {
  const updatedAt = new Date();
  const written = previous !== undefined
    ? await db.update(table).set({ value, updatedAt })
        .where(and(eq(table.key, key), eq(table.value, previous))).returning({ key: table.key })
    : await db.insert(table).values({ key, value, updatedAt })
        .onConflictDoNothing().returning({ key: table.key });
  return written.length > 0;
}
