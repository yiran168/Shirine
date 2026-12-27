import type { APIRoute } from "astro";
import { getDynamicNavBarConfig } from "@/config/navBarConfig";
import { getDynamicAlbums, getNavigationPages } from "@utils/content-utils";
import { publicPostList } from "@services/post-reader";
import { navigationWithPages } from "@utils/nav-utils";
import { sitemapResponse, sitemapUrls } from "@utils/sitemap";

export const GET: APIRoute = async ({ params, url }) => {
	const part = params.part ?? "";
	if (!/^(?:index|0|[1-9]\d*)$/.test(part)) return new Response("Not Found", { status: 404 });

	// Only anonymous metadata belongs in the public sitemap, even when the
	// person opening the footer link is the blog administrator.
	const [posts, albums, pages] = await Promise.all([
		publicPostList(), getDynamicAlbums(), getNavigationPages(),
	]);
	const links = navigationWithPages(getDynamicNavBarConfig().links, pages);
	return sitemapResponse(url, sitemapUrls(url, links, posts, albums), part);
};
