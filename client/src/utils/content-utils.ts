import { contentTags } from "../../../shared/content-tags";
import { memberContent, parseMemberContent } from "../../../shared/member-content";
import { createRequestCache } from "./request-cache";
import type { NavigationPage } from "./nav-utils";
const contentCache = createRequestCache();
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
import { getCategoryUrl, getPostUrl, url } from "@utils/url-utils";
import type { FriendItem } from "../data/friends";
import { normalizeApiUrl, getAuthKey } from "@/services/api";

export { normalizeApiUrl, getAuthKey };

export function isSameOriginSubrequest(apiUrl: string, request?: Request): boolean {
	if (typeof window !== "undefined" || !request) return false;
	try {
		const reqUrl = new URL(request.url);
		const targetUrl = new URL(apiUrl);
		if (reqUrl.origin === targetUrl.origin) return true;
		return false;
	} catch {
		return false;
	}
}

export function resolveApiBase(request?: Request): string {
	if (import.meta.env.PUBLIC_API_URL) {
		return normalizeApiUrl(import.meta.env.PUBLIC_API_URL);
	}
	if (typeof window !== "undefined" && window.location) {
		if (window.location.port === "4321") {
			return "http://127.0.0.1:11498/api";
		}
		return `${window.location.origin}/api`;
	}
	if (request) {
		try {
			const u = new URL(request.url);
			if (u.hostname === "localhost" || u.hostname === "127.0.0.1" || u.port === "4321") {
				return "http://127.0.0.1:11498/api";
			}
			return `${u.origin}/api`;
		} catch {}
	}
	return "http://127.0.0.1:11498/api";
}

export async function fetchApi(
	endpoint: string,
	request?: Request,
	init?: RequestInit
): Promise<Response | null> {
	const cleanPath = endpoint.startsWith("/") ? endpoint : `/${endpoint}`;

	// 1. Service Binding proxy fallback on Cloudflare Pages
	const serviceBinding = (globalThis as any).__SHIRINE_SERVICE_BINDING__;
	if (serviceBinding && typeof serviceBinding.fetch === "function") {
		try {
			// Keep the page origin, as the browser API proxy does. The Worker
			// uses it to recognize absolute media links copied from this site.
			const origin = request ? new URL(request.url).origin : "https://shirine-internal";
			const targetUrl = `${origin}/api${cleanPath}`;
			const headers = new Headers(init?.headers);
			if (request) {
				// Match the browser proxy's anonymous reaction identity on the same
				// service binding, without sending visitor IPs to an HTTP fallback.
				const ip = request.headers.get("CF-Connecting-IP");
				if (ip) headers.set("CF-Connecting-IP", ip);
				const cookie = request.headers.get("cookie");
				if (cookie && !headers.has("cookie")) headers.set("cookie", cookie);
				const auth = request.headers.get("authorization");
				if (auth && !headers.has("authorization")) headers.set("authorization", auth);
			}
			headers.delete("host");
			const res = await serviceBinding.fetch(targetUrl, {
				...init,
				headers,
				signal: init?.signal || AbortSignal.timeout(3500),
			});
			if (res && res.status < 500) {
				return res;
			}
		} catch {}
	}

	// 2. HTTP proxy forwarding or direct fetch
	const runtimeApi = (globalThis as any).__SHIRINE_RUNTIME_API_URL__;
	const apiBase = runtimeApi || resolveApiBase(request);
	if (!apiBase) return null;

	// In SSR: Never make an outbound HTTP request to oneself inside Cloudflare Pages (deadlock prevention)
	if (isSameOriginSubrequest(apiBase, request)) {
		return null;
	}

	try {
		const baseClean = apiBase.replace(/\/+$/, "");
		const url = `${baseClean}${cleanPath}`;
		const headers = new Headers(init?.headers);
		if (request) {
			const cookie = request.headers.get("cookie");
			if (cookie && !headers.has("cookie")) headers.set("cookie", cookie);
			const auth = request.headers.get("authorization");
			if (auth && !headers.has("authorization")) headers.set("authorization", auth);
		}
		const res = await fetch(url, {
			...init,
			headers,
			signal: init?.signal || AbortSignal.timeout(3500),
		});
		return res;
	} catch {
		return null;
	}
}


export function clearContentCache() { contentCache.clear(); }

type PostEntry = CollectionEntry<"posts">;

function localPostEntries(request?: Request): Promise<PostEntry[]> {
	return contentCache.get(request, "local-post-entries", () =>
		getCollection("posts", ({ data }) => !import.meta.env.PROD || data.draft !== true),
	);
}

export function needsLiveContent(): boolean {
	return Boolean(import.meta.env.PROD && (
		import.meta.env.PUBLIC_API_URL ||
		(globalThis as any).__SHIRINE_RUNTIME_API_URL__ ||
		(globalThis as any).__SHIRINE_SERVICE_BINDING__
	));
}

/** Resolve both URL families against the same publication and permission rules. */
export async function getPostForPage(request: Request, slug: string, route: "slug" | "permalink") {
	const [response, local] = await Promise.all([
		fetchApi(`/posts/slug/${encodeURIComponent(slug)}`, request),
		localPostEntries(request),
	]);
	const payload = response?.ok ? await response.json().catch(() => null) : null;
	const dynamicDetail = payload?.success ? payload.data || payload.post : null;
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

async function fetchPostPages(request: Request | undefined, includeBody: boolean) {
	const results = new Map<number, any>();
	let lastPage = 1;
	for (let page = 1; page <= lastPage; page++) {
		const view = includeBody ? "" : "&view=metadata";
		const response = await fetchApi(`/posts?pageSize=500&page=${page}${view}`, request);
		const data = response?.ok ? await response.json().catch(() => null) : null;
		if (!data?.success || !Array.isArray(data.data)) {
			// Never replace a partial index with an unrelated bundled collection.
			return page === 1 ? null : [...results.values()];
		}
		if (page === 1 && Number.isSafeInteger(data.pagination?.totalPages)) {
			lastPage = data.pagination.totalPages;
		}
		const previousSize = results.size;
		for (const post of data.data) results.set(post.id, post);
		if (results.size === previousSize) break;
	}
	return [...results.values()];
}

async function getRawSortedPostsUncached(request: Request | undefined, includeBody: boolean): Promise<PostEntry[]> {
	const [rows, localPosts] = await Promise.all([
		fetchPostPages(request, includeBody),
		localPostEntries(request),
	]);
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
					image: p.image || local?.data.image || "",
					category: p.category || "",
					tags: contentTags(p.tags),
					pinned: Boolean(p.pinned),
					draft: Boolean(p.draft),
					comment: Boolean(p.commentEnabled ?? true),
					hasMemberContent: Boolean(p.hasMemberContent),
					encrypted: Boolean(p.password || p.permissionType === "password" || p.encrypted || p.requiresPassword),
					password: p.password || undefined,
					passwordHint: p.passwordHint || undefined,
					permissionType: p.permissionType || "public",
					requiredPoints: p.requiredPoints || 0,
					isUnlocked: Boolean(p.isUnlocked),
					requiresPassword: Boolean(p.requiresPassword),
					hideHomeContent: Boolean(p.hideHomeContent),
					isPurchased: Boolean(p.isPurchased),
					isAuthenticated: Boolean(p.isAuthenticated),
					lockReason: p.lockReason || "",
					alias: p.alias,
					permalink: p.permalink,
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
				data: { ...post.data, description: memberContent(post.data.description || "", false) },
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
	const sorted = await getRawSortedPosts(request, !request);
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
export type MomentImage = {
	src: string;
	alt: string;
	/** Responsive list thumbnail; the original src remains the viewer/lightbox source. */
	thumbnailSrc?: string;
	thumbnailSrcset?: string;
};

export type MomentItem = {
	interaction?: import("../../../shared/discussion").Interaction;
	id: string;
	dbId?: number;
	/** ISO 字符串（Date 无法跨岛序列化） */
	published: string;
	/** 正文 HTML（站点统一 markdown 插件链渲染） */
	html: string;
	pinned: boolean;
	location: string;
	/** 心情 Iconify 图标名 */
	mood: string;
	tags: string[];
	images: MomentImage[];
};

/** 渲染器按需创建并缓存（插件加载较重，全构建期只跑一次） */
let momentsRendererPromise: ReturnType<
	typeof siteMarkdownProcessor.createRenderer
> | null = null;

declare const __SHIRINE_MOMENT_PREVIEWS__: Record<string, { width: number; src: string }[]>;
const momentPreviews = typeof __SHIRINE_MOMENT_PREVIEWS__ === "undefined" ? {} : __SHIRINE_MOMENT_PREVIEWS__;

function withMomentThumbnails(image: string | MomentImage): MomentImage {
	const item = typeof image === "string" ? { src: image, alt: "" } : image;
	const src = item?.src || "";
	const resolvedSrc = src.startsWith("/") ? url(src) : src;
	const previews = Object.hasOwn(momentPreviews, src) ? momentPreviews[src] : undefined;
	const thumb = item?.thumbnailSrc || previews?.[0]?.src || src;

	return {
		alt: item?.alt ?? "",
		src: resolvedSrc,
		thumbnailSrc: thumb.startsWith("/") ? url(thumb) : thumb,
		thumbnailSrcset: item?.thumbnailSrc ? undefined :
			previews?.map(({ src, width }) => `${url(src)} ${width}w`).join(", "),
	};
}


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

export function getSortedMoments(request?: Request): Promise<MomentItem[]> {
	return contentCache.get(request, "getSortedMoments", () => getSortedMomentsUncached(request));
}

async function getSortedMomentsUncached(request?: Request): Promise<MomentItem[]> {

	const promise = (async () => {
		let apiMoments: MomentItem[] = [];
		let apiConnected = false;
		try {
			const res = await fetchApi("/moments", request);
			if (res && res.ok) {
				const json = await res.json();
				if (json.success && Array.isArray(json.data)) {
					apiConnected = true;
					apiMoments = json.data.map((m: any) => ({
						dbId: Number(m.id),
						interaction: m.interaction,
						id: String(m.id),
						published: new Date(m.createdAt).toISOString(),
						html: renderDynamicMarkdown(m.content || ""),
						pinned: Boolean(m.pinned),
						location: m.location || "",
						mood: m.mood || "",
						tags: contentTags(m.tags),
						images: Array.isArray(m.images) ? m.images.map(withMomentThumbnails) : [],
					}));
				}
			}
		} catch {}

		let momentsToUse: MomentItem[] = [];
		if (apiConnected) {
			momentsToUse = apiMoments;
		} else {
			if (needsLiveContent()) return [];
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

		return sorted;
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
		const res = await fetchApi("/friends", request);
		if (res && res.ok) {
			const json = await res.json();
			const list = json.data || json.friends || [];
			if (Array.isArray(list)) {
				apiConnected = true;
				allFriends = list.map((f: any) => ({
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


export function getDynamicAlbums(request?: Request): Promise<any[]> {
	return contentCache.get(request, "getDynamicAlbums", () => getDynamicAlbumsUncached(request));
}

async function getDynamicAlbumsUncached(request?: Request): Promise<any[]> {

	let dynamicAlbums: any[] = [];
	let apiConnected = false;

	try {
		const res = await fetchApi("/albums", request);
		if (res && res.ok) {
			const json = await res.json();
			if (json.success && Array.isArray(json.data)) {
				apiConnected = true;
				// Admin API responses include drafts and unlisted albums for editing.
				dynamicAlbums = json.data.filter((a: any) => !a.hidden && !a.draft).map((a: any) => ({
					id: a.slug || String(a.id),
					dbId: a.id,
					slug: a.slug || null,
					hidden: Boolean(a.hidden),
					title: a.title,
					description: a.description || "",
					cover: a.cover || "",
					count: a.photoCount ?? 0,
					photoCount: a.photoCount ?? 0,
					draft: Boolean(a.draft),
					permissionType: a.permissionType || "public",
					requiredPoints: a.requiredPoints || 0,
					isUnlocked: Boolean(a.isUnlocked),
					isPurchased: Boolean(a.isPurchased),
					protected: a.permissionType !== "public" || Boolean(a.requiresPassword),
					requiresPassword: Boolean(a.requiresPassword),
					passwordHint: a.passwordHint || undefined,
					tags: Array.isArray(a.tags) ? a.tags : [],
					layout: a.layout || "masonry",
					columns: a.columns || 3,
					date: a.date || (a.createdAt ? new Date(a.createdAt).toISOString().slice(0, 10) : ""),
				}));
			}
		}
	} catch {}

	let localAlbums: any[] = [];
	if (!apiConnected) {
		if (needsLiveContent()) return [];
		try {
			const { scanVisibleAlbums, toAlbumIndexItem } = await import("./album-scanner");
			localAlbums = scanVisibleAlbums().map(toAlbumIndexItem);
		} catch {}
	}

	const result = apiConnected ? dynamicAlbums : localAlbums;

	return result;
}



// Shared by the layout and feature pages, always scoped to this SSR request.
export function getRawSiteConfigData(request?: Request): Promise<any> {
	return contentCache.get(request, "getRawSiteConfigData", () => getRawSiteConfigDataUncached(request));
}

async function getRawSiteConfigDataUncached(request?: Request): Promise<any> {
	try {
		const res = await fetchApi("/config/site", request);
		if (res && res.ok) {
			const json = await res.json();
			return json.success === false ? null : json.data || json.config || json.site || null;
		}
	} catch {}
	return null;
}

export async function getDynamicCompass(request?: Request): Promise<any[]> {
  const cfg = await getRawSiteConfigData(request);
  if (Array.isArray(cfg?.compass)) return cfg.compass;
  const { compassData } = await import("../data/compass");
  return compassData;
}

export async function getDynamicAnime(request?: Request): Promise<any[]> {
  const cfg = await getRawSiteConfigData(request);
  if (Array.isArray(cfg?.anime)) return cfg.anime;
  const { getAnimeList } = await import("./anime-data");
  return getAnimeList();
}

export async function getDynamicProjects(request?: Request): Promise<any[]> {
	const siteCfg = await getRawSiteConfigData(request);
	if (siteCfg && Array.isArray(siteCfg.projects)) {
		return siteCfg.projects;
	}
	const { projectsData } = await import("../data/projects");
	return projectsData;
}

export async function getDynamicDevices(request?: Request): Promise<any[]> {
	const siteCfg = await getRawSiteConfigData(request);
	if (siteCfg && Array.isArray(siteCfg.devices)) {
		return siteCfg.devices;
	}
	const { devicesData } = await import("../data/devices");
	return devicesData;
}

export async function getDynamicSkills(request?: Request): Promise<any[]> {
	const siteCfg = await getRawSiteConfigData(request);
	if (siteCfg && Array.isArray(siteCfg.skills)) {
		return siteCfg.skills;
	}
	const { skillsData } = await import("../data/skills");
	return skillsData;
}

export async function getDynamicTimeline(request?: Request): Promise<any[]> {
	const siteCfg = await getRawSiteConfigData(request);
	if (siteCfg && Array.isArray(siteCfg.timeline)) {
		return siteCfg.timeline;
	}
	const { timelineData } = await import("../data/timeline");
	return timelineData;
}

export async function getDynamicFriendApplyInfo(request?: Request): Promise<{
	name: string;
	url: string;
	avatar: string;
	desc: string;
}> {
	const defaultInfo = {
		name: "Shirine",
		url: "https://github.com/yiran168/Shirine",
		avatar: "/assets/images/demo-avatar.webp",
		desc: "The rain remembers what the sky forgot to say.",
	};
	const siteCfg = await getRawSiteConfigData(request);
	if (siteCfg && siteCfg.friendApplyInfo && typeof siteCfg.friendApplyInfo === "object") {
		return {
			name: siteCfg.friendApplyInfo.name || defaultInfo.name,
			url: siteCfg.friendApplyInfo.url || defaultInfo.url,
			avatar: siteCfg.friendApplyInfo.avatar || defaultInfo.avatar,
			desc: siteCfg.friendApplyInfo.desc || defaultInfo.desc,
		};
	}
	if (siteCfg) {
		return {
			name: siteCfg.title || siteCfg.name || defaultInfo.name,
			url: (typeof siteCfg.site === "string" ? siteCfg.site : siteCfg.site?.site)
				|| (request ? new URL(request.url).origin : defaultInfo.url),
			avatar: siteCfg.avatar || siteCfg.profile?.avatar || defaultInfo.avatar,
			desc: siteCfg.bio || siteCfg.profile?.bio || siteCfg.subtitle || defaultInfo.desc,
		};
	}
	return defaultInfo;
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
