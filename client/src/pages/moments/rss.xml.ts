import rss from "@astrojs/rss";
import type { APIContext } from "astro";
import { fetchApi } from "@/services/ssr-api";
import { momentLink, momentSummary } from "@utils/moment-link";
import { getDynamicSiteConfig } from "@utils/dynamic-config";
import type { ApiResponse, MomentDto } from "@/types/dto";
import I18nKey from "@i18n/i18nKey";
import { i18n } from "@i18n/translation";

export const prerender = false;

// No viewer credentials, HTML, signed media or third-party embeds in subscriptions.
export async function GET(context: APIContext) {
	const [res,{site}] = await Promise.all([
		fetchApi("/moments?public=1&initial=1&feed=1"), getDynamicSiteConfig(context.request),
	]);
	const payload: ApiResponse<MomentDto[]> | null = res?.ok ? await res.json().catch(() => null) : null;
	if (!payload?.success || !Array.isArray(payload.data)) return new Response(null,{status:503});
	const label = i18n(I18nKey.moments);
	return rss({
		title: site.title + " · " + label, description: i18n(I18nKey.momentsBanner),
		site: new URL("/", context.url),
		items: payload.data.filter(row => !row.draft && Number.isSafeInteger(row.id)).map(row => {
			const description = momentSummary(row.content);
			return {
				title: Array.from(description).slice(0,56).join("") || label + " · " + row.id,
				description, pubDate: new Date(row.createdAt),
				link: new URL(momentLink(row.id),context.url).href,
			};
		}),
	});
}
