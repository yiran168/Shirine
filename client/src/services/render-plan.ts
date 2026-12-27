export function isPartialVisit(request: Request) {
  return request.headers.get("X-Requested-With") === "swup";
}

// Keep partial navigations, machine-readable exports and the administration
// shell off the full-document reader path. Match actual endpoints only so
// custom permalinks may still have filename extensions.
export function renderPlan(request: Request) {
  const path = new URL(request.url).pathname;
  if (path.startsWith("/api/") || /^\/(?:robots\.txt|sitemap-(?:index|\d+)\.xml)$/.test(path)) return "passthrough";
  if (/^\/admin(?:\/|$)/.test(path)) return "admin";
  if (/^\/(?:(?:moments\/)?rss\.xml|atom\.xml|llms(?:-full)?\.txt)\/?$/.test(path)) return "export";
  if (request.method !== "GET" || isPartialVisit(request)) return "partial";
  return "reader";
}

/** These pages render article cards or feed descriptions. Other documents
 * use only anonymous titles, links and counts for navigation and discovery. */
export function cardPage(request: Request, pageSize: number) {
  const path = new URL(request.url).pathname;
  if (/^\/(?:rss|atom)\/?$/.test(path)) return { number: 1, size: 6 };
  const match = /^\/(?:page\/(\d+)\/?)?$/.exec(path);
  if (!match) return null;
  const size = Number.isSafeInteger(pageSize) && pageSize > 0 ? pageSize : 10;
  return { number: Math.max(1, Number(match[1] || 1)), size };
}
