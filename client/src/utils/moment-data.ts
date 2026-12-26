import { momentVideo,momentVideos,type PlacedVideo } from "../../../shared/moment-video";
import { contentTags } from "../../../shared/content-tags";
import { url } from "./url-utils";

export type MomentImage = {
	src: string;
	alt: string;
	/** Responsive list thumbnail; the original src remains the viewer/lightbox source. */
	thumbnailSrc?: string;
	thumbnailSrcset?: string;
};

export type MomentFilters = { total: number; categories: string[]; tags: string[] };

export type MomentItem = {
	hasMemberContent?: boolean;
	videos?: PlacedVideo[];
	video?: import("../../../shared/moment-video").MomentVideo | null;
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
	category?: string;
	tags: string[];
	images: MomentImage[];
};

declare const __SHIRINE_MOMENT_PREVIEWS__: Record<string, { width: number; src: string }[]>;
const momentPreviews = typeof __SHIRINE_MOMENT_PREVIEWS__ === "undefined" ? {} : __SHIRINE_MOMENT_PREVIEWS__;

export function withMomentThumbnails(image: string | MomentImage): MomentImage {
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

export function momentItem(m: any, render: (text:string)=>string): MomentItem {
	return {
		dbId: Number(m.id),
		hasMemberContent: m.hasMemberContent === true,
		interaction: m.interaction,
		video: momentVideo(m.video),
		videos: momentVideos(m.videos,Array.isArray(m.images)?m.images.length:0) ?? undefined,
		id: String(m.id),
		published: new Date(m.createdAt).toISOString(),
		html: render(m.content || ""),
		pinned: Boolean(m.pinned),
		location: m.location || "",
		mood: m.mood || "",
		category: m.category || "",
		tags: contentTags(m.tags),
		images: Array.isArray(m.images) ? m.images.map(withMomentThumbnails) : [],
	};
}
