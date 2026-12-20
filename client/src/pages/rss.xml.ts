import rss from "@astrojs/rss";
import { escapeXml, getFeedPosts } from "@utils/feed";
import type { APIContext } from "astro";
import { getDynamicSiteConfig } from "@utils/dynamic-config";

export async function GET(context: APIContext): Promise<Response> {
	const site = new URL("/", context.url);
	const [page, { site: siteConfig }] = await Promise.all([
		getFeedPosts(context.url), getDynamicSiteConfig(context.request),
	]);

	if (!page) return new Response(null,{status:503});
	const response = await rss({
		title: siteConfig.title,
		description: siteConfig.subtitle || "No description",
		site: site.href,
		items: page.items.map((post) => ({
			title: post.title,
			pubDate: post.pubDate,
			description: post.description,
			link: post.link,
			content: post.contentHtml,
		})),
		...(page.next ? {xmlns:{atom:"http://www.w3.org/2005/Atom"}} : {}),
		customData: `<language>${escapeXml(siteConfig.lang.replaceAll("_", "-"))}</language>` +
			(page.next ? `<atom:link rel="next" href="${escapeXml(page.next)}" type="application/rss+xml"/>` : ""),
	});
	if (page.next) response.headers.set("Link", `<${page.next}>; rel="next"`);
	return response;
}
