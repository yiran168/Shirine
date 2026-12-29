/**
 * Fancybox 配置模块
 * 提供图片灯箱的选择器和默认选项
 */

import type { FancyboxOptions } from "@fancyapps/ui";
import { saveData } from "./data-saver";
import { prefersReducedMotion } from "./motion";
import Key from "../i18n/i18nKey";
import { getCurrentLang, getTranslation } from "../i18n/translation";

// Fancybox 配置类型
export type FancyboxConfig = Partial<FancyboxOptions>;

// Look up the interface language when opening the viewer. The article may
// have a different language and some pages are replaced without a reload.
export function viewerLabels(lang = getCurrentLang()) {
	const t = getTranslation(lang);
	return {
		CLOSE: t[Key.close],
		MODAL: t[Key.imageCloseHelp],
		PREV: t[Key.previousImage],
		NEXT: t[Key.nextImage],
		GOTO: t[Key.imageGoTo],
		ZOOM_IN: t[Key.imageZoomIn],
		ZOOM_OUT: t[Key.imageZoomOut],
		TOGGLE_FULL: t[Key.imageZoomToggle],
		TOGGLE_1TO1: t[Key.imageZoomToggle],
		ITERATE_ZOOM: t[Key.imageZoomToggle],
		ROTATE_CCW: t[Key.imageRotateLeft],
		ROTATE_CW: t[Key.imageRotateRight],
		FLIP_X: t[Key.imageFlipX],
		FLIP_Y: t[Key.imageFlipY],
		RESET: t[Key.reset],
		TOGGLE_FS: t[Key.imageFullscreen],
		TOGGLE_FULLSCREEN: t[Key.imageFullscreen],
		TOGGLE_THUMBS: t[Key.imageThumbnails],
		TOGGLE_AUTOPLAY: t[Key.imageSlideshow],
		IMAGE_ERROR: t[Key.imageLoadError],
		ERROR: t[Key.imageLoadError],
	};
}

// 默认 Fancybox 配置
export const getDefaultFancyboxConfig = (): FancyboxConfig => ({
	l10n: viewerLabels(),
	// Evaluate at open, including when a reader has changed the preference
	// after the article and its image handlers were already mounted.
	on: {
		init(viewer) {
			if (!prefersReducedMotion()) return;
			const options = viewer.getOptions();
			options.zoomEffect = false;
			options.showClass = false;
			options.hideClass = false;
			if (options.Carousel) options.Carousel.transition = false;
		},
	},
	Carousel: {
		infinite: true,
		// Captions come from album metadata and Markdown. Treat them as text
		// even though Fancybox accepts HTML strings by default.
		formatCaption: (_carousel, slide) => {
			if (!slide.caption) return "";
			const text = document.createElement("span");
			text.textContent = typeof slide.caption === "string" ? slide.caption : slide.caption.textContent;
			return text;
		},
		Lazyload: { preload: saveData()?0:3 },
		Thumbs: { showOnStart: true },
		Toolbar: {
			display: {
				left: ["counter"],
				middle: [
					"zoomIn",
					"zoomOut",
					"toggle1to1",
					"rotateCCW",
					"rotateCW",
					"flipX",
					"flipY",
					"reset",
				],
				right: ["autoplay", "fullscreen", "thumbs", "close"],
			},
		},
		Zoomable: {
			Panzoom: { maxScale: 3, minScale: 1 },
		},
	},
	dragToClose: true,
	keyboard: {
		Escape: "close",
		Delete: "close",
		Backspace: "close",
		PageUp: "next",
		PageDown: "prev",
		ArrowUp: "next",
		ArrowDown: "prev",
		ArrowRight: "next",
		ArrowLeft: "prev",
	},
});

// Fancybox 选择器
export const FANCYBOX_SELECTORS = {
	// 文章正文图片和封面图（排除画廊内图片，避免被整篇轮播组重复捕获）
	articleImages: ":is(.custom-md, .custom-md-content, #post-cover) img:not(.image-grid img, a[href] img, button img, [data-cover-unavailable], [data-github-avatar], [data-fancybox], [data-fancybox] img)",

	// 画廊网格内带独立分组 ID 的链接（按 data-fancybox 值分组轮播）
	imageGrids: ".image-grid [data-fancybox]",

	// 带 data-fancybox 属性的其他元素（排除画廊链接，防止双绑）
	singleFancybox: "[data-fancybox]:not(.image-grid [data-fancybox])",
} as const;
