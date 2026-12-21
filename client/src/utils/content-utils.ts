import type { AlbumIndexDto, PostDetailDto, PostListDto } from "../types/dto";
import type { AlbumIndexItem } from "../types/album";
import { albumCover, canShowCover } from "./cover-visibility";
import { collectWindows } from "./content-window";
import { momentItem, withMomentThumbnails, type MomentItem, type MomentFilters } from "./moment-data";
export type { MomentImage, MomentItem } from "./moment-data";
import { contentTags } from "../../../shared/content-tags";
import { memberContent, parseMemberContent } from "../../../shared/member-content";
import { createRequestCache } from "./request-cache";
import type { NavigationPage } from "./nav-utils";
import { type CollectionEntry, getCollection } from "astro:content";
import I18nKey from "@i18n/i18nKey";
import { i18n } from "@i18n/translation";
import {
	comparePublicationEntries,
	validatePublicationMetadata,
} from "@utils/content-date";
import { siteMarkdownProcessor } from "@utils/markdown-processor";
import { renderDynamicMarkdown } from "@utils/dynamic-markdown";
import { generatePermalinkSlug, removeFileExtension } from "@utils/permalink-utils";
import { permalinkConfig } from "@/config/permalinkConfig";
import { getCategoryUrl, getPostUrl } from "@utils/url-utils";
import type { FriendItem } from "../data/friends";
import { fetchApi, needsLiveContent } from "../services/ssr-api";

const contentCache = createRequestCache();
export function clearContentCache() { contentCache.clear(); }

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
	return { slug, dynamicDetail, localEntry };
}

// Page, archive, sidebar and recommendations share one metadata fetch per
// request. Public feeds and text exports request full anonymous bodies.
function getRawSortedPosts(request?: Request, includeBody = false): Promise<PostEntry[]> {
	const key = includeBody ? "post-bodies" : "post-metadata";
	return contentCache.get(request, key, () => getRawSortedPostsUncached(request, includeBody));
}

/** Site counters don't need bodies, adjacent article links or URL calculations. */
export function getPostMetadata(request: Request): Promise<readonly PostEntry[]> {
	return getRawSortedPosts(request);
}

async function postWindow(request: Request | undefined, includeBody: boolean, offset: number, page=1) {
	const view = includeBody ? "" : "&view=metadata";
	const response = await fetchApi(`/posts?pageSize=500&page=${page}${view}&public=1&window=1&offset=${offset}`, request);
	return response?.ok ? response.json().catch(() => null) : null;
}

async function getRawSortedPostsUncached(request: Request | undefined, includeBody: boolean): Promise<PostEntry[]> {
	// Older Workers use page numbers until the API rollout finishes.
	const [result, localPosts] = await Promise.all([
		collectWindows((offset,page)=>postWindow(request,includeBody,offset,page),18),
		localPostEntries(request),
	]);
	return postEntries(result?.data.filter(row=>!row.draft) ?? null,localPosts,includeBody);
}

/** Public exports read just one window at a time and never forward cookies. */
export async function exportPosts(url:URL) {
	const cursor=url.searchParams.get("offset") ?? "0";
	if (!/^\d{1,9}$/.test(cursor)) return null;
	const offset=Number(cursor);
	const [result,local]=await Promise.all([postWindow(undefined,true,offset),localPostEntries()]);
	if (!result?.success || !Array.isArray(result.data)) {
		if (needsLiveContent() || offset) return null;
		return {posts:postEntries(null,local,true),next:null};
	}
	const rows=result.data.filter((item:any)=>!item.draft);
	const nextOffset=result.nextOffset;
	const next=Number.isSafeInteger(nextOffset) && nextOffset>offset
		? new URL(url.pathname+"?offset="+nextOffset,url).href : null;
	return {posts:postEntries(rows,local,true),next};
}

function postEntries(rows: PostListDto[] | null, localPosts: PostEntry[], includeBody: boolean): PostEntry[] {
	let posts: PostEntry[];
	if (rows) {
		const byId = new Map(localPosts.map(entry => [entry.id, entry]));
		for (const local of localPosts) {
			for (const key of [removeFileExtension(local.id), local.id.split("/").pop()]) {
				if (key && !byId.has(key)) byId.set(key, local);
			}
		}
		posts = rows.map(p => {
			const local = byId.get(p.slug);
			// A missing or locked body is deliberate. Do not substitute compiled
			// local HTML or an excerpt from a different revision of this post.
			return {
				filePath: local?.filePath,
				id: p.slug || String(p.id),
				body: includeBody && p.isUnlocked ? memberContent(p.content || "", false) : "",
				collection: "posts" as const,
				data: {
					dbId: p.id,
					words: p.words ?? (p.content ? p.content.replace(/\s+/g, "").length : 0),
					title: p.title,
					lang: p.lang || local?.data.lang || "",
					published: new Date(p.createdAt),
					updated: p.updatedAt ? new Date(p.updatedAt) : undefined,
					description: memberContent(p.description || p.excerpt || "", false),
					image: canShowCover(p) ? (p.image ?? local?.data.image ?? "") : "",
					coverFocus: canShowCover(p) ? p.coverFocus || "" : "",
					category: p.category || "",
					tags: contentTags(p.tags),
					pinned: Boolean(p.pinned),
					draft: Boolean(p.draft),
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
					alias: p.alias ?? undefined,
					permalink: p.permalink ?? undefined,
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
				data: { ...post.data, image: canShowCover(post.data) ? post.data.image : "", description: memberContent(post.data.description || "", false) },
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

export function getSortedPosts(request?: Request): Promise<CollectionEntry<"posts">[]> {
	return contentCache.get(request, "linked-posts", () => linkSortedPosts(request));
}

async function linkSortedPosts(request?: Request): Promise<PostEntry[]> {
	const sorted = await getRawSortedPosts(request);
	if (sorted.length < 2) return sorted;
	const urls = sorted.map(getPostUrl);

	for (let i = 1; i < sorted.length; i++) {
		sorted[i].data.nextSlug = sorted[i - 1].id;
		sorted[i].data.nextTitle = sorted[i - 1].data.title;
		sorted[i].data.nextUrl = urls[i - 1];
	}
	for (let i = 0; i < sorted.length - 1; i++) {
		sorted[i].data.prevSlug = sorted[i + 1].id;
		sorted[i].data.prevTitle = sorted[i + 1].data.title;
		sorted[i].data.prevUrl = urls[i + 1];
	}

	return sorted;
}

export type PostForList = {
	slug: string;
	data: CollectionEntry<"posts">["data"];
	url?: string;
};

export function getSortedPostsList(request?: Request): Promise<PostForList[]> {
	return contentCache.get(request, "posts-list", () => buildPostsList(request));
}

async function buildPostsList(request?: Request): Promise<PostForList[]> {
	const sortedFullPosts = await getRawSortedPosts(request);

	// delete post.body, attach pre-calculated URL
	const sortedPostsList: PostForList[] = sortedFullPosts.map((post) => ({
		slug: post.id,
		data: post.data,
		url: getPostUrl(post),
	}));

	return sortedPostsList;
}

export type Tag = {
	name: string;
	count: number;
};

export function getTagList(request?: Request): Promise<Tag[]> {
	return contentCache.get(request, "tag-list", () => buildTagList(request));
}

async function buildTagList(request?: Request): Promise<Tag[]> {
	const allBlogPosts = await getRawSortedPosts(request);

	const countMap: Record<string, number> = Object.create(null);
	allBlogPosts.forEach((post: { data: { tags: string[] } }) => {
		(post.data.tags || []).forEach((tag: string) => {
			if (!countMap[tag]) countMap[tag] = 0;
			countMap[tag]++;
		});
	});

	// sort tags
	const keys: string[] = Object.keys(countMap).sort((a, b) => {
		return a.toLowerCase().localeCompare(b.toLowerCase());
	});

	return keys.map((key) => ({ name: key, count: countMap[key] }));
}

export type Category = {
	name: string;
	count: number;
	url: string;
};

export function getCategoryList(request?: Request): Promise<Category[]> {
	return contentCache.get(request, "category-list", () => buildCategoryList(request));
}

async function buildCategoryList(request?: Request): Promise<Category[]> {
	const allBlogPosts = await getRawSortedPosts(request);
	const count: Record<string, number> = Object.create(null);
	allBlogPosts.forEach((post: { data: { category: string | null } }) => {
		if (!post.data.category) {
			const ucKey = i18n(I18nKey.uncategorized);
			count[ucKey] = count[ucKey] ? count[ucKey] + 1 : 1;
			return;
		}

		const categoryName =
			typeof post.data.category === "string"
				? post.data.category.trim()
				: String(post.data.category).trim();

		count[categoryName] = count[categoryName] ? count[categoryName] + 1 : 1;
	});

	const lst = Object.keys(count).sort((a, b) => {
		return a.toLowerCase().localeCompare(b.toLowerCase());
	});

	const ret: Category[] = [];
	for (const c of lst) {
		ret.push({
			name: c,
			count: count[c],
			url: getCategoryUrl(c),
		});
	}
	return ret;
}

// // Moments (动态)：构建期渲染为序列化条目，供页面以 props 传给 Svelte 岛
/** 渲染器按需创建并缓存（插件加载较重，全构建期只跑一次） */
let momentsRendererPromise: ReturnType<
	typeof siteMarkdownProcessor.createRenderer
> | null = null;

export function getPublishedMomentCount(request: Request): Promise<number> {
	return contentCache.get(request, "published-moment-count", async () => {
		const response = await fetchApi("/moments?view=count", request);
		const payload = response?.ok ? await response.json().catch(() => null) : null;
		if (payload?.success && Number.isSafeInteger(payload.total)) return payload.total;
		// Compatibility while the API and the Pages deployment roll out separately.
		if (Array.isArray(payload?.data)) return payload.data.filter((m: any) => !m.draft).length;
		if (needsLiveContent()) return 0;
		return (await getCollection("moments", ({ data }) => !data.draft)).length;
	});
}

export function getSortedMoments(request?: Request) {
	return contentCache.get(request, "getSortedMoments", () => getSortedMomentsUncached(request));
}

async function getSortedMomentsUncached(request?: Request) {
	const promise = (async () => {
		let apiMoments: MomentItem[] = [];
		let apiConnected = false;
		let nextOffset: number | null = null;
		let filters: MomentFilters | undefined;
		try {
			const res = await fetchApi("/moments?initial=1&public=1", request);
			const json = res?.ok ? await res.json() : null;
			if (json?.success && Array.isArray(json.data)) {
				apiMoments = json.data.filter((m:any)=>!m.draft).map((m:any)=>momentItem(m,renderDynamicMarkdown));
				nextOffset = json.nextOffset ?? null;
				if (Array.isArray(json.filters?.categories) && Array.isArray(json.filters.tags)) filters = json.filters;
				apiConnected = true;
			}
		} catch {}

		let momentsToUse: MomentItem[] = [];
		if (apiConnected) {
			momentsToUse = apiMoments;
		} else {
			if (needsLiveContent()) return {moments:[],nextOffset:0,filters:undefined};
			let entries: CollectionEntry<"moments">[] = [];
			try {
				entries = await getCollection("moments", ({ data }) => {
					return import.meta.env.PROD ? data.draft !== true : true;
				});
			} catch {}

			momentsRendererPromise ??= siteMarkdownProcessor.createRenderer({});
			const renderer = await momentsRendererPromise;

			momentsToUse = await Promise.all(
				entries.map(async (entry) => {
					const { code } = await renderer.render(entry.body ?? "", {
						frontmatter: entry.data as unknown as Record<string, unknown>,
					});
					return {
						id: entry.id,
						published: new Date(entry.data.published).toISOString(),
						html: code,
						pinned: entry.data.pinned,
						location: entry.data.location,
						mood: entry.data.mood,
						tags: contentTags(entry.data.tags),
						images: entry.data.images.map(withMomentThumbnails),
					} satisfies MomentItem;
				}),
			);
		}

		const sorted = momentsToUse.sort((a, b) => {
			if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
			return new Date(b.published).getTime() - new Date(a.published).getTime();
		});

		return {moments:sorted,nextOffset,filters};
	})();

	return await promise;
}


export function getDynamicFriends(request?: Request): Promise<FriendItem[]> {
	return contentCache.get(request, "getDynamicFriends", () => getDynamicFriendsUncached(request));
}

async function getDynamicFriendsUncached(request?: Request): Promise<FriendItem[]> {

	let allFriends: FriendItem[] = [];
	let apiConnected = false;

	try {
		const res = await fetchApi("/friends?view=public", request);
		if (res && res.ok) {
			const json = await res.json();
			const list = json.data || json.friends || [];
			if (Array.isArray(list)) {
				apiConnected = true;
				allFriends = list.filter((f: any) => f.accepted === 1 || f.status === "approved").map((f: any) => ({
					id: f.id,
					title: f.name,
					imgurl: f.avatar,
					desc: f.desc || "",
					siteurl: f.url,
					tags: Array.isArray(f.tags) ? f.tags : ["Friend"],
				}));
			}
		}
	} catch {}

	if (!apiConnected) {
		try {
			const { getFriendsList } = await import("../data/friends");
			allFriends = [...getFriendsList()];
		} catch {
			allFriends = [];
		}
	}

	return allFriends;
}


export function getDynamicAlbums(request?: Request): Promise<AlbumIndexItem[]> {
	return contentCache.get(request, "getDynamicAlbums", () => getDynamicAlbumsUncached(request));
}

async function getDynamicAlbumsUncached(request?: Request): Promise<AlbumIndexItem[]> {

	try {
		const json = await collectWindows(async offset=>{
			const res = await fetchApi("/albums?public=1&offset="+offset, request);
			return res?.ok ? res.json() : null;
		}, 18);
		if (json?.success && Array.isArray(json.data)) {
			// Never pass the original API object into an island. A previous API
			// version may include a locked cover or an administrative field.
			const albums: AlbumIndexDto[] = json.data;
			return albums.filter(a => !a.hidden && !a.draft).map(a => ({
				id: a.slug || String(a.id),
				dbId: a.id,
				slug: a.slug || null,
				hidden: false,
				title: a.title,
				description: a.description || "",
				...albumCover(a),
				location: "",
				photoCount: a.photoCount ?? a.count ?? 0,
				permissionType: a.permissionType || "public",
				requiredPoints: a.requiredPoints || 0,
				isUnlocked: canShowCover(a),
				isPurchased: Boolean(a.isPurchased),
				protected: Boolean(a.protected || a.requiresPassword || (a.permissionType && a.permissionType !== "public") || !canShowCover(a)),
				requiresPassword: Boolean(a.requiresPassword),
				passwordHint: a.passwordHint || undefined,
				tags: Array.isArray(a.tags) ? a.tags : [],
				layout: a.layout === "grid" ? "grid" : "masonry",
				columns: a.columns === 2 || a.columns === 4 ? a.columns : 3,
				date: a.date || String(a.createdAt || "").slice(0, 10),
			}));
		}
	} catch { /* Fallback is only available for a local content build. */ }

	if (needsLiveContent()) return [];
	try {
		const { scanVisibleAlbums, toAlbumIndexItem } = await import("./album-scanner");
		return scanVisibleAlbums().map(toAlbumIndexItem);
	} catch {
		return [];
	}
}


export function getNavigationPages(request?: Request): Promise<NavigationPage[]> {
	return contentCache.get(request, "navigation-pages", () => fetchNavigationPages(request));
}

async function fetchNavigationPages(request?: Request): Promise<NavigationPage[]> {
	try {
		const response = await fetchApi("/pages?view=navigation", request);
		if (!response?.ok) return [];
		const json = await response.json();
		if (!json.success || !Array.isArray(json.data)) return [];
		// Older APIs can return full pages during a rolling deploy. Never hydrate bodies or drafts.
		return json.data
			.filter((p: any) => typeof p?.slug === "string" && p.slug && typeof p.title === "string" && !p.draft && p.status !== "draft")
			.map(({ slug, title, icon }: NavigationPage) => ({ slug, title, icon }));
	} catch {
		return [];
	}
}
