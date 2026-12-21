import { eq } from "drizzle-orm";
import { isCollectionList, type CollectionKey, type CollectionSnapshot } from "../../../../shared/site-sections";
import { schema } from "../../db";
import { digest } from "../crypto";
import { defaultSiteConfig } from "./defaults";
import { compareAndWrite, type ConfigDb } from "./store";

async function storedList(db: ConfigDb, key: CollectionKey) {
  const table = schema.siteConfigs;
  const [row] = await db.select({ value: table.value }).from(table).where(eq(table.key, key)).limit(1);
  return row?.value;
}

// Version the persisted content, before temporary media URLs are signed.
// Include defaults so a deployment that changes an unseeded list is detected too.
function versionOf(key: CollectionKey, raw: string | undefined) {
  return digest(key + "\n" + (raw ?? JSON.stringify(defaultSiteConfig[key])));
}

export async function readCollection(db: ConfigDb, key: CollectionKey): Promise<CollectionSnapshot> {
  const raw = await storedList(db, key);
  const items: unknown = raw === undefined ? defaultSiteConfig[key] : JSON.parse(raw);
  if (!isCollectionList(items, key)) throw new Error("Invalid stored list");
  return { items, version: await versionOf(key, raw) };
}

export async function saveCollection(db: ConfigDb, key: CollectionKey, next: CollectionSnapshot) {
  const raw = await storedList(db, key);
  const value = JSON.stringify(next.items);
  // An acknowledgement may be lost after the write. Replaying the same edit is safe.
  if (raw !== value) {
    if (await versionOf(key, raw) !== next.version) return null;
    if (!await compareAndWrite(db, schema.siteConfigs, key, raw, value)) {
      if (await storedList(db, key) !== value) return null;
    }
  }
  return { version: await versionOf(key, value) };
}
