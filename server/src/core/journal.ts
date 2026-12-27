import type { Context } from "hono";
import type { Env, Variables } from "../types";
import { digest } from "./crypto";

type Request = Context<{ Bindings: Env; Variables: Variables }>;
type RecordData = Record<string, unknown>;
type Value = string | number | null;
type Change = { key: string; before: Value; after: Value };

// Never store a copy of a private paragraph, media URL, credential, or contact.
// Same-length edits still have a short revision fingerprint for comparison.
const labels = [
  "title",
  "slug",
  "category",
  "tags",
  "draft",
  "hidden",
  "permissionType",
  "requiredPoints",
  "encrypted",
  "pinned",
  "commentEnabled",
  "status",
  "role",
  "workspaceAccess",
  "points",
  "dueAt",
  "position",
  "posts",
];
const opaque = ["content", "image", "cover", "images", "description", "video", "photos", "password", "summary"];

async function summary(key: string, value: unknown): Promise<Value> {
  if (value == null) return null;
  if (typeof value === "number") return value;
  const text = typeof value === "string" ? value : JSON.stringify(value);
  if (key === "posts") return text;
  if (!opaque.includes(key)) return text.slice(0, 160);
  if (key === "password") return text ? "••••" : "";
  if (!text) return "";
  return `${text.length} · ${(await digest(text)).slice(0, 7)}`;
}

export async function changesBetween(before: RecordData, after: RecordData) {
  const changes: Change[] = [];
  for (const key of [...labels, ...opaque]) {
    if (!(key in after) || before[key] === after[key]) continue;
    changes.push({ key, before: await summary(key, before[key]), after: await summary(key, after[key]) });
  }
  return changes;
}

export function journalStatement(
  db: D1Database,
  actor: number | null,
  kind: string,
  id: number,
  action: string,
  changes: Change[],
  guarded = false,
) {
  return db
    .prepare(
      `INSERT INTO change_journal(actor,kind,target_id,action,changes_json)
    SELECT ?,?,?,?,? ${guarded ? "WHERE changes()>0" : ""}`,
    )
    .bind(actor, kind, id, action, JSON.stringify(changes));
}

export async function recordChange(
  c: Request,
  kind: string,
  id: number,
  action: string,
  before: RecordData,
  after: RecordData,
) {
  // An already committed edit must not look like a failed save on log outage.
  try {
    const changes = await changesBetween(before, after);
    if (changes.length || action !== "edit")
      await journalStatement(c.env.DB, c.get("user")!.id, kind, id, action, changes).run();
  } catch {
    console.warn("[Shirine] Change history unavailable");
  }
}
