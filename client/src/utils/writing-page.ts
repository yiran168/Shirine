export type WritingKind = "post" | "moment";
export type WritingPage = { kind: WritingKind; id: number };

/** Match only the authenticated writing workspace. Nothing from the working
 * document, return URLs, permissions or credentials belongs in browser history. */
export function writingPage(path: string): WritingPage | null {
  const match = /^\/admin\/write\/(post|moment)\/(new|[1-9]\d*)\/?$/.exec(path);
  if (!match) return null;
  const id = match[2] === "new" ? 0 : Number(match[2]);
  return Number.isSafeInteger(id) ? { kind: match[1] as WritingKind, id } : null;
}

export function writingPath(page: WritingPage | null, search: string) {
  const path = page ? `/admin/write/${page.kind}/${page.id || "new"}/` : "/admin/";
  const language = new URLSearchParams(search).get("lang");
  return language ? path + "?lang=" + encodeURIComponent(language) : path;
}
