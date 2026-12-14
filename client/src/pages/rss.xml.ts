import rss from "@astrojs/rss";
import { escapeXml, getFeedPosts } from "@utils/feed";
import type { APIContext } from "astro";
import { getDynamicSiteConfig } from "@utils/dynamic-config";

export async function GET(context: APIContext): Promise<Response> {
	const site = new URL("/", context.url);
	const [posts, { site: siteConfig }] = await Promise.all([
		getFeedPosts(site), getDynamicSiteConfig(context.request),
	]);

	return rss({
		title: siteConfig.title,
		description: siteConfig.subtitle || "No description",
		site: site.href,
		items: posts.map((post) => ({
			title: post.title,
			pubDate: post.pubDate,
			description: post.description,
			link: post.link,
			content: post.contentHtml,
		})),
		customData: `<language>${escapeXml(siteConfig.lang.replaceAll("_", "-"))}</language>`,
	});
}
