import { buildAtomXml, getFeedPosts } from "@utils/feed";
import type { APIContext } from "astro";
import { getDynamicSiteConfig } from "@utils/dynamic-config";

export async function GET(context: APIContext): Promise<Response> {
	const site = new URL("/", context.url);
	const [posts, { site: siteConfig, profile: profileConfig }] = await Promise.all([
		getFeedPosts(site), getDynamicSiteConfig(context.request),
	]);

	const xml = buildAtomXml({
		title: siteConfig.title,
		subtitle: siteConfig.subtitle || "No description",
		lang: siteConfig.lang.replaceAll("_", "-"),
		author: profileConfig.name,
		siteUrl: site.href,
		feedUrl: new URL("atom.xml", site).href,
		items: posts,
	});

	return new Response(xml, {
		headers: {
			"Content-Type": "application/atom+xml; charset=utf-8",
		},
	});
}
