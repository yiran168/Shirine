import { validFocus } from "./cover-focus";
import { parseMemberContent } from "./member-content";

export type ReviewDocument = {
  title: string; content: string; description: string; category: string;
  image: string; coverFocus: string; tags: string;
};

export type Reviewer = { id:number; name:string; owner:boolean };
export type ReviewTask = "assigned" | "returned" | "submitted";

export type PostReview = {
  reviewerId: number|null;
  canDecide: boolean; canAssign: boolean; canReplace: boolean;
  version: string; state: "pending" | "returned"; author: string;
  mine: boolean; note: string; updatedAt: number; stale: boolean; document: ReviewDocument;
};

// A hand-off contains writing fields only. Slugs, access controls, passwords,
// pinned state and comment policy always belong to the live record.
export function reviewDocument(source: unknown): ReviewDocument | null {
  if (!source || typeof source !== "object" || Array.isArray(source)) return null;
  const d = source as ReviewDocument;
  if (["title","content","description","category","tags","image"].some(k => typeof d[k as keyof ReviewDocument] !== "string")
    || !validFocus(d.coverFocus ?? "") || !d.title.trim() || !d.content.trim()) return null;
  return { title:d.title.trim(), content:d.content, description:d.description, category:d.category,
    image:d.image, coverFocus:d.image ? d.coverFocus || "" : "", tags:d.tags };
}

export function changedPrivateText(a: string, b: string) {
  if (a === b) return false;
  const before = parseMemberContent(a, false, false);
  if (!before.hasMemberContent) return false;
  const after = parseMemberContent(b, false, false);
  return !after.hasMemberContent || before.content !== after.content;
}
