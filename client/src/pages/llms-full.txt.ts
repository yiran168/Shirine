import type { APIContext, APIRoute } from "astro";
import { getSortedPosts } from "@utils/content-utils";
import { includeInTextIndex, generateLlmsFullTxt } from "@utils/llms-utils";
import { llmsConfig } from "@/config";
import { getDynamicSiteConfig } from "@utils/dynamic-config";

export const GET: APIRoute = async (context: APIContext) => {
	if (!llmsConfig.enable || !llmsConfig.generateFull) {
		return new Response("Not Found", { status: 404 });
	}

	const siteUrl = context.url.origin;
	const [allPosts, { site: siteConfig }] = await Promise.all([
		getSortedPosts(), getDynamicSiteConfig(context.request),
	]);

	const publicPosts = allPosts.filter((post) => includeInTextIndex(post, llmsConfig));

	const content = generateLlmsFullTxt({
		posts: publicPosts,
		baseUrl: siteUrl,
		config: llmsConfig,
		siteTitle: siteConfig.title,
	});

	return new Response(content, {
		headers: {
			"Content-Type": "text/markdown; charset=utf-8",
			"Cache-Control": "public, max-age=300, stale-while-revalidate=600",
		},
	});
};
