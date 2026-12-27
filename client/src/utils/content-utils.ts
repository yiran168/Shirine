import type { AlbumIndexDto } from "../types/dto";
import type { AlbumIndexItem } from "../types/album";
import { albumCover, canShowCover } from "./cover-visibility";
import { collectWindows } from "./content-window";
import { momentItem, withMomentThumbnails, type MomentItem, type MomentFilters } from "./moment-data";
export type { MomentImage, MomentItem } from "./moment-data";
import { contentTags } from "../../../shared/content-tags";
import { createRequestCache } from "./request-cache";
import { readerMomentCount } from "../services/reader-api";
export { readerNavigation as getNavigationPages } from "../services/reader-api";
import { type CollectionEntry, getCollection } from "astro:content";
import { siteMarkdownProcessor } from "@utils/markdown-processor";
import { renderDynamicMarkdown } from "@utils/dynamic-markdown";
import type { FriendItem } from "../data/friends";
import { fetchApi, needsLiveContent } from "../services/ssr-api";

const contentCache = createRequestCache();

// // Moments (动态)：构建期渲染为序列化条目，供页面以 props 传给 Svelte 岛
/** 渲染器按需创建并缓存（插件加载较重，全构建期只跑一次） */
let momentsRendererPromise: ReturnType<
	typeof siteMarkdownProcessor.createRenderer
> | null = null;

export function getPublishedMomentCount(request: Request): Promise<number> {
	return contentCache.get(request, "published-moment-count", async () => {
		const count = await readerMomentCount(request);
		if (count !== undefined) return count;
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
