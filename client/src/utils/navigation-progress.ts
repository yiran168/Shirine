import { animateProgressWave } from "./progress-wave";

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
	let stopWave: (() => void) | undefined;
	let visible = false;

	function dismiss() {
		container?.classList.add("opacity-0");
		stopWave?.();
		stopWave = undefined;
	}

	function show() {
		reveal = undefined;
		if (!active) return;
		visible = true;
		outgoing?.setAttribute("data-leaving", "");
		if (!container || !line) return;
		line.style.transition = "none";
		// Leave the entire 24px portrait and its inset on screen on narrow devices.
		line.style.transform = "translateX(max(-94%, 28px - 100%))";
		container.classList.remove("progress-finishing");
		container.classList.remove("opacity-0");
		stopWave = animateProgressWave(line, clock);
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
			dismiss();
		}
		if (visible) outgoing?.setAttribute("data-leaving", "");
		else if (reveal === undefined) reveal = clock.setTimeout(show, 95);
	}

	function finish(visit: object) {
		if (active !== visit) return;
		const complete = visible;
		clear();
		if (!complete || !container || !line) return;
		container.classList.add("progress-finishing");
		line.style.transition = "transform 150ms ease-out";
		line.style.transform = "translateX(0)";
		// Allow 150ms of travel and 100ms of shared fade. This timer
		// never delays navigation or the incoming content.
		hide = clock.setTimeout(() => {
			hide = undefined;
			dismiss();
		}, 250);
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
		dismiss();
		// Stop an in-flight 6s CSS transition as well as its JS callbacks.
		// A page restored from history must not resume an old visit.
		if (line) {
			line.style.transition = "none";
			line.style.transform = "translateX(-100%)";
		}
	}
	return { start, finish, reset };
}
