/**
 * 日历取数：聚合全部文章的发布日（dateKey → 当日文章）。
 * SSR 直出（侧栏静态渲染在 Swup 容器外，不走 API 端点）；
 * 只复用同一请求的文章索引，避免跨账号或跨版本复用日历。
 * 日期口径与文章卡片一致（formatDateToYYYYMMDD，UTC 字段直取）。
 */
import { getSortedPostsList } from "./content-utils";
import { formatDateToYYYYMMDD } from "./date-utils";
import { getPostUrl } from "./url-utils.ts";

export interface CalendarPost {
	title: string;
	/** 文章 URL（/posts/<slug>/） */
	url: string;
}

export interface CalendarData {
	/** dateKey → 当日文章（按发布时间倒序，列表展开展示用） */
	postsByDate: Record<string, CalendarPost[]>;
}

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

export async function getCalendarData(request: Request): Promise<CalendarData> {
	const posts = await getSortedPostsList(request);
	const postsByDate: Record<string, CalendarPost[]> = {};

	for (const post of posts) {
		if (post.data.draft) continue;
		const date = formatDateToYYYYMMDD(post.data.published);
		if (!DAY_KEY.test(date)) continue;
		const item: CalendarPost = {
			title: post.data.title,
			url: getPostUrl(post),
		};
		(postsByDate[date] ??= []).push(item);
	}

	return { postsByDate };
}
