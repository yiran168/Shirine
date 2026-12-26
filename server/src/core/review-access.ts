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
