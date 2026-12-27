// Only a full, incoming document needs the self-contained welcome drawing.
// Swup handles its own progress. This is a display hint, never an access check.
export function showSiteEntry(request: Request): boolean {
	const headers = request.headers;
	if (headers.get("sec-ch-prefers-reduced-motion") === "reduce") return false;

	const site = headers.get("sec-fetch-site");
	if (site) return site !== "same-origin";

	// Older browsers may only send a referrer. Compare complete origins so
	// links from another subdomain or a different port still count as entry.
	const from = headers.get("referer");
	if (from) {
		try {
			return new URL(from).origin !== new URL(request.url).origin;
		} catch { /* Missing navigation information is a normal first visit. */ }
	}
	return true;
}
