import type { getDb } from "../db";

// Only the first successful installation owns unassigned content.
// A later login must never restore deleted posts or reassign records.
export async function initializeAdminContent(db: ReturnType<typeof getDb>, d1: D1Database, uid: number) {
  try {
    const post = await db.query.posts.findFirst({ columns: { id: true } });
    if (!post) {
      const { seedPresetData } = await import("../db/seed");
      await seedPresetData(db, false, d1);
    }
  } catch {
    console.warn("[Setup] Could not add optional presets");
  }

  await d1.batch([
    d1.prepare("UPDATE posts SET uid=? WHERE uid IS NULL").bind(uid),
    d1.prepare("UPDATE albums SET uid=? WHERE uid IS NULL").bind(uid),
    d1.prepare("UPDATE moments SET uid=? WHERE uid IS NULL").bind(uid),
    d1.prepare("UPDATE friends SET uid=? WHERE uid IS NULL").bind(uid),
    d1.prepare("UPDATE pages SET uid=? WHERE uid IS NULL").bind(uid),
  ]);
}
