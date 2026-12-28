import type { WritingPage } from "../../../shared/writing";
export type { DocumentKind as WritingKind, WritingPage } from "../../../shared/writing";

/** The fragment denotes a reader visit. Never accept a destination URL. */
export function readerEditPath(page: WritingPage, lang: string) {
  return writingPath(page, new URLSearchParams({ lang }).toString()) + "#reader";
}

export function readerPath(page: WritingPage, slug: string | null | undefined, lang: string): string | null {
  if (!Number.isSafeInteger(page.id) || page.id < 1) return null;
  const query = lang ? "?" + new URLSearchParams({ lang }) : "";
  if (page.kind === "moment") return "/moments/" + page.id + "/" + query;
  if (!slug || typeof slug !== "string") return null;
  const parts = slug.split("/").filter(Boolean);
  if (!parts.length || parts.some(s => s === "." || s === ".." || s.includes("\\"))) return null;
  return "/posts/" + parts.map(s => encodeURIComponent(s)).join("/") + "/" + query;
}

/** Match only the authenticated writing workspace. Nothing from the working
 * document, return URLs, permissions or credentials belongs in browser history. */
export function writingPage(path: string): WritingPage | null {
  const match = /^\/admin\/write\/(post|moment)\/(new|[1-9]\d*)\/?$/.exec(path);
  if (!match) return null;
  const id = match[2] === "new" ? 0 : Number(match[2]);
  return Number.isSafeInteger(id) ? { kind: match[1] as WritingPage["kind"], id } : null;
}

export function writingPath(page: WritingPage | null, search: string) {
  const path = page ? `/admin/write/${page.kind}/${page.id || "new"}/` : "/admin/";
  const language = new URLSearchParams(search).get("lang");
  return language ? path + "?lang=" + encodeURIComponent(language) : path;
}
