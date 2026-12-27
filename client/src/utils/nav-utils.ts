import { pagePath } from "../../../shared/page-path";
import { navCustom, navGroup, pageKey, safeNavigation, type NavigationEntry } from "../../../shared/navigation";
import type { NavBarLink } from "@/types/navBarConfig";
import type { NavigationPage } from "../../../shared/reader";
export type { NavigationPage } from "../../../shared/reader";
import { currentIconName } from "./icon-subset.ts";
import manifest from "../generated/icon-manifest.json";

const availableIcons = new Set(
	Object.entries(manifest).flatMap(([prefix, names]) =>
		names.map((name) => `${prefix}:${name}`),
	),
);

// An unknown icon configured by an editor must not abort the whole SSR page.
export function resolveSiteIcon(name: unknown, fallback = "material-symbols:article-outline-rounded"): string {
	const icon = typeof name === "string" ? name.trim() : "";
	if (availableIcons.has(icon)) return icon;
	const [set, key, extra] = icon.split(":");
	if (!key || extra !== undefined) return fallback;
	const canonical = set + ":" + currentIconName(set, key);
	return availableIcons.has(canonical) ? canonical : fallback;
}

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
		// Only About replaces a built-in route. A page named github is local.
		const key = pageKey(page.slug);
		const existing = children.find((child) => child.pageKey === key);
		if (existing) {
			if (page.title) existing.name = page.title;
			if (page.icon) existing.icon = resolveSiteIcon(page.icon, existing.icon);
		} else {
			extra.push({
				name: page.title,
				url: pagePath(page.slug),
				icon: resolveSiteIcon(page.icon),
				pageKey: key,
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

export { resolvePageKey } from "./active-page.ts";
