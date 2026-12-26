import { pagePath } from "../../../shared/page-path";
import { navCustom, navGroup, safeNavigation, type NavigationEntry } from "../../../shared/navigation";
import type { NavBarLink } from "@/types/navBarConfig";
import manifest from "../generated/icon-manifest.json";

const availableIcons = new Set(
	Object.entries(manifest).flatMap(([prefix, names]) =>
		names.map((name) => `${prefix}:${name}`),
	),
);

// An unknown icon configured by an editor must not abort the whole SSR page.
export function resolveSiteIcon(name: unknown, fallback = "material-symbols:article-outline-rounded"): string {
	const icon = typeof name === "string" ? name.trim() : "";
	return availableIcons.has(icon) ? icon : fallback;
}

export type NavigationPage = { slug: string; title: string; icon?: string | null };

export type ResolvedNavBarLink = Omit<NavBarLink, "children"> & {
	children?: ResolvedNavBarLink[];
};

export function resolveNavBarLinks(links: NavBarLink[]): ResolvedNavBarLink[] {
	return links.map((link) => ({
		...link,
		children: link.children ? resolveNavBarLinks(link.children) : undefined,
	}));
}

/** Keep the desktop menu and mobile drawer in the same order without mutating presets. */
export function navigationWithPages(links: NavBarLink[], pages: NavigationPage[], saved?: NavigationEntry[]) {
	const resolved = resolveNavBarLinks(links);
	const children = resolved.find((link) => link.pageKey === "more")?.children;
	if (!children) return resolved;
	const extra: ResolvedNavBarLink[] = [];
	for (const page of pages) {
		const existing = children.find((child) => child.pageKey === page.slug);
		if (existing) {
			if (page.title) existing.name = page.title;
			if (page.icon) existing.icon = resolveSiteIcon(page.icon, existing.icon);
		} else {
			extra.push({
				name: page.title,
				url: pagePath(page.slug),
				icon: resolveSiteIcon(page.icon),
				pageKey: `page-${page.slug}`,
			});
		}
	}
	const index = children.findIndex((child) => child.pageKey === "about" || child.pageKey === "github");
	children.splice(index < 0 ? children.length : index, 0, ...extra);
	const order = safeNavigation(saved);
	return order.length ? arrangeNavigation(resolved, order) : resolved;
}

export function navigationEntries(links: ResolvedNavBarLink[]): NavigationEntry[] {
	return links.flatMap(link => [
		{ key: link.pageKey! },
		...(link.children || []).map(child => ({ key: child.pageKey!, group: link.pageKey! })),
	]);
}

export function arrangeNavigation(links: ResolvedNavBarLink[], order: NavigationEntry[]) {
	const catalog = new Map(links.flatMap(link => [link, ...(link.children || [])]).map(link => [link.pageKey, link]));
	const roots: ResolvedNavBarLink[] = [];
	const groups = new Map<string, ResolvedNavBarLink>();
	for (const entry of order) {
		if (!navGroup(entry.key)) continue;
		const group: ResolvedNavBarLink = {
			pageKey: entry.key, icon: "material-symbols:apps-rounded",
			name: entry.key === "more" ? catalog.get("more")!.name : entry.name!, children: [],
		};
		groups.set(entry.key, group);
	}
	const used = new Set<string>();
	for (const entry of order) {
		const { key } = entry;
		if (used.has(key)) continue;
		used.add(key);
		const item: ResolvedNavBarLink | undefined = groups.get(key) || (navCustom(key)
			? { name: entry.name!, pageKey: key, url: entry.url, external: true, newWindow: entry.blank,
				icon: "material-symbols:arrow-outward-rounded" }
			: catalog.get(key));
		if (!item) continue;
		const destination = entry.group ? groups.get(entry.group)?.children : roots;
		destination?.push(item);
	}
	// Future pages appear automatically. Withdrawn pages leave no empty groups.
	for (const [key, link] of catalog) {
		if (!key || used.has(key) || link.children) continue;
		(groups.get("more")?.children || roots).push(link);
	}
	return roots.filter(link => !link.children || link.children.length);
}

/**
 * 当前 URL → 导航高亮标识（pageKey）。
 * 分类/标签筛选优先于归档页（与抽屉/分类栏的筛选优先语义一致）；
 * 文章页、自定义页等无匹配时返回空串（不点亮任何导航项）。
 */
export function resolvePageKey(
	url: Pick<URL, "pathname" | "searchParams">,
	baseUrlOverride?: string,
): string {
	const rawBase = baseUrlOverride ?? import.meta.env?.BASE_URL ?? "/";
	const normalizedBase = rawBase.endsWith("/") ? rawBase : `${rawBase}/`;
	let pathname = url.pathname.replace(/\/+$/, "") || "/";

	if (
		normalizedBase !== "/" &&
		pathname.startsWith(rawBase.replace(/\/+$/, ""))
	) {
		pathname = pathname.slice(rawBase.replace(/\/+$/, "").length);
		pathname = pathname.replace(/\/+$/, "") || "/";
	}

	if (pathname === "/") return "home";
	if (url.searchParams.has("category")) return "categories";
	if (url.searchParams.has("tag")) return "tags";
	if (pathname === "/archive") return "archive";
	if (pathname === "/friends") return "friends";
	if (pathname === "/moments") return "moments";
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
		if (slug) {
			try {
				return `page-${decodeURIComponent(slug)}`;
			} catch {
				return "";
			}
		}
	}
	return "";
}
