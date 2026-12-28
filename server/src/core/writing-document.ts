import { and, eq } from "drizzle-orm";
import { storedTags } from "../../../shared/content-tags";
import type { DocumentKind, WritingDocument, WritingSuggestions } from "../../../shared/writing";
import { getDb, schema } from "../db";
import type { UserPayload } from "../types";
import { live, tables } from "./content-lifecycle";
import { requiresPassword } from "./content-policy";
import { editToken } from "./editor";
import { momentFieldsForWriting, momentToken } from "./moment-document";
import { reviewMarkers } from "./review-access";

// Read the canonical row by id. Reader URLs and their aliases are ambiguous
// for numeric names. Only this revision can be submitted for review or saved.
export async function writingDocument(d1: D1Database, user: UserPayload, kind: DocumentKind, id: number):
    Promise<WritingDocument | null | undefined> {
  const db = getDb(d1);
  if (kind === "moment") {
    const row = await db.query.moments.findFirst({
      where: and(eq(schema.moments.id, id), live(kind, schema.moments.id)),
    });
    if (!row) return;
    const document = momentFieldsForWriting(row);
    return document ? { kind, ...document, editToken: await momentToken(row) } : null;
  }
  const post = await db.query.posts.findFirst({
    where: and(eq(schema.posts.id, id), live(kind, schema.posts.id)),
  });
  if (!post) return;
  const [version, markers] = await Promise.all([
    editToken(post), reviewMarkers(d1, user, JSON.stringify([id])),
  ]);
  return {
    kind, id, editToken: version, title: post.title, slug: post.slug,
    content: post.content, description: post.description, image: post.image,
    coverFocus: post.coverFocus, category: post.category, tags: storedTags(post.tags),
    pinned: post.pinned === 1, draft: post.draft === 1, permissionType: post.permissionType,
    requiredPoints: post.requiredPoints, requiresPassword: requiresPassword(post),
    passwordHint: post.passwordHint ?? "", hideHomeContent: post.hideHomeContent === 1,
    ...markers.get(id),
  };
}

// Local editor suggestions include drafts. They must never be used for the
// external AI prompt, which uses only public examples in workbench-labels.
export async function writingSuggestions(db: D1Database, kind: DocumentKind): Promise<WritingSuggestions> {
  const source = tables[kind];
  const visible = "NOT EXISTS (SELECT 1 FROM content_trash tr WHERE tr.kind=? AND tr.target_id=w.id)";
  const [categories, tags] = await db.batch<{ name: string }>([
    db.prepare(`SELECT trim(w.category) name FROM ${source} w
      WHERE ${visible} AND length(trim(w.category)) BETWEEN 1 AND 256
      GROUP BY name ORDER BY count(*) DESC, name LIMIT 500`).bind(kind),
    db.prepare(`SELECT trim(t.value) name FROM ${source} w,
      json_each(CASE WHEN json_valid(w.tags) THEN
        CASE WHEN json_type(w.tags)='array' THEN w.tags ELSE '[]' END ELSE '[]' END) t
      WHERE ${visible} AND t.type='text' AND length(trim(t.value)) BETWEEN 1 AND 256
      GROUP BY name ORDER BY count(DISTINCT w.id) DESC, name LIMIT 12`).bind(kind),
  ]);
  return { categories: categories.results.map(row => row.name), tags: tags.results.map(row => row.name) };
}
