export type CommentPolicy = "public" | "login_required" | "off";

export function validPolicy(value: unknown): value is CommentPolicy {
  return value === "public" || value === "login_required" || value === "off";
}

// Called in the same atomic D1 batch as the parent INSERT. Each table uses
// an auto-incrementing id. The policy must exist before readers can see the item.
export function initialDiscussion(
  db: D1Database,
  kind: "post" | "moment" | "album",
  policy: CommentPolicy,
) {
  const table = { post: "posts", moment: "moments", album: "albums" }[kind];
  return db.prepare(
    `INSERT INTO discussion_threads (key, policy, ${kind}_id)
     SELECT ? || id, ?, id FROM ${table} ORDER BY id DESC LIMIT 1`,
  ).bind(`${kind}:`, policy);
}
