import { FANCYBOX_SELECTORS } from "./fancybox-config";
import type { GalleryPhoto } from "./fancybox-handler";
import { showSnackbar } from "./snackbar";

const RUNTIME_BOUND_KEY = "fancyboxRuntimeBound";
let pendingGallery: AbortController | undefined;

// Hydrate the grid without waiting for the viewer. An interaction may be
// cancelled during either of the two imports (handler and optional viewer).
export async function openFancyboxGallery(
	items: GalleryPhoto[],
	startIndex = 0,
	triggerEl?: HTMLElement,
): Promise<void> {
	if (!items[startIndex]?.src || triggerEl?.isConnected === false) return;
	pendingGallery?.abort();
	const request = new AbortController();
	pendingGallery = request;
	const { signal } = request;
	const options = { capture: true, signal };
	const cancel = () => request.abort();
	const timeout = window.setTimeout(cancel, 30000);
	triggerEl?.setAttribute("aria-busy", "true");
	signal.addEventListener("abort", () => {
		clearTimeout(timeout);
		triggerEl?.removeAttribute("aria-busy");
		if (pendingGallery === request) pendingGallery = undefined;
	}, { once: true });
	for (const name of ["click", "swup:visit:start", "swup:content:replace", "visibilitychange"]) {
		document.addEventListener(name, cancel, options);
	}
	window.addEventListener("pagehide", cancel, options);
	document.addEventListener("keydown", event => {
		if (event.key === "Escape" || event.key === "Tab") cancel();
	}, options);
	try {
		const { getFancyboxHandler } = await import("./fancybox-handler");
		if (!signal.aborted) {
			await getFancyboxHandler().showGallery(items, startIndex, triggerEl, signal);
		}
	} catch (error) {
		if (signal.aborted || (triggerEl && !triggerEl.isConnected)) return;
		console.error("Failed to load the image viewer", error);
		const labels = document.querySelector<HTMLElement>("[data-asset-recovery]")?.dataset;
		if (labels?.message && !document.getElementById("shirine-asset-notice")) {
			showSnackbar(labels.message);
		}
	} finally {
		cancel();
	}
}

function hasMatch(root: ParentNode, selector: string): boolean {
	if (root instanceof Element && root.matches(selector)) return true;
	return root.querySelector(selector) !== null;
}

function hasFancyboxTarget(root: ParentNode): boolean {
	return Object.values(FANCYBOX_SELECTORS).some((selector) =>
		hasMatch(root, selector),
	);
}

/**
 * Loads Fancybox only when the supplied page fragment has a lightbox target.
 * The images remain normal links when the optional enhancement cannot load.
 */
export async function initFancyboxRuntime(
	root: ParentNode = document,
): Promise<void> {
	if (typeof document === "undefined" || !hasFancyboxTarget(root)) return;

	try {
		const runtime = await import("./fancybox-handler");
		if (!root.isConnected) return;
		await runtime.initFancybox();
	} catch (error) {
		console.error("Failed to initialize Fancybox runtime", error);
	}
}

/**
 * Installs the persistent-shell lifecycle for article covers, Markdown images,
 * and image grids. New encrypted content must call initFancyboxRuntime itself.
 */
export function bindFancyboxRuntime(): void {
	if (typeof document === "undefined") return;
	if (document.documentElement.dataset[RUNTIME_BOUND_KEY] === "true") return;
	document.documentElement.dataset[RUNTIME_BOUND_KEY] = "true";

	void initFancyboxRuntime();
	document.addEventListener("swup:content:replace", () => {
		queueMicrotask(() => {
			const container = document.getElementById("swup-container");
			void initFancyboxRuntime(container ?? document);
		});
	});
}
