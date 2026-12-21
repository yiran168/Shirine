// A seek can start another HTTP range request after the first bytes arrive.
// Keep a separate upper bound so a stalled source cannot wait indefinitely.
const PRESET_IDLE_MS = 25_000;
const REMOTE_IDLE_MS = 15_000;
const BUFFER_LIMIT_MS = 45_000;

export function watchBuffering(audio: HTMLAudioElement, onTimeout: () => void): () => void {
	const preset = /^\/assets\/(?:music\/url|audio)\//.test(audio.getAttribute("src") ?? "");
	const idleMs = preset ? PRESET_IDLE_MS : REMOTE_IDLE_MS;
	const signals = ["progress", "loadedmetadata", "seeking"] as const;
	let idle: ReturnType<typeof setTimeout>;
	const limit = setTimeout(onTimeout, BUFFER_LIMIT_MS);
	function extend() {
		clearTimeout(idle);
		idle = setTimeout(onTimeout, idleMs);
	}
	extend();
	for (const event of signals) audio.addEventListener(event, extend);
	return () => {
		clearTimeout(idle);
		clearTimeout(limit);
		for (const event of signals) audio.removeEventListener(event, extend);
	};
}
