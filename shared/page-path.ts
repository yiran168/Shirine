/** A custom page occupies one path segment. The built-in About route shows
 * the last published version, so a draft preview uses the authenticated route. */
export function pagePath(slug: string, draft = false) {
  return !draft && slug === "about" ? "/about/" : "/pages/" + encodeURIComponent(slug) + "/";
}

export function normalizePageSlug(input: unknown): string {
  return typeof input === "string" ? input.toLowerCase().replace(/^[/\s]+|[/\s]+$/g, "") : "";
}

export function isPageSlug(value: string): boolean {
  return !!value && value !== "." && value !== ".." &&
    !/[\x00-\x1f\x7f\\/%?#\ud800-\udfff]/u.test(value);
}
