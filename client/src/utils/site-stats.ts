/**
 * 站点统计取数（SideBar stats widget 消费）。
 * 复用本次请求的文章索引，避免跨请求复用过期统计或管理员的草稿数量。
 */
import { render } from "astro:content";
import {
	getPublishedMomentCount,
	getPostMetadata,
} from "./content-utils";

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
	const [entries, moments] = await Promise.all([
		getPostMetadata(request),
		getPublishedMomentCount(request),
	]);
	const posts = entries.filter(post => !post.data.draft);
	const categories = new Set<string>();
	const tags = new Set<string>();

	// 总字数、最早发布日与最近更新日来自同一批文章，一次遍历
	let words = 0;
	let earliest = Number.POSITIVE_INFINITY;
	let latestActivity = 0;
	for (const post of posts) {
		categories.add(post.data.category?.trim() || "");
		for (const tag of post.data.tags || []) tags.add(tag);
		const metadata = post.data as { words?: number };
		if (typeof metadata.words === "number") {
			words += metadata.words;
		} else {
			try {
				const { remarkPluginFrontmatter } = await render(post);
				words += remarkPluginFrontmatter.words ?? 0;
			} catch {
				words += (post.body || "").length;
			}
		}
		const published = new Date(post.data.published).getTime();
		if (published < earliest) earliest = published;
		const updated = post.data.updated
			? new Date(post.data.updated).getTime()
			: 0;
		latestActivity = Math.max(latestActivity, published, updated);
	}

	return {
		posts: posts.length,
		moments,
		categories: categories.size,
		tags: tags.size,
		words,
		days: Number.isFinite(earliest)
			? Math.max(0, Math.floor((Date.now() - earliest) / DAY_MS))
			: 0,
		lastActivity:
			latestActivity > 0 ? new Date(latestActivity).toISOString() : null,
	};
}
