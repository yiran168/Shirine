type ProgressClock = Pick<Window, "requestAnimationFrame" | "cancelAnimationFrame" | "setTimeout" | "clearTimeout">;

// The persistent top bar belongs to the most recent visit. A superseded
// request must not hide it, even when its response arrives out of order.
export function createNavigationProgress(
	container: HTMLElement | null,
	line: HTMLElement | null,
	clock: ProgressClock = window,
) {
	let active: object | undefined;
	let frame: number | undefined;
	let hide: number | undefined;

	function start(visit: object) {
		if (!container || !line) return;
		active = visit;
		if (frame !== undefined) clock.cancelAnimationFrame(frame);
		if (hide !== undefined) clock.clearTimeout(hide);
		hide = undefined;
		line.style.transition = "none";
		line.style.width = "0%";
		container.classList.remove("opacity-0");
		frame = clock.requestAnimationFrame(() => {
			frame = undefined;
			line.style.transition = "width 6s cubic-bezier(0.1, 0.5, 0.1, 1)";
			line.style.width = "82%";
		});
	}

	function finish(visit: object) {
		if (active !== visit || !container || !line) return;
		active = undefined;
		if (frame !== undefined) clock.cancelAnimationFrame(frame);
		frame = undefined;
		line.style.transition = "width 180ms ease-out";
		line.style.width = "100%";
		hide = clock.setTimeout(() => {
			hide = undefined;
			container.classList.add("opacity-0");
		}, 180);
	}

	return { start, finish };
}
