import type { APIRoute } from "astro";

export const GET: APIRoute = ({ url }) => {
	const robotsTxt = `
User-agent: *
Disallow: /admin/

Sitemap: ${new URL("/sitemap-index.xml", url).href}
`.trim();

	return new Response(robotsTxt, {
		headers: {
			"Content-Type": "text/plain; charset=utf-8",
		},
	});
};
