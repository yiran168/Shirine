import { hasAccessPassword } from "../../../shared/content-access";
import { inputTags } from "../../../shared/content-tags";
import { parseMemberContent } from "../../../shared/member-content";
import { editorMediaPath, stableEditorMedia } from "./media-library";
import type { DocumentFields } from "./editor-tools";

export type PostForm = DocumentFields & {
  id: number; coverFocus: string; slug: string; pinned: boolean; draft: boolean; encrypted: boolean;
  password: string; passwordHint: string; hideHomeContent: boolean; permissionType: string; requiredPoints: number;
};

// Never keep a returned password or presentation signature in a document or diff.
export function postFormFrom(source: Record<string, any>): PostForm {
  return {
    id: source.id, title: source.title || "", slug: source.slug || "",
    content: stableEditorMedia(source.content), description: stableEditorMedia(source.description || ""),
    category: source.category || "Default",
    tags: Array.isArray(source.tags) ? source.tags.join(", ") : source.tags || "",
    coverFocus: source.coverFocus || "", image: editorMediaPath(source.image || ""), pinned: !!source.pinned, draft: !!source.draft,
    encrypted: !!(source.requiresPassword || source.encrypted || source.password),
    password: "", passwordHint: source.passwordHint || "",
    hideHomeContent: source.hideHomeContent !== false && source.hideHomeContent !== 0,
    permissionType: source.permissionType === "public" && source.requiresPassword ? "password" : source.permissionType || "public",
    requiredPoints: source.requiredPoints || 0,
  };
}

export function reviewAccess(post: PostForm) {
  const password = hasAccessPassword(post.permissionType, post.encrypted);
  return {
    login: post.permissionType === "login_required" || post.permissionType === "points_required",
    points: post.permissionType === "points_required" ? Number(post.requiredPoints) || 0 : null,
    password, hint: password ? post.passwordHint.trim() : "",
    hide: password && post.hideHomeContent,
  };
}

function changedPrivateText(a: string, b: string) {
  if (a === b) return false;
  const before = parseMemberContent(a, false, false);
  if (!before.hasMemberContent) return false;
  const after = parseMemberContent(b, false, false);
  // Be conservative when both the members' text and the public text change.
  if (!after.hasMemberContent) return true;
  return before.content !== after.content;
}

export function widensAudience(before: PostForm, after: PostForm) {
  if (after.draft) return false;
  const a = reviewAccess(before), b = reviewAccess(after);
  return (a.login && !b.login) || (a.points !== null && (b.points === null || a.points > b.points)) ||
    (a.password && !b.password) || (a.hide && !b.hide) ||
    changedPrivateText(before.content, after.content) || changedPrivateText(before.description, after.description);
}

export function reviewDetails(post: PostForm) {
  const access = reviewAccess(post);
  return {
    title: post.title.trim(), slug: post.slug.trim(), description: post.description, category: post.category,
    tags: inputTags(post.tags).join(", "), image: editorMediaPath(post.image), pinned: post.pinned,
    hide: access.hide, hint: access.hint, passwordChanged: !!(access.password && post.password.trim()),
  };
}
