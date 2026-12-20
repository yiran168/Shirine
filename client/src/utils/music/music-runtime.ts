import type { ResolvedMusicOptions } from "../../config/musicConfig";
import { clampMusicVolume } from "../../config/musicConfig";
import type {
	MusicErrorCode,
	MusicRuntime,
	MusicSnapshot,
	MusicStatus,
	PlaybackMode,
	TrackDescriptor,
} from "../../types/musicConfig";
import { MUSIC_VOLUME_STORAGE_KEY, PLAYBACK_MODES } from "./constants";
import { fetchMetingTracks } from "./meting";
import { hasRemotePlaylist, initialMusicState } from "./initial-state";
import { nextTrackIndex, previousTrackIndex } from "./playlist";

interface RuntimeState {
	currentIndex: number;
	status: MusicStatus;
	currentTime: number;
	duration: number;
	volume: number;
	muted: boolean;
	mode: PlaybackMode;
	error: MusicErrorCode | null;
}

interface MediaListeners {
	canplay: () => void;
	loadedmetadata: () => void;
	durationchange: () => void;
	timeupdate: () => void;
	play: () => void;
	pause: () => void;
	ended: () => void;
	error: () => void;
}

export interface MusicRuntimeDependencies {
	createAudio?: () => HTMLAudioElement;
	getStorage?: () => Storage | null;
	random?: () => number;
	fetch?: typeof fetch;
}

function finiteMediaValue(value: number): number {
	return Number.isFinite(value) && value > 0 ? value : 0;
}

function isAutoplayError(error: unknown): boolean {
	return (
		error instanceof DOMException &&
		(error.name === "NotAllowedError" || error.name === "SecurityError")
	);
}

function needsMediaRenewal(source: string): boolean {
	if (!/^\/api\/(?:upload\/)?blob\//.test(source)) return false;
	const query = new URLSearchParams(source.split("?")[1] || "");
	return /^[a-f0-9]{64}$/.test(query.get("signature") || "") &&
		Number(query.get("expires")) <= Math.floor(Date.now() / 1000) + 30;
}

export function createMusicRuntime(
	options: ResolvedMusicOptions,
	dependencies: MusicRuntimeDependencies = {},
): MusicRuntime {
	let currentPlaylist: readonly TrackDescriptor[] = Object.freeze(
		options.playlist.map((track) => Object.freeze({ ...track })),
	);
	const listeners = new Set<(snapshot: MusicSnapshot) => void>();
	const createAudio = dependencies.createAudio ?? (() => new Audio());
	const getStorage =
		dependencies.getStorage ??
		(() => (typeof window === "undefined" ? null : window.localStorage));
	const random = dependencies.random ?? Math.random;
	const customFetch =
		dependencies.fetch ?? (typeof fetch !== "undefined" ? fetch : undefined);

	const hasMeting = hasRemotePlaylist(options);
	let state: RuntimeState = initialMusicState(options);
	state.volume = readStoredVolume();
	let audio: HTMLAudioElement | null = null;
	let mediaListeners: MediaListeners | null = null;
	let initializePromise: Promise<void> | null = null;
	let lifecycleGeneration = 0;
	let sourceGeneration = 0;
	let playbackAttemptGeneration = 0;
	let playbackRequested = false;
	let loadedIndex = -1;
	let queuedSeek: number | null = null;
	const knownDurations = new Map<string, number>();
	let metingFetched = false;
	let loadTimeout: ReturnType<typeof setTimeout> | undefined;
	let cancelAutoplayResume = () => {};

	function snapshot(): MusicSnapshot {
		return Object.freeze({
			playlist: currentPlaylist,
			currentIndex: state.currentIndex,
			currentTrack: currentPlaylist[state.currentIndex] ?? null,
			status: state.status,
			pendingPlay: playbackRequested && state.status === "loading",
			currentTime: state.currentTime,
			duration: state.duration,
			volume: state.volume,
			muted: state.muted,
			mode: state.mode,
			error: state.error,
		});
	}

	function emit(): void {
		const next = snapshot();
		for (const listener of listeners) listener(next);
	}

	function patch(next: Partial<RuntimeState>): void {
		state = { ...state, ...next };
		emit();
	}

	function readStoredVolume(): number {
		try {
			const raw = getStorage()?.getItem(MUSIC_VOLUME_STORAGE_KEY);
			if (raw == null || raw.trim() === "") return state.volume;
			const stored = Number(raw);
			return Number.isFinite(stored) && stored >= 0 && stored <= 1
				? stored
				: state.volume;
		} catch {
			return state.volume;
		}
	}

	function persistVolume(volume: number): void {
		try {
			getStorage()?.setItem(MUSIC_VOLUME_STORAGE_KEY, String(volume));
		} catch {
			// Storage is an optional enhancement; playback remains functional without it.
		}
	}

	function removeMediaListeners(): void {
		clearTimeout(loadTimeout);
		if (!audio || !mediaListeners) return;
		for (const [event, listener] of Object.entries(mediaListeners)) {
			audio.removeEventListener(event, listener);
		}
		mediaListeners = null;
	}

	function bindMediaListeners(generation: number): void {
		if (!audio) return;
		const isCurrent = () => generation === sourceGeneration && audio !== null;
		mediaListeners = {
			canplay: () => { if (isCurrent()) clearTimeout(loadTimeout); },
			loadedmetadata: () => {
				if (!isCurrent() || !audio) return;
				const duration = finiteMediaValue(audio.duration);
				if (queuedSeek !== null) {
					audio.currentTime = duration > 0 ? Math.min(queuedSeek, duration) : queuedSeek;
					queuedSeek = null;
				}
				const track = currentPlaylist[state.currentIndex];
				if (track && duration > 0) knownDurations.set(track.id, duration);
				const blocked = state.error === "autoplay-blocked";
				patch({
					status: blocked ? "error" : !audio.paused ? "playing" : playbackRequested ? "loading" : audio.currentTime > 0 ? "paused" : "ready",
					currentTime: finiteMediaValue(audio.currentTime),
					duration: duration || track?.duration || knownDurations.get(track?.id ?? "") || 0,
					error: blocked ? state.error : null,
				});
			},
			durationchange: () => {
				if (!isCurrent() || !audio) return;
				const duration = finiteMediaValue(audio.duration);
				const track = currentPlaylist[state.currentIndex];
				if (track && duration > 0) knownDurations.set(track.id, duration);
				patch({
					duration:
						duration ||
						track?.duration ||
						knownDurations.get(track?.id ?? "") ||
						0,
				});
			},
			timeupdate: () => {
				if (!isCurrent() || !audio || queuedSeek !== null) return;
				patch({ currentTime: finiteMediaValue(audio.currentTime) });
			},
			play: () => {
				if (!isCurrent() || !audio) return;
				if (!playbackRequested) {
					audio.pause();
					return;
				}
				if (typeof document !== "undefined") {
					for (const clip of document.querySelectorAll?.("audio") ?? []) {
						if (clip !== audio && !clip.paused) clip.pause();
					}
				}
				patch({ status: "playing", error: null });
			},
			pause: () => {
				if (!isCurrent() || !audio?.paused || state.status === "error") return;
				patch({ status: state.currentTime > 0 ? "paused" : "ready" });
			},
			ended: () => {
				if (!isCurrent() || !audio) return;
				if (audio.currentTime < 1) {
					void recoverFromSourceError();
					return;
				}
				playbackRequested = false;
				void advanceAfterEnded();
			},
			error: () => {
				if (!isCurrent()) return;
				void recoverFromSourceError();
			},
		};
		for (const [event, listener] of Object.entries(mediaListeners)) {
			audio.addEventListener(event, listener);
		}
	}

	function prepareAudio(): void {
		if (audio) return;
		audio = createAudio();
		// Only play() starts a transfer. A rejected autoplay must not preload the song.
		audio.preload = "none";
		audio.setAttribute?.("referrerpolicy", "no-referrer");
		audio.volume = state.volume;
		audio.muted = state.muted;
	}

	async function initialize(): Promise<void> {
		prepareAudio();
		if (!hasMeting || (metingFetched && currentPlaylist.length > 0)) return;
		if (initializePromise) return initializePromise;
		const generation = lifecycleGeneration;
		const pending = Promise.resolve().then(async () => {
			if (generation !== lifecycleGeneration) return;

			if (
				(options.provider === "meting" || options.provider === "mixed") &&
				options.meting &&
				customFetch
			) {
				if (
					options.provider === "meting" ||
					(options.provider === "mixed" && currentPlaylist.length === 0)
				) {
					patch({ status: "loading", error: null });
				}
				try {
					const fetched = await fetchMetingTracks(options.meting, customFetch);
					if (generation !== lifecycleGeneration) return;
					if (fetched.length > 0) {
						metingFetched = true;
						if (options.provider === "mixed") {
							const hadTracks = currentPlaylist.length > 0;
							const existingIds = new Set(currentPlaylist.map((t) => t.id));
							const merged = [...currentPlaylist];
							for (const item of fetched) {
								if (!existingIds.has(item.id)) {
									existingIds.add(item.id);
									merged.push(Object.freeze({ ...item }));
								}
							}
							currentPlaylist = Object.freeze(merged);
							if (!hadTracks) {
								patch({
									currentIndex: 0,
									duration: currentPlaylist[0]?.duration ?? 0,
									status: playbackRequested ? "loading" : state.status === "ready" ? "ready" : "idle",
									error: null,
								});
							} else {
								// The current song can already be playing, paused or blocked by
								// autoplay policy. A playlist update must not reset that state.
								emit();
							}
						} else {
							currentPlaylist = Object.freeze(
								fetched.map((track) => Object.freeze({ ...track })),
							);
							patch({
								currentIndex: 0,
								status: playbackRequested ? "loading" : state.status === "ready" ? "ready" : "idle",
								duration: currentPlaylist[0]?.duration ?? 0,
								error: null,
							});
						}
					} else if (
						options.provider === "meting" ||
						(options.provider === "mixed" && currentPlaylist.length === 0)
					) {
						patch({ status: "error", error: "empty-playlist" });
					}
				} catch {
					if (generation !== lifecycleGeneration) return;
					if (
						options.provider === "meting" ||
						(options.provider === "mixed" && currentPlaylist.length === 0)
					) {
						patch({ status: "error", error: "source-unavailable" });
					}
				}
			}
		});
		initializePromise = pending;
		try {
			await pending;
		} finally {
			if (initializePromise === pending) initializePromise = null;
		}
	}

	async function ensureSource(attempt = playbackAttemptGeneration): Promise<number | null> {
		// Local tracks work immediately even when a remote playlist is very slow.
		const lifecycle = lifecycleGeneration;
		if (currentPlaylist.length) prepareAudio();
		else await initialize();
		if (lifecycle !== lifecycleGeneration || attempt !== playbackAttemptGeneration) return null;
		if (state.currentIndex < 0 || !currentPlaylist[state.currentIndex]) {
			patch({ status: "error", error: "empty-playlist" });
			return null;
		}
		if (!audio) return null;
		const loadedSource = audio.getAttribute("src");
		if (loadedIndex === state.currentIndex && loadedSource && !needsMediaRenewal(loadedSource)) {
			return sourceGeneration;
		}
		if (loadedIndex === state.currentIndex && loadedSource && queuedSeek === null) {
			queuedSeek = finiteMediaValue(audio.currentTime) || null;
		}

		sourceGeneration += 1;
		const generation = sourceGeneration;
		removeMediaListeners();
		audio.pause();
		audio.removeAttribute("src");
		loadedIndex = state.currentIndex;
		const track = currentPlaylist[state.currentIndex];
		let source = track.source;
    if (needsMediaRenewal(source) && customFetch) {
      patch({ status: "loading", error: null });
      try {
        const response = await customFetch(`/api/media/refresh?url=${encodeURIComponent(source)}`, {
          method: "POST", credentials: "same-origin", signal: AbortSignal.timeout(12000),
        });
        const data = await response.json();
        if (!response.ok || !data.success || typeof data.url !== "string") throw new Error("Media access expired");
        source = data.url;
      } catch {
        if (generation === sourceGeneration) await recoverFromSourceError();
        return null;
      }
      if (generation !== sourceGeneration || !audio) return null;
    }
    if (source.startsWith("/api/music/url?") && customFetch) {
      patch({ status: "loading", error: null });
      try {
        const response = await customFetch(source, { signal: AbortSignal.timeout(12000) });
        const data = await response.json();
        if (!response.ok || !data.success || !data.url) throw new Error("No playable source");
        source = data.url;
      } catch {
        if (generation === sourceGeneration) await recoverFromSourceError();
        return null;
      }
      if (generation !== sourceGeneration || !audio) return null;
    }
    audio.src = source;
		bindMediaListeners(generation);
		patch({
			status: "loading",
			currentTime: queuedSeek ?? 0,
			duration:
				(track.duration && track.duration > 0
					? track.duration
					: knownDurations.get(track.id)) ?? 0,
			error: null,
		});
		return generation;
	}

	async function playLoadedSource(): Promise<void> {
		cancelAutoplayResume();
		playbackRequested = true;
		const attempt = ++playbackAttemptGeneration;
		if (currentPlaylist.length === 0) patch({ status: "loading", error: null });
		const generation = await ensureSource(attempt);
		if (generation === null && attempt === playbackAttemptGeneration) playbackRequested = false;
		if (
			attempt !== playbackAttemptGeneration ||
			generation === null ||
			generation !== sourceGeneration ||
			!audio
		) {
			return;
		}
		clearTimeout(loadTimeout);
		loadTimeout = setTimeout(() => {
			if (attempt === playbackAttemptGeneration && generation === sourceGeneration && playbackRequested) {
				void recoverFromSourceError();
			}
		}, 15000);
		try {
			await audio.play();
			if (
				attempt !== playbackAttemptGeneration ||
				generation !== sourceGeneration
			) {
				return;
			}
			clearTimeout(loadTimeout);
			patch({ status: "playing", error: null });
			// Load the rest only when it can be used, without delaying local playback.
			if (options.provider === "mixed") void initialize();
		} catch (error) {
			if (
				attempt !== playbackAttemptGeneration ||
				generation !== sourceGeneration
			) {
				return;
			}
			clearTimeout(loadTimeout);
			playbackRequested = false;
			if (isAutoplayError(error)) {
				patch({ status: "error", error: "autoplay-blocked" });
				if (typeof document !== "undefined") {
					const target = document;
					cancelAutoplayResume = () => {
						["pointerdown", "keydown", "touchstart", "click"].forEach(evt => target.removeEventListener(evt, resumeOnFirstInteraction, { capture: true }));
						cancelAutoplayResume = () => {};
					};
					const resumeOnFirstInteraction = (event: Event) => {
						// The control's own click/keyboard handler already requests playback.
						// Starting in capture would make the very first click pause it again.
						if (typeof Element !== "undefined" && event.target instanceof Element &&
							event.target.closest("[data-music-player], .floating-music-wrapper, audio, [data-audio-reader]")) {
							cancelAutoplayResume();
							return;
						}
						cancelAutoplayResume();
						if (state.status === "error" && state.error === "autoplay-blocked") {
							playLoadedSource().catch(() => {});
						}
					};
					["pointerdown", "keydown", "touchstart", "click"].forEach((evt) => {
						document.addEventListener(evt, resumeOnFirstInteraction, { capture: true, once: true });
					});
				}
				return;
			}
			await recoverFromSourceError();
		}
	}

	async function selectInternal(index: number): Promise<void> {
		playbackRequested = false;
		playbackAttemptGeneration += 1;
		if (
			!Number.isInteger(index) ||
			index < 0 ||
			index >= currentPlaylist.length
		) {
			patch({ status: "error", error: "invalid-track" });
			return;
		}
		const track = currentPlaylist[index];
		queuedSeek = null;
		const isSameLoadedSource =
			loadedIndex === index && Boolean(audio?.getAttribute("src"));
		if (audio) audio.pause();
		if (isSameLoadedSource && audio) {
			audio.currentTime = 0;
		} else {
			loadedIndex = -1;
		}
		const fallbackDuration =
			(track ? knownDurations.get(track.id) : undefined) ??
			(isSameLoadedSource
				? (audio ? finiteMediaValue(audio.duration) : 0) || state.duration
				: 0);
		patch({
			currentIndex: index,
			status: "idle",
			currentTime: 0,
			duration:
				track?.duration && track.duration > 0
					? track.duration
					: fallbackDuration,
			error: null,
		});
		await playLoadedSource();
	}

	async function recoverFromSourceError(): Promise<void> {
    clearTimeout(loadTimeout);
    playbackRequested = false;
    playbackAttemptGeneration += 1;
    sourceGeneration += 1;
    removeMediaListeners();
    if (audio) { audio.pause(); audio.removeAttribute("src"); }
    loadedIndex = -1;
    patch({ status: "error", error: "source-unavailable" });
  }

	async function advanceAfterEnded(): Promise<void> {
		const index = nextTrackIndex(
			state.currentIndex,
			currentPlaylist.length,
			state.mode,
			random,
		);
		await selectInternal(index);
	}

	return {
		initialize,
		getSnapshot: snapshot,
		subscribe(listener) {
			listeners.add(listener);
			listener(snapshot());
			let subscribed = true;
			return () => {
				if (!subscribed) return;
				subscribed = false;
				listeners.delete(listener);
			};
		},
		async play() {
			await playLoadedSource();
		},
		pause() {
			cancelAutoplayResume();
			clearTimeout(loadTimeout);
			playbackRequested = false;
			playbackAttemptGeneration += 1;
			// Invalidate a pending resolver without interrupting a loaded track.
			if (!audio?.getAttribute("src")) sourceGeneration += 1;
			if (!audio) return;
			audio.pause();
			patch({ status: state.currentTime > 0 ? "paused" : "ready", error: null });
		},
		async toggle() {
			if (state.status === "playing" || (playbackRequested && state.status === "loading")) this.pause();
			else await this.play();
		},
		async select(index) {
			await selectInternal(index);
		},
		async next() {
			if (!currentPlaylist.length) return;
			const mode = state.mode === "repeat-one" ? "sequence" : state.mode;
			const index = nextTrackIndex(
				state.currentIndex,
				currentPlaylist.length,
				mode,
				random,
			);
			await selectInternal(index);
		},
		async previous() {
			if (!currentPlaylist.length) return;
			if (audio && loadedIndex === state.currentIndex && audio.getAttribute("src") && audio.currentTime > 3) {
				queuedSeek = null;
				audio.currentTime = 0;
				patch({ currentTime: 0 });
				return;
			}
			const mode = state.mode === "repeat-one" ? "sequence" : state.mode;
			const index = previousTrackIndex(
				state.currentIndex,
				currentPlaylist.length,
				mode,
				random,
			);
			await selectInternal(index);
		},
		seek(seconds) {
			if (!Number.isFinite(seconds) || seconds < 0 || state.currentIndex < 0) return;
			// Dragging the slider must not start another URL resolver or a media transfer.
			const loaded = loadedIndex === state.currentIndex && audio?.getAttribute("src");
			const duration = (loaded && audio && finiteMediaValue(audio.duration)) || state.duration;
			const target = duration > 0 ? Math.min(seconds, duration) : seconds;
			if (audio && loaded && audio.readyState >= 1) {
				queuedSeek = null;
				audio.currentTime = target;
			} else {
				queuedSeek = target;
			}
			patch({ currentTime: target });
		},
		setVolume(value) {
			const volume = clampMusicVolume(value, state.volume);
			if (audio) audio.volume = volume;
			patch({ volume });
			persistVolume(volume);
		},
		setMuted(value) {
			if (audio) audio.muted = value;
			patch({ muted: value });
		},
		setMode(mode) {
			if (!PLAYBACK_MODES.includes(mode)) return;
			patch({ mode });
		},
		destroy() {
			cancelAutoplayResume();
			lifecycleGeneration += 1;
			sourceGeneration += 1;
			playbackAttemptGeneration += 1;
			playbackRequested = false;
			removeMediaListeners();
			if (audio) {
				audio.pause();
				audio.removeAttribute("src");
			}
			audio = null;
			initializePromise = null;
			metingFetched = false;
			loadedIndex = -1;
			queuedSeek = null;
			knownDurations.clear();
			currentPlaylist = Object.freeze(
				options.playlist.map((track) => Object.freeze({ ...track })),
			);
			const hasDestroyInitialTracks = currentPlaylist.length > 0;
			const hasDestroyMeting =
				(options.provider === "meting" || options.provider === "mixed") &&
				Boolean(options.meting?.id);
			state = {
				currentIndex: hasDestroyInitialTracks ? 0 : -1,
				status:
					!hasDestroyInitialTracks && hasDestroyMeting ? "loading" : "idle",
				currentTime: 0,
				duration: currentPlaylist[0]?.duration ?? 0,
				volume: state.volume,
				muted: false,
				mode: options.defaultMode,
				error:
					hasDestroyInitialTracks || hasDestroyMeting ? null : "empty-playlist",
			};
			emit();
		},
	};
}

// Cover optimization and expiring media signatures do not identify a song.
function resolveOptionsKey(options: ResolvedMusicOptions): string {
  const stableSource = (source: string) => source.replace(/(\/api\/(?:upload\/)?blob\/[^?]+)\?expires=\d+&signature=[a-f0-9]+/, "$1");
  return JSON.stringify({
    provider: options.provider, meting: options.meting,
    playlist: options.playlist.map(track => ({ id: track.id, source: stableSource(track.source) })),
  });
}

/** Stable controller: every island keeps the same handle and subscriptions,
 * including after navigation or a real playlist configuration change. */
export function createMusicController(dependencies: MusicRuntimeDependencies = {}) {
  let player: MusicRuntime | null = null;
  let optionsKey = "";
  let unsubscribe = () => {};
  const listeners = new Set<(snapshot: MusicSnapshot) => void>();
  const current = () => { if (!player) throw new Error("Music is not configured"); return player; };
  const controller: MusicRuntime = {
    initialize: () => current().initialize(),
    getSnapshot: () => current().getSnapshot(),
    subscribe(listener) { listeners.add(listener); listener(current().getSnapshot()); return () => { listeners.delete(listener); }; },
    play: () => current().play(), pause: () => current().pause(), toggle: () => current().toggle(),
    select: index => current().select(index), next: () => current().next(), previous: () => current().previous(),
    seek: seconds => current().seek(seconds), setVolume: value => current().setVolume(value),
    setMuted: value => current().setMuted(value), setMode: mode => current().setMode(mode),
    destroy() { unsubscribe(); player?.destroy(); player = null; optionsKey = ""; listeners.clear(); },
  };
  return {
    get(options: ResolvedMusicOptions) {
      const key = resolveOptionsKey(options);
      if (!player || key !== optionsKey) {
        const wasPlaying = player?.getSnapshot().status === "playing";
        unsubscribe(); player?.destroy();
        player = createMusicRuntime(options, dependencies); optionsKey = key;
        unsubscribe = player.subscribe(snapshot => { for (const listener of listeners) listener(snapshot); });
        if (wasPlaying) void player.play();
      }
      return controller;
    },
    pauseForClip() {
      const snapshot = player?.getSnapshot();
      if (snapshot && (snapshot.status === "playing" || snapshot.status === "loading" || snapshot.error === "autoplay-blocked")) {
        player?.pause();
      }
    },
    destroy: () => controller.destroy(),
  };
}

const sharedController = createMusicController();
if (typeof document !== "undefined") {
  document.addEventListener("play", event => {
    if (event.target instanceof HTMLAudioElement) sharedController.pauseForClip();
  }, true);
}
export function getMusicRuntime(options: ResolvedMusicOptions): MusicRuntime { return sharedController.get(options); }
export function destroyMusicRuntime(): void { sharedController.destroy(); }
