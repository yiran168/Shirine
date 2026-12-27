import Key from "../../i18n/i18nKey";
import type { MusicSnapshot } from "../../types/musicConfig";

type Playback = Pick<MusicSnapshot, "status" | "pendingPlay" | "resumePending" | "currentTime" | "error">;

// All three surfaces control the same player. A pending play can still be
// cancelled, and an error takes precedence over a saved listening position.
export function playbackAction(state: Playback): Key {
	if (state.pendingPlay || state.status === "playing") return Key.musicPause;
	if (state.error === "source-unavailable") return Key.musicRetry;
	if (state.error === "autoplay-blocked") return Key.musicErrorAutoplayBlocked;
	if (state.resumePending && state.currentTime >= 1) return Key.musicResume;
	return Key.musicPlay;
}

export function nowPlaying(template: string, title: string): string {
	// Track names may contain literal replacement patterns such as "$&".
	return template.replace("{title}", () => title);
}
