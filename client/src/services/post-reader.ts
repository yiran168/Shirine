import { type CollectionEntry, getCollection } from "astro:content";
import type { PostDetailDto, PostDirectoryDto, PostListDto } from "../types/dto";
import { contentTags } from "../../../shared/content-tags";
import { maxCardRange, type CardRange } from "../../../shared/post-listing";
import { postListConfig } from "@/config/postListConfig";
import { memberContent, parseMemberContent } from "../../../shared/member-content";
import { permalinkConfig } from "@/config/permalinkConfig";
import I18nKey from "@i18n/i18nKey";
import { i18n } from "@i18n/translation";
import { comparePublicationEntries, validatePublicationMetadata } from "@utils/content-date";
import { collectWindows } from "@utils/content-window";
import { canShowCover } from "@utils/cover-visibility";
import { generatePermalinkSlug, removeFileExtension } from "@utils/permalink-utils";
import { createRequestCache } from "@utils/request-cache";
import { postPage, sortedCounts, summarizePosts } from "@utils/post-index";
import { getCategoryUrl, getPostUrl } from "@utils/url-utils";
import { cardPage, isPartialVisit } from "./render-plan";
import { fetchApi, needsLiveContent } from "./ssr-api";

const contentCache = createRequestCache();
type PostEntry = CollectionEntry<"posts">;

function localPostEntries(request?: Request): Promise<PostEntry[]> {
	return contentCache.get(request, "local-post-entries", () =>
		getCollection("posts", ({ data }) => !import.meta.env.PROD || data.draft !== true),
	);
}

/** Resolve both URL families against the same publication and permission rules. */
export async function getPostForPage(request: Request, slug: string, route: "slug" | "permalink") {
	const [response, local] = await Promise.all([
		fetchApi(`/posts/slug/${encodeURIComponent(slug)}`, request),
		localPostEntries(request),
	]);
	const payload = response?.ok ? await response.json().catch(() => null) : null;
	const dynamicDetail: PostDetailDto | null = payload?.success ? payload.data || payload.post || null : null;
	// Deleted, unpublished or unavailable dynamic posts must not fall back to
	// a static copy at the same URL in a deployed database-backed site.
	if (!dynamicDetail && (needsLiveContent() || response?.status === 404 && import.meta.env.PROD)) return null;

	const localEntry = local.find(cand => {
		if (cand.id === slug || removeFileExtension(cand.id) === slug) return true;
		let alias = cand.data.alias?.replace(/^\/+|\/+$/g, "");
		if (route === "slug") alias = alias?.replace(/^posts\//, "");
		if (alias === slug) return true;
		if (route === "permalink") {
			const custom = cand.data.permalink?.replace(/^\/+|\/+$/g, "");
			return custom === slug || (permalinkConfig.enable && generatePermalinkSlug(cand) === slug);
		}
		return false;
	});
	if (!dynamicDetail && !localEntry) return null;
	return { slug, dynamicDetail, localEntry, redirect: payload?.redirected && dynamicDetail?.slug && dynamicDetail.slug !== slug
		? "/posts/" + encodeURIComponent(dynamicDetail.slug) + "/" : null };
}

type DirectoryEntry = {
	id: string;
	filePath?: string;
	data: Pick<PostEntry["data"], "title" | "published" | "publishedAt" | "updated" | "pinned" |
		"tags" | "category" | "alias" | "permalink" | "draft"> & { dbId?: number; words?: number };
};
export type PostForList = { slug: string; data: PostEntry["data"]; url: string };
export type PostLink = { slug: string; data: DirectoryEntry["data"]; url: string };

type PostView = "cards" | "directory" | "body";
async function postWindow(request: Request | undefined, view: PostView, offset: number, page = 1, range?: CardRange) {
	// Old Workers ignore projection and still understand metadata + public.
	let fields = view === "body" ? "" : "&view=metadata";
	if (view === "directory") fields += "&projection=directory";
	if (range) fields += `&projection=cards&cardStart=${range.start}&cardSize=${range.size}`;
	if ((range || view === "directory") && request && isPartialVisit(request)) fields += "&words=0";
	const response = await fetchApi(`/posts?pageSize=500&page=${page}${fields}&public=1&window=1&offset=${offset}`,
		view === "cards" ? request : undefined);
	return response?.ok ? response.json().catch(() => null) : null;
}

async function loadPosts(request: Request | undefined, view: "cards" | "directory", range?: CardRange) {
	const cards = new Map<number, PostListDto>();
	const [result, local] = await Promise.all([
		collectWindows(async (offset, page) => {
			const payload = await postWindow(request, view, offset, page, range);
			// Small sites and older Workers send a flat set of complete cards.
			if (range && payload?.success) {
				const items = payload.cards ?? payload.data;
				if (Array.isArray(items)) {
					for (const row of items) {
						if (row && !row.draft && typeof row.isUnlocked === "boolean") cards.set(row.id, row);
					}
				}
			}
			return payload;
		}, 18),
		localPostEntries(request),
	]);
	return { rows: result?.data.filter(row => !row.draft) ?? null, local, cards };
}

async function allCards(request?: Request) {
	const { rows, local } = await loadPosts(request, "cards");
	return postEntries(rows, local, false);
}

function directoryEntries(rows: PostDirectoryDto[], local: PostEntry[]) {
	const byId = localBySlug(local);
	const entries = rows.map(row => directoryEntry(row, byId.get(row.slug)));
	for (const post of entries) validatePublicationMetadata(post);
	return entries.sort(comparePublicationEntries);
}

/** Sidebar counts and links cover the entire index. Only the visible cards
 * may receive the visitor's permissions, descriptions and signed covers. */
function listing(request: Request) {
	return contentCache.get(request, "post-listing", async () => {
		const { number, size } = cardPage(request, postListConfig.pageSize) ?? { number: 1, size: 10 };
		const fromFull = (entries: PostEntry[]) => ({ entries, page: postPage(entries, size, number) });
		if (size > maxCardRange) return fromFull(await allCards(request));
		// An unbounded page number only needs the index to redirect to the last page.
		const start = Math.min(999_999_999, (number - 1) * size);
		const { rows, local, cards } = await loadPosts(request, "cards", { start, size });
		if (!rows) return fromFull(postEntries(null, local, false));
		const entries = directoryEntries(rows, local);
		const { data, currentPage, lastPage } = postPage(entries, size, number);
		const visible: PostListDto[] = [];
		if (number === currentPage) {
			for (const entry of data) {
				const card = cards.get(entry.data.dbId);
				// A timestamp tie across byte windows or a concurrent edit can
				// change the page. Never attach a grant by position or use a
				// directory row as if it were an unlocked card.
				if (!card || card.slug !== entry.id) return fromFull(await allCards(request));
				visible.push(card);
			}
		}
		return { entries, page: { data: postEntries(visible, local, false), currentPage, lastPage } };
	});
}

export async function getPostCardPage(request: Request) {
	return (await listing(request)).page;
}

export async function getPostMetadata(request: Request): Promise<readonly (PostEntry | DirectoryEntry)[]> {
	if (cardPage(request, postListConfig.pageSize)) return (await listing(request)).entries;
	return contentCache.get(request, "post-directory", async () => {
		const { rows, local } = await loadPosts(request, "directory");
		return rows ? directoryEntries(rows, local) : postEntries(null, local, false);
	});
}

function localBySlug(localPosts: PostEntry[]) {
	const byId = new Map(localPosts.map(entry => [entry.id, entry]));
	for (const local of localPosts) {
		for (const key of [removeFileExtension(local.id), local.id.split("/").pop()]) {
			if (key && !byId.has(key)) byId.set(key, local);
		}
	}
	return byId;
}

function directoryEntry(row: PostDirectoryDto, local?: PostEntry) {
	return {
		id: row.slug || String(row.id),
		filePath: local?.filePath,
		data: {
			dbId: row.id, title: row.title, published: new Date(row.createdAt),
			updated: row.updatedAt ? new Date(row.updatedAt) : undefined,
			category: typeof row.category === "string" ? row.category.trim() : "", tags: contentTags(row.tags),
			pinned: Boolean(row.pinned), draft: false, words: row.words ?? 0,
			alias: row.alias ?? undefined, permalink: row.permalink ?? undefined,
		},
	} satisfies DirectoryEntry;
}

/** Public exports read just one window at a time and never forward cookies. */
export async function exportPosts(url:URL) {
	const cursor=url.searchParams.get("offset") ?? "0";
	if (!/^\d{1,9}$/.test(cursor)) return null;
	const offset=Number(cursor);
	const [result,local]=await Promise.all([postWindow(undefined, "body", offset),localPostEntries()]);
	if (!result?.success || !Array.isArray(result.data)) {
		if (needsLiveContent() || offset) return null;
		return {posts:postEntries(null,local,true),next:null};
	}
	const rows=result.data.filter((item: PostListDto)=>!item.draft);
	const nextOffset=result.nextOffset;
	const next=Number.isSafeInteger(nextOffset) && nextOffset>offset
		? new URL(url.pathname+"?offset="+nextOffset,url).href : null;
	return {posts:postEntries(rows,local,true),next};
}

function postEntries(rows: PostListDto[] | null, localPosts: PostEntry[], includeBody: boolean): PostEntry[] {
	let posts: PostEntry[];
	if (rows) {
		const byId = localBySlug(localPosts);
		posts = rows.map(p => {
			const local = byId.get(p.slug);
			const entry = directoryEntry(p, local);
			const visible = canShowCover(p);
			// A missing or locked body is deliberate. Do not substitute compiled
			// local HTML or an excerpt from a different revision of this post.
			return {
				...entry,
				body: includeBody && p.isUnlocked ? memberContent(p.content || "", false) : "",
				collection: "posts" as const,
				data: {
					...entry.data,
					words: p.words ?? (p.content ? p.content.replace(/\s+/g, "").length : 0),
					lang: p.lang || local?.data.lang || "",
					description: memberContent(p.description || p.excerpt || "", false),
					image: visible ? (p.image ?? local?.data.image ?? "") : "",
					coverFocus: visible ? p.coverFocus || "" : "",
					comment: Boolean(p.commentEnabled ?? true),
					hasMemberContent: Boolean(p.hasMemberContent),
					encrypted: Boolean(p.password || p.permissionType === "password" || p.encrypted || p.requiresPassword),
					password: p.password || undefined,
					passwordHint: p.passwordHint || "",
					permissionType: p.permissionType || "public",
					requiredPoints: p.requiredPoints || 0,
					isUnlocked: Boolean(p.isUnlocked),
					requiresPassword: Boolean(p.requiresPassword),
					hideHomeContent: Boolean(p.hideHomeContent),
					isPurchased: Boolean(p.isPurchased),
					isAuthenticated: Boolean(p.isAuthenticated),
					lockReason: p.lockReason || "",
					prevTitle: "",
					prevSlug: "",
					nextTitle: "",
					nextSlug: "",
				},
			};
		});
	} else {
		if (needsLiveContent()) return [];
		// Collection entries can be shared across SSR requests. Do not mutate
		// them or keep precompiled excerpts containing private fragments.
		posts = localPosts.map(post => {
			const parsed = parseMemberContent(post.body || "", false);
			const entry = {
				...post,
				data: { ...post.data, tags: contentTags(post.data.tags), category: post.data.category?.trim() || "",
					image: canShowCover(post.data) ? post.data.image : "", description: memberContent(post.data.description || "", false) },
				body: parsed.content,
			};
			if (parsed.hasMemberContent) {
				delete entry.rendered;
				if ("deferredRender" in entry) delete entry.deferredRender;
			}
			return entry;
		});
	}
	for (const post of posts) validatePublicationMetadata(post);
	return posts.sort(comparePublicationEntries);
}

function postLink<T extends DirectoryEntry>(post: T): { slug: string; data: T["data"]; url: string } {
	return { slug: post.id, data: post.data, url: getPostUrl(post) };
}

export function getPostLinks(request: Request): Promise<PostLink[]> {
	return contentCache.get(request, "post-links", async () => {
		const entries = await getPostMetadata(request);
		return entries.map(postLink);
	});
}

/** Sitemap and text exports use anonymous access flags to exclude gated
 * pages. They must never consume a directory with no access decision. */
export async function publicPostList(): Promise<PostForList[]> {
	return (await allCards()).map(postLink);
}

export function getPostSummary(request: Request) {
	return contentCache.get(request, "post-summary", async () => summarizePosts(await getPostMetadata(request)));
}

export function getTagList(request: Request) {
	return contentCache.get(request, "tag-list", async () => sortedCounts((await getPostSummary(request)).tags));
}

export function getCategoryList(request: Request) {
	return contentCache.get(request, "category-list", async () => {
		const { categories } = await getPostSummary(request);
		const entries = Array.from(categories, ([category, count]) => ({
			name: category || i18n(I18nKey.uncategorized), count, url: getCategoryUrl(category),
		}));
		return entries.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
	});
}
