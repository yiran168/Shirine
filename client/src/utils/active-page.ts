// Desktop and mobile select the containing section, including when a visitor
// opens a filtered list or follows a direct link to a moment or album.
export function resolvePageKey(
	url: Pick<URL, "pathname" | "searchParams">,
	baseUrlOverride?: string,
): string {
	const rawBase = baseUrlOverride ?? import.meta.env?.BASE_URL ?? "/";
	const base = rawBase.replace(/\/+$/, "");
	let pathname = url.pathname.replace(/\/+$/, "") || "/";

	if (base && (pathname === base || pathname.startsWith(base + "/"))) {
		pathname = pathname.slice(base.length) || "/";
	}

	if (pathname === "/" || /^\/page\/\d+$/.test(pathname)) return "home";
	if (pathname === "/categories") return "categories";
	if (pathname === "/tags") return "tags";
	if (pathname === "/archive") return "archive";
	if (pathname === "/friends") return "friends";
	if (pathname === "/moments" || /^\/moments\/\d+$/.test(pathname)) return "moments";
	if (pathname === "/anime") return "anime";
	if (pathname === "/compass") return "compass";
	if (pathname === "/skills") return "skills";
	if (pathname === "/projects") return "projects";
	if (pathname === "/devices") return "devices";
	if (pathname === "/timeline") return "timeline";
	if (pathname === "/albums" || pathname.startsWith("/albums/"))
		return "albums";
	if (pathname === "/about") return "about";
	if (pathname.startsWith("/pages/")) {
		const slug = pathname.slice("/pages/".length).replace(/\/+$/, "");
		if (slug && !slug.includes("/")) {
			try {
				return `page-${decodeURIComponent(slug)}`;
			} catch {
				return "";
			}
		}
	}
	return "";
}
