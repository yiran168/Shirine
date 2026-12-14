import type { NavBarLink } from "../types/navBarConfig";
import { isEncryptedPost, type PostEncryptionData } from "./post-encryption";
import { escapeXml } from "./xml-utils";
import { albumPath } from "./album-path";

type Publication = PostEncryptionData & {
	draft?: boolean;
	hidden?: boolean;
	protected?: boolean;
	isUnlocked?: boolean;
};

function publicEntry(data: Publication) {
	return !data.draft && !data.hidden && !data.protected && data.isUnlocked !== false &&
		(!data.permissionType || data.permissionType === "public") && !isEncryptedPost(data);
}

export function sitemapUrls(
	site: URL,
	links: NavBarLink[],
	posts: { url?: string; data: Publication }[],
	albums: (Publication & { id: string | number; dbId?: number; slug?: string | null })[],
) {
	const urls = new Set<string>();
	const add = (path?: string) => {
		if (!path?.startsWith("/") || path.startsWith("//") || /[?#\\]/.test(path)) return;
		const target = new URL(path, site.origin);
		if (target.origin !== site.origin || /^\/(?:admin|api|404)(?:\/|$)/i.test(target.pathname)) return;
		if (target.href.length < 2048) urls.add(target.href);
	};
	const navigation = (items: NavBarLink[]) => {
		for (const item of items) {
			if (!item.external) add(item.url);
			if (item.children) navigation(item.children);
		}
	};
	add("/");
	navigation(links);
	for (const path of ["/categories/", "/tags/", "/rss/", "/atom/"]) add(path);
	for (const post of posts) if (publicEntry(post.data)) add(post.url);
	for (const album of albums) {
		if (publicEntry(album) && album.id) add(albumPath(album));
	}
	return [...urls];
}

// Bound each XML document even for long URLs with escaped query characters.
const pageSize = 5000;
export function sitemapResponse(site: URL, urls: string[], part: string): Response {
	const index = part === "index";
	const pages = Math.max(1, Math.ceil(urls.length / pageSize));
	if (!index && (!/^(?:0|[1-9]\d*)$/.test(part) || Number(part) >= pages)) {
		return new Response("Not Found", { status: 404 });
	}
	const start = Number(part) * pageSize;
	const entries = index
		? Array.from({ length: pages }, (_, i) => new URL(`/sitemap-${i}.xml`, site).href)
		: urls.slice(start, start + pageSize);
	const root = index ? "sitemapindex" : "urlset";
	const tag = index ? "sitemap" : "url";
	const body = entries.map((href) => `<${tag}><loc>${escapeXml(href)}</loc></${tag}>`).join("\n");
	return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<${root} xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</${root}>`, {
		headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=60" },
	});
}
