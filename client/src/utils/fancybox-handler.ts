/**
 * Fancybox 处理器
 * 管理图片灯箱的按需加载和生命周期
 */

import {
	FANCYBOX_SELECTORS,
	type FancyboxConfig,
	getDefaultFancyboxConfig,
} from "./fancybox-config";
import { showSnackbar } from "./snackbar";

type FancyboxModule = typeof import("@fancyapps/ui").Fancybox;
type GalleryPhoto = { src: string; caption?: string; thumbSrc?: string };

/**
 * Fancybox 处理器类
 * 负责图片灯箱的按需加载和绑定管理
 */
export class FancyboxHandler {
	private Fancybox: FancyboxModule | null = null;
	private boundSelectors: string[] = [];
	private initialized = false;
	private initPromise: Promise<void> | null = null;
	private generation = 0;
	private openRequest = 0;
	constructor(private readonly loadModule = () => import("./fancybox-module")) {}

	/**
	 * 初始化 Fancybox
	 * 按需加载 Fancybox 模块和样式；
	 * 并发调用（如 client:only 岛挂载晚于全局 init）合并为一次，防止双绑
	 */
	async init(): Promise<void> {
		if (!this.checkForImages()) {
			return;
		}

		const pending = this.initPromise ??= this.doInit(this.generation);
		try {
			await pending;
		} finally {
			if (this.initPromise === pending) this.initPromise = null;
		}
	}

	private async doInit(generation: number): Promise<void> {
		if (!this.Fancybox) {
			await this.loadFancybox();
		}

		if (generation !== this.generation || !this.checkForImages()) return;
		// An unlocked fragment can add a grid to an already bound article.
		this.syncImageGridLinkTargets();
		this.enableArticleKeyboard();
		if (this.boundSelectors.length > 0) return;
		this.bindSelectors();
		this.initialized = true;
		// 供测试与外部脚本等待绑定就绪的稳定契约（cleanup 时移除）
		document.documentElement.dataset.fancyboxReady = "true";
	}

	private enableArticleKeyboard(): void {
		const label = document.getElementById("swup-container")?.dataset.openImage;
		const images = document.querySelectorAll<HTMLImageElement>(FANCYBOX_SELECTORS.articleImages);
		images.forEach((image, index) => {
			if (image.hasAttribute("tabindex") || image.hasAttribute("role")) return;
			image.tabIndex = 0;
			image.setAttribute("role", "button");
			image.setAttribute("aria-haspopup", "dialog");
			if (label) image.setAttribute("aria-label", [label, image.alt || index + 1].join(" "));
			image.addEventListener("keydown", event => {
				if (event.key !== "Enter" && event.key !== " ") return;
				event.preventDefault();
				if (!event.repeat) image.click();
			});
		});
	}

	/**
	 * 对齐画廊链接的灯箱目标地址。
	 * Astro 图片资产管线只改写 <img> 的 src（相对路径 → 优化地址），
	 * 画廊 <a> 的 href 在 AST 阶段仍是原始相对路径；绑定前将其同步为
	 * 渲染后的图片地址，避免灯箱打开 404。
	 */
	private syncImageGridLinkTargets(): void {
		for (const link of document.querySelectorAll<HTMLAnchorElement>(
			".image-grid__link",
		)) {
			const img = link.querySelector("img");
			const target = img?.currentSrc || img?.src;
			if (target) {
				link.href = target;
			}
		}
	}

	/**
	 * 检查页面是否有需要灯箱的图片
	 */
	private checkForImages(): boolean {
		return (
			document.querySelector(FANCYBOX_SELECTORS.articleImages) !== null ||
			document.querySelector(FANCYBOX_SELECTORS.imageGrids) !== null ||
			document.querySelector(FANCYBOX_SELECTORS.singleFancybox) !== null
		);
	}

	/**
	 * 以编程方式打开灯箱轮播（如内联图片查看器的「查看原图」入口）。
	 * 与委托绑定互不影响；未加载过模块时先按需加载。
	 */
	async showGallery(
		items: GalleryPhoto[],
		startIndex = 0,
		triggerEl?: HTMLElement,
	): Promise<void> {
		if (!items[startIndex]?.src) return;
		const request = ++this.openRequest;
		if (!this.Fancybox) {
			await this.loadFancybox();
		}
		if (request !== this.openRequest || triggerEl?.isConnected === false ||
			!this.Fancybox || this.Fancybox.getInstance()) return;
		const config = getDefaultFancyboxConfig();
		// An unbounded strip of full-resolution images is expensive for remote
		// and private albums. Only use thumbnails when the feed supplies them.
		const hasThumbnails = items.every(item => item.thumbSrc && item.thumbSrc !== item.src);
		this.Fancybox.show(items.map(item => ({ ...item, type: "image" })), {
			...config, startIndex, triggerEl,
			Carousel: {
				...config.Carousel, Lazyload: { preload: 1 },
				Thumbs: hasThumbnails ? config.Carousel?.Thumbs : false,
			},
		});
	}

	/**
	 * 按需加载 Fancybox 模块和样式
	 */
	private async loadFancybox(): Promise<void> {
		const mod = await this.loadModule();
		this.Fancybox = mod.Fancybox;
	}

	/**
	 * 绑定图片选择器
	 */
	private bindSelectors(): void {
		if (!this.Fancybox) {
			return;
		}

		const commonConfig = getDefaultFancyboxConfig();

		// 文章正文图片和封面（整篇作为单一轮播组）
		this.Fancybox.bind(
			FANCYBOX_SELECTORS.articleImages,
			this.createArticleConfig(commonConfig),
		);
		this.boundSelectors.push(FANCYBOX_SELECTORS.articleImages);

		// 画廊网格：Fancybox 按每个链接的 data-fancybox 值将同一网格聚合为独立轮播组，
		// 不设置 groupAll，避免跨网格/跨文章合并。
		this.Fancybox.bind(FANCYBOX_SELECTORS.imageGrids, commonConfig);
		this.boundSelectors.push(FANCYBOX_SELECTORS.imageGrids);

		// 带 data-fancybox 属性的其他单独元素（已排除画廊链接）
		this.Fancybox.bind(FANCYBOX_SELECTORS.singleFancybox, commonConfig);
		this.boundSelectors.push(FANCYBOX_SELECTORS.singleFancybox);
	}

	/**
	 * 创建文章图片的灯箱配置
	 * 整篇文章的图片作为一个轮播组
	 */
	private createArticleConfig(commonConfig: FancyboxConfig): FancyboxConfig {
		const carouselConfig = commonConfig.Carousel ?? {};
		const lazyloadConfig = (carouselConfig as { Lazyload?: unknown }).Lazyload;

		return {
			...commonConfig,
			groupAll: true,
			Carousel: {
				...carouselConfig,
				transition: "slide",
				Lazyload: {
					...(typeof lazyloadConfig === "object" ? lazyloadConfig : {}),
					preload: 2,
				},
			},
		};
	}

	/**
	 * 清理 Fancybox 绑定
	 * 在页面切换前调用
	 */
	cleanup(): void {
		this.generation++;
		this.openRequest++;
		this.initPromise = null;
		this.initialized = false;
		if (!this.Fancybox) {
			return;
		}

		this.Fancybox.getInstance()?.destroy();
		for (const selector of this.boundSelectors) {
			this.Fancybox.unbind(selector);
		}
		this.boundSelectors = [];
		delete document.documentElement.dataset.fancyboxReady;
	}

	/**
	 * 完全销毁 Fancybox
	 */
	destroy(): void {
		this.cleanup();
		this.Fancybox = null;
	}

	/**
	 * 获取初始化状态
	 */
	isInitialized(): boolean {
		return this.initialized;
	}
}

// 全局单例
let globalFancyboxHandler: FancyboxHandler | null = null;

/**
 * 获取全局 Fancybox 处理器实例
 */
export function getFancyboxHandler(): FancyboxHandler {
	if (!globalFancyboxHandler) {
		globalFancyboxHandler = new FancyboxHandler();
		if (typeof document !== "undefined") {
			// Keep the current gallery usable during a slow or cancelled navigation.
			document.addEventListener("swup:content:replace", cleanupFancybox);
		}
	}
	return globalFancyboxHandler;
}

/**
 * 初始化 Fancybox（便捷函数）
 */
export async function initFancybox(): Promise<void> {
	const handler = getFancyboxHandler();
	await handler.init();
}

/**
 * 清理 Fancybox（便捷函数）
 */
export function cleanupFancybox(): void {
	if (globalFancyboxHandler) {
		globalFancyboxHandler.cleanup();
	}
}

/**
 * 以编程方式打开灯箱轮播（便捷函数）
 */
export async function openFancyboxGallery(
	items: GalleryPhoto[],
	startIndex = 0,
	triggerEl?: HTMLElement,
): Promise<void> {
	try {
		await getFancyboxHandler().showGallery(items, startIndex, triggerEl);
	} catch (error) {
		// Keep the original page intact if the optional viewer is unavailable.
		console.error("Failed to load the image viewer", error);
		const labels = document.querySelector<HTMLElement>("[data-asset-recovery]")?.dataset;
		if (labels?.message && !document.getElementById("shirine-asset-notice")) {
			showSnackbar(labels.message);
		}
	}
}
