import { formatCalendarDate } from "./content-date";
import type { archiveFilter } from "./url-utils";

type IndexData = {
	title: string;
	published: Date;
	updated?: Date;
	draft?: boolean;
	category: string | null;
	tags: string[];
	words?: number;
};

/** Only these fields cross the archive island boundary, even when an older
 * Worker returns the whole card or a local post has private frontmatter. */
export type ArchivePost = {
	href: string;
	title: string;
	date: string;
	category: string;
	tags: string[];
};

export type ArchiveFilter = ReturnType<typeof archiveFilter>;

export function archivePosts(posts: readonly { url: string; data: IndexData }[], filter?: ArchiveFilter): ArchivePost[] {
	const result: ArchivePost[] = [];
	for (const { url, data } of posts) {
		if (data.draft) continue;
		const category = data.category?.trim() || "";
		if (filter?.uncategorized && category) continue;
		if (filter?.category && filter.category !== category) continue;
		if (filter?.tag && !data.tags.includes(filter.tag)) continue;
		result.push({
			href: url, title: data.title, date: formatCalendarDate(data.published),
			category, tags: data.tags,
		});
	}
	return result;
}

/** Keep counters and facets independent of the locale until a page asks
 * for its labels. Only local collection entries need a Markdown word count. */
export function summarizePosts<T extends { data: IndexData }>(entries: readonly T[]) {
	const categories = new Map<string, number>();
	const tags = new Map<string, number>();
	const missingWords: T[] = [];
	let posts = 0;
	let taggedPosts = 0;
	let words = 0;
	let earliest = Infinity;
	let latest = 0;
	for (const entry of entries) {
		const { data } = entry;
		if (data.draft) continue;
		posts++;
		const category = data.category?.trim() || "";
		categories.set(category, (categories.get(category) ?? 0) + 1);
		if (data.tags.length) taggedPosts++;
		for (const tag of data.tags) tags.set(tag, (tags.get(tag) ?? 0) + 1);
		if (typeof data.words === "number" && Number.isFinite(data.words)) words += data.words;
		else missingWords.push(entry);
		const published = data.published.getTime();
		earliest = Math.min(earliest, published);
		latest = Math.max(latest, published, data.updated?.getTime() || 0);
	}
	return { posts, taggedPosts, categories, tags, words, missingWords, earliest, latest };
}

export function sortedCounts(counts: ReadonlyMap<string, number>) {
	return Array.from(counts, ([name, count]) => ({ name, count }))
		.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
}

export function postPagePath(page: number): string {
	return page === 1 ? "/" : `/page/${page}/`;
}

export function postPage<T>(posts: readonly T[], pageSize: number, requested = 1) {
	const size = Number.isSafeInteger(pageSize) && pageSize > 0 ? pageSize : 10;
	const lastPage = Math.max(1, Math.ceil(posts.length / size));
	const currentPage = Math.max(1, Math.min(Math.floor(requested) || 1, lastPage));
	const start = (currentPage - 1) * size;
	return { data: posts.slice(start, start + size), currentPage, lastPage };
}
