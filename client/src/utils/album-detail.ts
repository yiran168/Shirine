import { albumCover, canShowCover } from "./cover-visibility";
import { albumEndpoint } from "@/services/api";
import type { AlbumDetailDto, PermissionType } from "@/types/dto";
import type { AlbumGroup } from "@/types/album";
import { fetchApi, needsLiveContent } from "../services/ssr-api";

export type AlbumPageData = Omit<AlbumGroup, "password"> & {
	dbId?: number;
	interaction?: AlbumDetailDto["interaction"];
	draft: boolean;
	protected: boolean;
	permissionType: PermissionType;
	requiredPoints: number;
	photoCount: number;
	isLocked: boolean;
	isPurchased?: boolean;
	isAuthenticated?: boolean;
	lockReason?: string;
	userPoints?: number;
};

/** Use the same access decision for a shared slug and a stable numeric URL. */
export async function getAlbumForPage(request: Request, key: number | string): Promise<AlbumPageData | null> {
	if (typeof key === "string" && (!key || key === "." || key === "..")) return null;
	const response = await fetchApi(albumEndpoint(key), request);
	if (!response) {
		if (needsLiveContent() || typeof key !== "string") return null;
		const { findAlbum } = await import("./album-scanner");
		const local = findAlbum(key);
		if (!local) return null;
		const { password, photos, ...metadata } = local;
		return {
			...metadata, ...albumCover(local), draft: false, protected: Boolean(password),
			permissionType: password ? "password" : "public", requiredPoints: 0,
			isLocked: Boolean(password), photoCount: photos.length, photos: password ? [] : photos,
		};
	}
	if (!response.ok && response.status !== 401 && response.status !== 403) return null;
	const payload = await response.json().catch(() => null);
	const album: AlbumDetailDto | undefined = payload?.data ?? payload?.album;
	if (!album || (response.ok && !payload.success) || (typeof key === "number" && album.id !== key)) return null;
	const isLocked = !response.ok || album.isUnlocked !== true || !canShowCover(album);
	return albumPageData(album,isLocked);
}

export function albumPageData(album:AlbumDetailDto,isLocked:boolean):AlbumPageData{
	const pictures = Array.isArray(album.photos) ? album.photos : [];
	return {
		id: album.slug || String(album.id),
		dbId: album.id,
		interaction: isLocked ? undefined : album.interaction,
		title: album.title,
		description: album.description || "",
		...albumCover({ ...album, isLocked }),
		date: album.date || String(album.createdAt ?? "").slice(0, 10),
		location: "",
		tags: Array.isArray(album.tags) ? album.tags : [],
		layout: album.layout === "grid" ? "grid" : "masonry",
		columns: album.columns === 2 || album.columns === 4 ? album.columns : 3,
		draft: Boolean(album.draft),
		hidden: Boolean(album.hidden),
		permissionType: album.permissionType || "public",
		protected: Boolean(album.protected || album.requiresPassword),
		requiredPoints: album.requiredPoints || 0,
		userPoints: album.userPoints ?? 0,
		isLocked,
		isPurchased: Boolean(album.isPurchased),
		isAuthenticated: Boolean(album.isAuthenticated),
		lockReason: album.lockReason,
		passwordHint: album.passwordHint,
		photoCount: album.photoCount ?? album.count ?? pictures.length,
		photos: isLocked ? [] : pictures.map(picture => ({
			id: String(picture.id), src: picture.src || picture.url || "",
			thumbnail: picture.thumbnail || undefined,
			alt: picture.alt || picture.title || album.title,
			title: picture.title || "", description: picture.description || "",
			tags: Array.isArray(picture.tags) ? picture.tags : [],
		})),
	};
}
