import { type MascotBounds, mascotToolbarTop, toolbarHeight } from "./mascot-position";

/** Limit intersection tracking to the visible character and the adjacent toolbar. */
export function mascotRootMargin(
	body: MascotBounds, toolbarLeft: number, viewport: { width: number; height: number },
) {
	const left = Math.max(0, Math.min(body.x, toolbarLeft) - 6);
	const right = Math.max(0, viewport.width - Math.max(body.x + body.width, toolbarLeft + 50) - 6);
	const toolbarTop = mascotToolbarTop(body.y, body.height, viewport.height);
	const top = Math.max(0, Math.min(body.y, toolbarTop) - 6);
	const bottom = Math.max(0, viewport.height - Math.max(body.y + body.height, toolbarTop + toolbarHeight) - 6);
	return [-top, -right, -bottom, -left].map(n => Math.round(n) + "px").join(" ");
}

// One observer for all visible controls, including pages with many moments.
// These sets are populated by Svelte actions in the browser only.
const targets = new Set<HTMLElement>();
let active: { observer: IntersectionObserver; remove: (node: HTMLElement) => void } | undefined;

export function keepTappable(node: HTMLElement) {
	targets.add(node);
	active?.observer.observe(node);
	return {
		destroy() {
			targets.delete(node);
			active?.remove(node);
		},
	};
}

/** The dashboard swaps editors and paginates its lists in place. Only
 * observe actual controls. Watching the whole scrolling pane would keep the
 * mascot hidden even over whitespace. No geometry reads are needed on scroll. */
export function keepControlsTappable(root: HTMLElement) {
	return watchTargets(root, "button, input, textarea, select, summary, audio[controls], label:has(input[type=file]), a[href], [role=button], [draggable=true]");
}

// The content column persists while Swup replaces <main>. Group images by
// gallery and text by article so long posts do not need a target per paragraph.
export function keepReadingClear(root: HTMLElement) {
	return watchTargets(root, ".custom-md, .album-gallery, .moment-card__gallery, .moment-viewer, .album-card__link, .m3-blog-postcard__title");
}

function watchTargets(root: HTMLElement, selector: string) {
	const controls = new Map<HTMLElement, ReturnType<typeof keepTappable>>();
	function visit(node: Node, add: boolean) {
		if (!(node instanceof HTMLElement)) return;
		function register(control: HTMLElement) {
			if (add) {
				if (!controls.has(control)) controls.set(control, keepTappable(control));
			} else {
				controls.get(control)?.destroy();
				controls.delete(control);
			}
		}
		if (node.matches(selector)) register(node);
		node.querySelectorAll<HTMLElement>(selector).forEach(register);
	}
	visit(root, true);
	const changes = new MutationObserver(records => {
		for (const record of records) {
			record.removedNodes.forEach(node => visit(node, false));
			record.addedNodes.forEach(node => visit(node, true));
		}
	});
	changes.observe(root, { childList: true, subtree: true });
	return {
		destroy() {
			changes.disconnect();
			for (const control of controls.values()) control.destroy();
			controls.clear();
		},
	};
}

export function observeMascotOverlap(rootMargin: string, update: (overlap: boolean) => void) {
	if (typeof IntersectionObserver === "undefined") return;
	const overlaps = new Set<Element>();
	const observer = new IntersectionObserver(entries => {
		if (active?.observer !== observer) return;
		for (const entry of entries) {
			if (entry.isIntersecting && targets.has(entry.target as HTMLElement)) overlaps.add(entry.target);
			else overlaps.delete(entry.target);
		}
		update(overlaps.size > 0);
	}, { rootMargin });
	active = {
		observer,
		remove(node) {
			observer.unobserve(node);
			if (overlaps.delete(node)) update(overlaps.size > 0);
		},
	};
	for (const target of targets) observer.observe(target);
	return () => {
		observer.disconnect();
		if (active?.observer === observer) active = undefined;
		update(false);
	};
}
