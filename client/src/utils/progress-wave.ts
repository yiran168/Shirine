import { readingChange } from "./data-saver";
import { prefersReducedMotion } from "./motion";

const beat = 440;
const lifetime = beat * 2.5;
const baseline = 19;
const speed = 0.34; // CSS pixels per millisecond, towards the left of the screen
type Sample = { time: number; x: number; y: number };

// The portrait is 24px wide. Keep the first 12px level behind it, then let
// earlier samples travel left independently of the head's horizontal progress.
export function createProgressWave() {
	const history: Sample[] = [];
	return (time: number, x: number, width: number) => {
		const phase = (time % beat) / beat;
		const lift = phase < 0.86
			? 10 * Math.sin(Math.PI * phase / 0.86) ** 2
			: Math.sin(Math.PI * (phase - 0.86) / 0.14) ** 2;
		const y = 24 - lift;
		if (history.length && x < history[history.length - 1].x - 1) history.length = 0;
		while (history.length && time - history[0].time >= lifetime) history.shift();

		// Smooth the sampled history with quadratic curves through consecutive
		// midpoints. The SVG's positive x axis points back along the trail.
		let d = "M0 " + y.toFixed(2) + "H12";
		let px = 12, py = y;
		for (let i = history.length - 1; i >= 0; i--) {
			const sample = history[i];
			const age = time - sample.time;
			const tx = 12 + (x - sample.x) + speed * age;
			const amplitude = (1 + Math.cos(Math.PI * age / lifetime)) / 2;
			const ty = baseline + (sample.y - baseline) * amplitude;
			d += "Q" + px.toFixed(1) + " " + py.toFixed(2) + " "
				+ ((px + tx) / 2).toFixed(1) + " " + ((py + ty) / 2).toFixed(2);
			px = tx;
			py = ty;
			if (px > width) break;
		}
		d += "Q" + px.toFixed(1) + " " + py.toFixed(2) + " " + (px + 26).toFixed(1)
			+ " " + baseline + "H" + Math.max(width, px + 26);
		// Bound path complexity on high refresh-rate displays.
		if (!history.length || time - history[history.length - 1].time >= 15) {
			history.push({ time, x, y });
		}
		return { d, y, lift };
	};
}

export function animateProgressWave(
	line: HTMLElement,
	clock: Pick<Window, "requestAnimationFrame" | "cancelAnimationFrame">,
) {
	const path = line.querySelector<SVGPathElement>(".progress-wave");
	const portrait = line.querySelector<HTMLElement>(".progress-mascot");
	if (!path || !portrait) return;
	const systemPreference = window.matchMedia("(prefers-reduced-motion: reduce)");
	let wave: ReturnType<typeof createProgressWave>;
	let start: number | undefined;
	let frame: number | undefined;
	const draw = (time: number) => {
		start ??= time;
		const { right, width } = line.getBoundingClientRect();
		const { d, y, lift } = wave(time - start, right, width);
		path.setAttribute("d", d);
		const squish = 0.055 - 0.008 * lift;
		portrait.style.transform = `translateY(${y - 12}px) rotate(${lift * 0.8 - 3}deg) scale(${1 + squish}, ${1 - squish})`;
		frame = clock.requestAnimationFrame(draw);
	};
	const stop = () => {
		if (frame !== undefined) clock.cancelAnimationFrame(frame);
		frame = start = undefined;
		portrait.style.removeProperty("transform");
		path.removeAttribute("d");
	};
	const update = () => {
		if (prefersReducedMotion()) return stop();
		if (frame !== undefined) return;
		wave = createProgressWave();
		frame = clock.requestAnimationFrame(draw);
	};
	// Preferences can change while a slow visit is in flight. Only listen
	// while visible, and never schedule wave frames in reduced-motion mode.
	systemPreference.addEventListener("change", update);
	window.addEventListener(readingChange, update);
	update();
	return () => {
		systemPreference.removeEventListener("change", update);
		window.removeEventListener(readingChange, update);
		stop();
	};
}
