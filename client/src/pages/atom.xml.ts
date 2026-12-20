import { buildAtomXml, getFeedPosts } from "@utils/feed";
import type { APIContext } from "astro";
import { getDynamicSiteConfig } from "@utils/dynamic-config";

export async function GET(context: APIContext): Promise<Response> {
	const site = new URL("/", context.url);
	const [page, { site: siteConfig, profile: profileConfig }] = await Promise.all([
		getFeedPosts(context.url), getDynamicSiteConfig(context.request),
	]);

	if (!page) return new Response(null,{status:503});
	const xml = buildAtomXml({
		title: siteConfig.title,
		subtitle: siteConfig.subtitle || "No description",
		lang: siteConfig.lang.replaceAll("_", "-"),
		author: profileConfig.name,
		siteUrl: site.href,
		feedUrl: new URL("atom.xml", site).href,
		...page,
	});

	return new Response(xml, {
		headers: {
			"Content-Type": "application/atom+xml; charset=utf-8",
			...(page.next ? { Link: `<${page.next}>; rel="next"` } : {}),
		},
	});
}
