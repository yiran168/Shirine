import type { UserPayload } from "../types";
import { canEdit, canManage } from "../../../shared/workspace-access";
import type { PostReview, ReviewTask } from "../../../shared/post-review";

export const activeManager = "status='active' AND (role='superadmin' OR (role='admin' AND workspace_access='manage'))";
type Assignment = { userId:number|null; reviewerId:number|null };
export const canAssign = (row:Assignment, user:UserPayload) => row.userId===user.id || user.role==="superadmin";
export const canDecide = (row:Assignment, user:UserPayload) => canManage(user) && (row.reviewerId===null || row.reviewerId===user.id);
export const canRead = (row:Assignment, user:UserPayload) => canEdit(user) && (row.reviewerId===null || canAssign(row,user) || canDecide(row,user));
export const canReplace = (row:Assignment, user:UserPayload) => canAssign(row,user) || (row.reviewerId===null && canManage(user));

type Marker = { reviewState:PostReview["state"]; reviewTask?:ReviewTask; reviewMine:boolean };
type ReviewRow = Assignment & { id:number; state:PostReview["state"] };

// Both list and detail expose only a status, never the note, account IDs or proposed text.
export async function reviewMarkers(db:D1Database, user:UserPayload, ids:string) {
  const markers = new Map<number,Marker>();
  if (!canEdit(user)) return markers;
  const rows = await db.prepare(`SELECT post_id AS id, state, user_id AS userId, reviewer_id AS reviewerId
    FROM post_reviews WHERE post_id IN (SELECT value FROM json_each(?))`).bind(ids).all<ReviewRow>();
  for (const row of rows.results) {
    if (!canRead(row,user)) continue;
    const reviewTask = row.state==="pending" && canDecide(row,user) ? "assigned"
      : row.userId===user.id ? (row.state==="returned" ? "returned" : "submitted") : undefined;
    markers.set(row.id,{reviewState:row.state,reviewTask,reviewMine:row.userId===user.id});
  }
  return markers;
}

// Compare only the current editor's working copies inside D1. Both metadata
// endpoints must apply the same review visibility and pending-change rules.
export async function writingMarkers(db: D1Database, user: UserPayload, ids: number[]) {
  const markers = new Map<number, Partial<Marker> & { unpublishedChanges?: true }>();
  if (!ids.length || !canEdit(user)) return markers;
  const pageIds = JSON.stringify(ids);
  const drafts = db.prepare(`SELECT p.id FROM editor_drafts d
        JOIN posts p ON p.id = d.post_id
        WHERE d.user_id = ? AND p.draft = 0 AND json_valid(d.document) AND p.id IN (SELECT value FROM json_each(?))
          AND d.updated_at > unixepoch()-2592000 AND (
          json_extract(d.document, '$.content') IS NOT p.content OR
          coalesce(json_extract(d.document, '$.title'), p.title) IS NOT p.title OR
          coalesce(json_extract(d.document, '$.description'), p.description) IS NOT p.description OR
          coalesce(json_extract(d.document, '$.image'), p.image) IS NOT p.image OR
          coalesce(json_extract(d.document, '$.coverFocus'), p.cover_focus) IS NOT p.cover_focus OR
          coalesce(json_extract(d.document, '$.category'), p.category) IS NOT p.category OR
          (json_extract(d.document, '$.tags') IS NOT NULL AND json_extract(d.document, '$.tags') IS NOT
            coalesce((SELECT group_concat(value, ', ') FROM json_each(CASE WHEN json_valid(p.tags) THEN p.tags ELSE '[]' END)), ''))
        )`).bind(user.id, pageIds).all<{id: number}>();
  const [rows, reviews] = await Promise.all([drafts, reviewMarkers(db, user, pageIds)]);
  for (const [id, review] of reviews) markers.set(id, review);
  for (const { id } of rows.results) markers.set(id, { ...markers.get(id), unpublishedChanges: true });
  return markers;
}
