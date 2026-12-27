/**
 * 站点统计取数（SideBar stats widget 消费）。
 * 复用本次请求的文章索引，避免跨请求复用过期统计或管理员的草稿数量。
 */
import { render } from "astro:content";
import { getPublishedMomentCount } from "./content-utils";
import { getPostSummary } from "@services/post-reader";

export interface SiteStats {
	posts: number;
	moments: number;
	categories: number;
	tags: number;
	/** 全部已发布文章的字数之和 */
	words: number;
	/** 运行天数：以最早一篇文章的发布日为起点（无文章则 0） */
	days: number;
	/** 最近更新：全站最新一篇的发布/更新日（ISO 字符串；无文章为 null） */
	lastActivity: string | null;
}

const DAY_MS = 86_400_000;
// Keep the thousands separator stable across languages, without retaining any counter values.
export const formatSiteCount = new Intl.NumberFormat("en-US").format;

export async function getSiteStats(request: Request): Promise<SiteStats> {
	const [summary, moments] = await Promise.all([
		getPostSummary(request),
		getPublishedMomentCount(request),
	]);
	const { posts, categories, tags, earliest, latest, missingWords } = summary;
	let words = summary.words;
	for (const post of missingWords) {
		if (!("collection" in post)) continue;
		try {
			const { remarkPluginFrontmatter } = await render(post);
			words += remarkPluginFrontmatter.words ?? 0;
		} catch {
			words += (post.body || "").length;
		}
	}

	return {
		posts,
		moments,
		categories: categories.size,
		tags: tags.size,
		words,
		days: Number.isFinite(earliest)
			? Math.max(0, Math.floor((Date.now() - earliest) / DAY_MS))
			: 0,
		lastActivity:
			latest > 0 ? new Date(latest).toISOString() : null,
	};
}
