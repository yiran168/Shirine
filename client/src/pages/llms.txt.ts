import type { APIContext, APIRoute } from "astro";
import { getSortedPostsList } from "@utils/content-utils";
import { includeInTextIndex, generateLlmsTxt } from "@utils/llms-utils";
import { llmsConfig } from "@/config";
import { getDynamicSiteConfig } from "@utils/dynamic-config";

export const GET: APIRoute = async (context: APIContext) => {
	if (!llmsConfig.enable) {
		return new Response("Not Found", { status: 404 });
	}

	const siteUrl = context.url.origin;
	const [allPosts, { site: siteConfig, profile: profileConfig }] = await Promise.all([
		getSortedPostsList(), getDynamicSiteConfig(context.request),
	]);

	const publicPosts = allPosts.filter((post) => includeInTextIndex(post, llmsConfig));

	const siteSummary =
		llmsConfig.siteSummary ||
		siteConfig.subtitle ||
		profileConfig.bio ||
		siteConfig.title;

	const content = generateLlmsTxt({
		posts: publicPosts,
		baseUrl: siteUrl,
		config: llmsConfig,
		siteTitle: siteConfig.title,
		siteSummary,
	});

	return new Response(content, {
		headers: {
			"Content-Type": "text/markdown; charset=utf-8",
			"Cache-Control": "public, max-age=300, stale-while-revalidate=600",
		},
	});
};
