type ProgressClock = Pick<Window, "requestAnimationFrame" | "cancelAnimationFrame" | "setTimeout" | "clearTimeout">;

// Never delay the visit itself. A cached response should not flash the line
// or dim the outgoing page. Superseded visits share one pending indicator.
export function createNavigationProgress(
	container: HTMLElement | null,
	line: HTMLElement | null,
	clock: ProgressClock = window,
) {
	let active: object | undefined;
	let outgoing: HTMLElement | null = null;
	let reveal: number | undefined;
	let frame: number | undefined;
	let hide: number | undefined;
	let visible = false;

	function show() {
		reveal = undefined;
		if (!active) return;
		visible = true;
		outgoing?.setAttribute("data-leaving", "");
		if (!container || !line) return;
		line.style.transition = "none";
		line.style.transform = "translateX(-94%)";
		container.classList.remove("opacity-0");
		frame = clock.requestAnimationFrame(() => {
			frame = undefined;
			line.style.transition = "transform 6s cubic-bezier(.1,.5,.1,1)";
			line.style.transform = "translateX(-18%)";
		});
	}

	function start(visit: object, content: HTMLElement | null = null) {
		if (outgoing !== content) outgoing?.removeAttribute("data-leaving");
		outgoing = content;
		active = visit;
		if (hide !== undefined) {
			clock.clearTimeout(hide);
			hide = undefined;
			container?.classList.add("opacity-0");
		}
		if (visible) outgoing?.setAttribute("data-leaving", "");
		else if (reveal === undefined) reveal = clock.setTimeout(show, 95);
	}

	function finish(visit: object) {
		if (active !== visit) return;
		const complete = visible;
		clear();
		if (!complete || !container || !line) return;
		line.style.transition = "transform 150ms ease-out";
		line.style.transform = "translateX(0)";
		hide = clock.setTimeout(() => {
			hide = undefined;
			container.classList.add("opacity-0");
		}, 150);
	}

	function clear() {
		if (frame !== undefined) clock.cancelAnimationFrame(frame);
		if (reveal !== undefined) clock.clearTimeout(reveal);
		if (hide !== undefined) clock.clearTimeout(hide);
		frame = reveal = hide = undefined;
		active = undefined;
		outgoing?.removeAttribute("data-leaving");
		outgoing = null;
		visible = false;
	}

	function reset() {
		clear();
		container?.classList.add("opacity-0");
	}
	return { start, finish, reset };
}
