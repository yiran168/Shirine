import type { APIContext, APIRoute } from "astro";
import { exportPosts } from "@services/post-reader";
import { includeInTextIndex, generateLlmsFullTxt } from "@utils/llms-utils";
import { llmsConfig } from "@/config";
import { getDynamicSiteConfig } from "@utils/dynamic-config";

export const GET: APIRoute = async (context: APIContext) => {
	if (!llmsConfig.enable || !llmsConfig.generateFull) {
		return new Response("Not Found", { status: 404 });
	}

	const siteUrl = context.url.origin;
	const [page, { site: siteConfig }] = await Promise.all([
		exportPosts(context.url), getDynamicSiteConfig(context.request),
	]);

	if (!page) return new Response(null,{status:503});
	const publicPosts = page.posts.filter((post) => includeInTextIndex(post, llmsConfig));

	const content = generateLlmsFullTxt({
		posts: publicPosts,
		baseUrl: siteUrl,
		config: llmsConfig,
		siteTitle: siteConfig.title,
	});

	return new Response(content + (page.next ? `\n\n[Next page](${page.next})\n` : ""), {
		headers: {
			...(page.next ? { Link: `<${page.next}>; rel="next"` } : {}),
			"Content-Type": "text/markdown; charset=utf-8",
			"Cache-Control": "public, max-age=300, stale-while-revalidate=600",
		},
	});
};
