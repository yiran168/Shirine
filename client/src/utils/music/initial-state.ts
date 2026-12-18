import { clampMusicVolume, type ResolvedMusicOptions } from "../../config/musicConfig";
import type { MusicSnapshot } from "../../types/musicConfig";

export function hasRemotePlaylist(options: ResolvedMusicOptions) {
	return (options.provider === "meting" || options.provider === "mixed") && Boolean(options.meting?.id);
}

// The SSR controls and the lazy audio runtime start from the same playlist.
export function initialMusicState(options: ResolvedMusicOptions) {
	const first = options.playlist[0];
	const remote = hasRemotePlaylist(options);
	return {
		currentIndex: first ? 0 : -1,
		status: !first && remote ? "loading" : "idle",
		currentTime: 0,
		duration: first?.duration ?? 0,
		volume: clampMusicVolume(options.defaultVolume),
		muted: false,
		mode: options.defaultMode,
		error: first || remote ? null : "empty-playlist",
	} satisfies Omit<MusicSnapshot, "playlist" | "currentTrack" | "pendingPlay">;
}

export function initialMusicSnapshot(options: ResolvedMusicOptions): MusicSnapshot {
	return {
		...initialMusicState(options),
		playlist: options.playlist,
		currentTrack: options.playlist[0] ?? null,
		pendingPlay: false,
	};
}
