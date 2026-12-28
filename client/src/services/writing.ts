import { postEndpoint } from "./api";
import type { WorkspaceRequest } from "./workspace";
import { isAccessMode, validPointCost } from "../../../shared/content-access";
import { momentVideos } from "../../../shared/moment-video";
import type { DocumentKind, WritingDocument, WritingPage, WritingReceipt, WritingSuggestions } from "../../../shared/writing";
import type { WritingKind } from "../../../shared/writing-calendar";

function strings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === "string" && item.trim()) &&
    new Set(value).size === value.length;
}

type DocumentRead = { ok: true; data: WritingDocument } |
  { ok: false; reason: "accessChanged" | "attachmentFailure" | "unavailable" };

// A reader response can be complete, locked, truncated or addressed by a slug.
// Never treat one as an editable revision, even when an old page is cached.
export function validDocument(doc: WritingDocument | undefined, page: WritingPage): doc is WritingDocument {
  if (!doc || doc.kind !== page.kind || doc.id !== page.id || !Number.isSafeInteger(page.id) || page.id < 1 ||
      typeof doc.editToken !== "string" || !/^[\w-]{43}$/.test(doc.editToken) || typeof doc.content !== "string" ||
      typeof doc.category !== "string" || !strings(doc.tags) || typeof doc.draft !== "boolean" ||
      typeof doc.pinned !== "boolean" || "password" in doc) return false;
  if (doc.kind === "post")
    return typeof doc.title === "string" && typeof doc.description === "string" && typeof doc.slug === "string" &&
      typeof doc.image === "string" && typeof doc.coverFocus === "string" && typeof doc.passwordHint === "string" &&
      typeof doc.hideHomeContent === "boolean" && typeof doc.requiresPassword === "boolean" &&
      isAccessMode(doc.permissionType) && typeof doc.requiredPoints === "number" && validPointCost(doc.requiredPoints);
  return typeof doc.location === "string" && typeof doc.mood === "string" &&
    Array.isArray(doc.images) && doc.images.every(image => image && typeof image.src === "string" &&
      image.src.trim() && typeof image.alt === "string") &&
    momentVideos(doc.videos, doc.images.length) !== null &&
    doc.videos.every(video => typeof video.title === "string" && typeof video.cover === "string");
}

export function createWritingApi(send: WorkspaceRequest) {
  async function document(page: WritingPage, signal: AbortSignal): Promise<DocumentRead> {
    const res = await send<WritingDocument>(`/admin/editor/document/${page.kind}/${page.id}`, { signal });
    if (!signal.aborted && res.success === true && validDocument(res.data, page)) return { ok: true, data: res.data };
    if (res.code === "ACCESS_CHANGED" || res.httpStatus === 401 || res.httpStatus === 403)
      return { ok: false, reason: "accessChanged" };
    if (res.code === "INVALID_ATTACHMENTS") return { ok: false, reason: "attachmentFailure" };
    return { ok: false, reason: "unavailable" };
  }
  async function suggestions(kind: DocumentKind, signal: AbortSignal) {
    const res = await send<WritingSuggestions>("/admin/editor/labels/" + kind, { signal });
    const data = res.data;
    return !signal.aborted && res.success === true && data && strings(data.categories) && strings(data.tags) ? data : null;
  }
  function list(tab: WritingKind, signal: AbortSignal, before?: number, item?: number) {
    const query = item ? "?item=" + item : before ? "?before=" + before : "";
    return send("/admin/writing/" + tab + query, { signal });
  }
  async function save(tab: WritingKind, id: number, body: object) {
    const result = await send<WritingReceipt>(`/${tab}${id ? "/" + id : ""}?result=receipt`,
      { method: id ? "PUT" : "POST", body: JSON.stringify(body) });
    const saved = result.data;
    if (result.success && (!saved || !Number.isSafeInteger(saved.id) || saved.id < 1 ||
        (id && saved.id !== id) || (tab === "posts" && typeof saved.slug !== "string"))) {
      result.success = false;
    }
    return result;
  }
  function remove(tab: WritingKind, id: number) {
    return send(`/${tab}/${id}`, { method: "DELETE" });
  }
  return {
    document, list, suggestions, save, remove,
    imported: (slug: string) => send(postEndpoint(slug)),
  };
}
export type WritingApi = ReturnType<typeof createWritingApi>;
