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
import { listeningKey, listKey, readProgress, saveProgress } from "./listening";
import { nextTrackIndex, previousTrackIndex } from "./playlist";
import { watchBuffering } from "./buffering";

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
	waiting: () => void;
	playing: () => void;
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
	let queuedFromResume = false;
	const knownDurations = new Map<string, number>();
	let metingFetched = false;
	let mixedStart: number | undefined;
	let leaving: BeforeUnloadEvent | undefined;
	let cancelBuffering: (() => void) | undefined;
	let cancelAutoplayResume = () => {};

	const list = listKey(options);
	const firstTrack = options.returnMode === "first";
	if (firstTrack) saveProgress(getStorage,null);
	let saved = firstTrack ? null : readProgress(getStorage,list);
	let resumePending = !!saved;
	let lastWrite = -1;
	let heard = false;

	function restore(final: boolean) {
		if (!saved || !resumePending) return;
		const item = saved;
		const index = currentPlaylist.findIndex(track=>listeningKey(track) === item.track);
		if (index < 0 && !final && item.online && hasMeting) return;
		saved = null;
		const selected = currentPlaylist[index];
		if (!selected || (options.returnMode !== "restart" && selected.duration && item.seconds >= selected.duration - .4)) {
			resumePending = false;
			saveProgress(getStorage,null);
			return;
		}
		const duration = selected.duration || item.duration || 0;
		if (duration > 0) knownDurations.set(selected.id,duration);
		if (options.returnMode === "restart") {
			resumePending = false;
			state = { ...state,currentIndex:index,currentTime:0,duration,
				status:playbackRequested ? "loading" : "ready",error:null };
			return;
		}
		queuedSeek = item.seconds;
		queuedFromResume = true;
		state = { ...state,currentIndex:index,currentTime:item.seconds,duration,
			status:playbackRequested ? "loading" : "paused",error:null };
	}

	function savePosition(now: number, duration: number) {
		const track = currentPlaylist[state.currentIndex];
		if (firstTrack || !track) return;
		lastWrite = now;
		if (now < 1 || now > 86400 || (duration && duration - now < .4)) {
			saveProgress(getStorage,null);
			return;
		}
		saveProgress(getStorage,{list,track:listeningKey(track),seconds:Math.floor(now*10)/10,
			duration:duration > now && duration <= 86400 ? Math.ceil(duration*10)/10 : undefined,online:!!track.remoteId});
	}

	function remember(force = false) {
		if (firstTrack || !heard || !audio || audio.error || queuedSeek !== null || loadedIndex !== state.currentIndex || state.status==="error") return;
		const now = finiteMediaValue(audio.currentTime);
		if (!force && Math.abs(now-lastWrite)<5) return;
		savePosition(now, finiteMediaValue(audio.duration) || state.duration);
	}
	function forget() {
		queuedFromResume = false;
		resumePending = false;
		heard = false;
		saved = null;
		lastWrite = -1;
		saveProgress(getStorage,null);
	}
	let playingOnLeave = false;
	let pageHidden = false;
	// WebKit can keep sending timeupdate while the next document loads, even
	// though it already rejects fetches from this one. Listen only during
	// automatic playlist expansion. Never prompt or block navigation.
	const onLeaving = (event: BeforeUnloadEvent) => { leaving = event; };
	function stopExpansion() {
		mixedStart = undefined;
		leaving = undefined;
		if (typeof window !== "undefined") window.removeEventListener?.("beforeunload", onLeaving);
	}
	const onHide = () => {
		pageHidden = true;
		playingOnLeave = !!options.autoplay && playbackRequested &&
			(state.status === "playing" || state.status === "loading");
		remember(true);
	};
	const onReturn = (event: PageTransitionEvent) => {
		pageHidden = false;
		if (event.persisted) leaving = undefined;
		const restart = event.persisted && playingOnLeave && playbackRequested && audio?.paused;
		playingOnLeave = false;
		if (!restart) return;
		// History restores the existing player. Apply the same entry rule as a
		// fresh visit, without overriding a manual pause or a playing tab.
		if (firstTrack) void selectInternal(0);
		else if (options.returnMode === "restart") void selectInternal(state.currentIndex);
		else void playLoadedSource();
	};
	const visibility = () => { if (document.hidden) remember(true); };
	if (typeof window !== "undefined") {
		window.addEventListener?.("pagehide",onHide);
		window.addEventListener?.("pageshow",onReturn);
	}
	if (typeof window !== "undefined" && typeof document !== "undefined") document.addEventListener?.("visibilitychange",visibility);
	restore(false);
	if (saved?.online && hasMeting) void initialize();

	function snapshot(): MusicSnapshot {
		return Object.freeze({
			playlist: currentPlaylist,
			currentIndex: state.currentIndex,
			currentTrack: currentPlaylist[state.currentIndex] ?? null,
			status: state.status,
			pendingPlay: playbackRequested && state.status === "loading",
			resumePending,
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

	function stopBuffering(): void {
		cancelBuffering?.();
		cancelBuffering = undefined;
	}

	function beginBuffering(): void {
		if (!audio || !playbackRequested || cancelBuffering) return;
		const attempt = playbackAttemptGeneration;
		const source = sourceGeneration;
		cancelBuffering = watchBuffering(audio, () => {
			if (attempt === playbackAttemptGeneration && source === sourceGeneration && playbackRequested) {
				void recoverFromSourceError();
			}
		});
		if (state.status !== "loading") patch({ status: "loading", error: null });
	}

	function markPlaying(): void {
		// The first "playing" event and play() resolution can belong to time 0
		// while loadedmetadata has already started a seek to the saved position.
		if (!audio || audio.paused || audio.seeking || !playbackRequested) return;
		stopBuffering();
		heard = true;
		resumePending = false;
		if (state.status !== "playing") patch({ status: "playing", error: null });
	}

	function removeMediaListeners(): void {
		stopExpansion();
		stopBuffering();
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
			waiting: () => {
				if (isCurrent() && audio && !audio.paused && audio.readyState < 3) beginBuffering();
			},
			playing: () => {
				if (isCurrent() && audio && audio.readyState >= 2) markPlaying();
			},
			loadedmetadata: () => {
				if (!isCurrent() || !audio) return;
				const duration = finiteMediaValue(audio.duration);
				if (queuedSeek !== null) {
					try {
						if (queuedFromResume && duration > 0 && queuedSeek >= duration - .4) {
							audio.currentTime = 0;
							saveProgress(getStorage, null);
						} else audio.currentTime = duration > 0 ? Math.min(queuedSeek, duration) : queuedSeek;
					}
					catch { saveProgress(getStorage,null); }
					queuedFromResume = false;
					queuedSeek = null;
				}
				const track = currentPlaylist[state.currentIndex];
				if (track && duration > 0) knownDurations.set(track.id, duration);
				if (audio.seeking && !audio.paused) beginBuffering();
				const blocked = state.error === "autoplay-blocked";
				const status = playbackRequested
					? (cancelBuffering || audio.paused ? "loading" : "playing")
					: (audio.currentTime > 0 ? "paused" : "ready");
				patch({
					status: blocked ? "error" : status,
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
				if (!isCurrent() || !audio || audio.error || queuedSeek !== null || audio.seeking) return;
				const time = finiteMediaValue(audio.currentTime);
				patch({ currentTime: time });
				remember();
				// WebKit can resolve play() while discarding the old document.
				// Only expand a mixed list once local playback actually advances.
				if (mixedStart !== undefined && !pageHidden && (!leaving || leaving.defaultPrevented) &&
					playbackRequested && !audio.paused && state.status === "playing") {
					if (time < mixedStart) mixedStart = time;
					if (time - mixedStart >= .5) void initialize();
				}
			},
			play: () => {
				if (!isCurrent() || !audio) return;
				if (!playbackRequested) {
					audio.pause();
					return;
				}
				if (typeof document !== "undefined") {
					document.dispatchEvent?.(new Event("shirine:play-music"));
					for (const clip of document.querySelectorAll?.("audio") ?? []) {
						if (clip !== audio && !clip.paused) clip.pause();
					}
				}
			},
			pause: () => {
				if (!isCurrent() || !audio?.paused || state.status === "error") return;
				stopBuffering();
				remember(true);
				patch({ status: state.currentTime > 0 ? "paused" : "ready" });
			},
			ended: () => {
				if (!isCurrent() || !audio) return;
				if (audio.currentTime < 1) {
					void recoverFromSourceError();
					return;
				}
				playbackRequested = false;
				forget();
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
		// Explicit playlist requests and saved online tracks take priority.
		stopExpansion();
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
					} else if (saved) {
						// Mixed lists may still play locally. Do not erase the remote
						// checkpoint before another track actually starts playing.
						saved = null;
						resumePending = false;
						emit();
					}
					return;
				}
			}
			if (generation === lifecycleGeneration && saved) {
				restore(true);
				if (!resumePending && currentPlaylist.length) patch({ status: playbackRequested ? "loading" : "ready", error: null });
				else emit();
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
		if (currentPlaylist.length && !saved) prepareAudio();
		else await initialize();
		// A missing saved track falls back to the first available song. A pause or
		// manual selection made while waiting still cancels this attempt.
		if (lifecycle !== lifecycleGeneration || attempt !== playbackAttemptGeneration) return null;
		if (state.currentIndex < 0 || !currentPlaylist[state.currentIndex]) {
			if (state.error !== "source-unavailable") patch({ status: "error", error: "empty-playlist" });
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
		stopExpansion();
		cancelAutoplayResume();
		stopBuffering();
		playbackRequested = true;
		const attempt = ++playbackAttemptGeneration;
		if (currentPlaylist.length === 0 || saved || resumePending || state.error === "autoplay-blocked")
			patch({ status: "loading", error: null });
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
		beginBuffering();
		if (attempt !== playbackAttemptGeneration || generation !== sourceGeneration) return;
		if (options.provider === "mixed" && hasMeting && !metingFetched && !initializePromise &&
			typeof window !== "undefined") window.addEventListener?.("beforeunload", onLeaving);
		try {
			await audio.play();
			if (
				attempt !== playbackAttemptGeneration ||
				generation !== sourceGeneration
			) {
				return;
			}
			markPlaying();
			if (options.provider === "mixed" && hasMeting && !metingFetched &&
				!initializePromise && audio && !audio.paused && attempt === playbackAttemptGeneration) {
				mixedStart = queuedSeek ?? finiteMediaValue(audio.currentTime);
			} else stopExpansion();
		} catch (error) {
			if (
				attempt !== playbackAttemptGeneration ||
				generation !== sourceGeneration
			) {
				return;
			}
			stopExpansion();
			stopBuffering();
			playbackRequested = false;
			if (isAutoplayError(error)) {
				patch({ status: "error", error: "autoplay-blocked" });
				if (options.autoplay !== false && typeof document !== "undefined") {
					const target = document;
					// Wait until the browser has committed the click. Removing the blocked
					// notice on pointerdown can shorten a sidebar, scroll the document,
					// and move a different control under the pointer before release.
					const gestures = ["click", "keydown"] as const;
					cancelAutoplayResume = () => {
						gestures.forEach(evt => target.removeEventListener(evt, resumeOnFirstInteraction, { capture: true }));
						cancelAutoplayResume = () => {};
					};
					const resumeOnFirstInteraction = (event: Event) => {
						// Synthetic events and navigation keys cannot unlock audio.
						if (!event.isTrusted || (event instanceof KeyboardEvent && (event.repeat ||
							event.key === "Escape" || event.ctrlKey || event.metaKey || event.altKey))) return;
						// The sidebar, floating controls, music room and lyrics dialog
						// handle their own gestures. Resuming in capture would turn
						// a single play click into play followed by pause.
						if (typeof Element !== "undefined" && event.target instanceof Element &&
							event.target.closest("[data-music-controls], audio, [data-audio-reader], [data-video-card]")) {
							cancelAutoplayResume();
							return;
						}
						cancelAutoplayResume();
						if (state.status === "error" && state.error === "autoplay-blocked") {
							playLoadedSource().catch(() => {});
						}
					};
					gestures.forEach((evt) => {
						target.addEventListener(evt, resumeOnFirstInteraction, { capture: true });
					});
				}
				return;
			}
			await recoverFromSourceError();
		}
	}

	async function selectInternal(index: number): Promise<void> {
		stopBuffering();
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
		forget();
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
		cancelAutoplayResume();
		playbackRequested = false;
		playbackAttemptGeneration += 1;
		sourceGeneration += 1;
		removeMediaListeners();

		// A failed transfer or URL refresh does not mean the track finished.
		// Preserve the pending seek even when the browser has reset currentTime.
		const loaded = audio && loadedIndex === state.currentIndex && audio.getAttribute("src");
		const offset = queuedSeek ?? ((loaded && audio && finiteMediaValue(audio.currentTime)) || state.currentTime);
		const duration = (loaded && audio && finiteMediaValue(audio.duration)) || state.duration;
		const usable = offset >= 1 && offset <= 86400 && (!duration || offset < duration - .4);
		if (usable) savePosition(offset,duration);
		queuedSeek = usable ? offset : null;
		queuedFromResume = resumePending = usable;
		heard = false;
		if (audio) {
			audio.pause();
			audio.removeAttribute("src");
			// Drop an outstanding range transfer before the user retries.
			audio.load();
		}
		loadedIndex = -1;
		patch({ status: "error", currentTime: queuedSeek ?? 0, error: "source-unavailable" });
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
			stopExpansion();
			cancelAutoplayResume();
			stopBuffering();
			playbackRequested = false;
			playbackAttemptGeneration += 1;
			// Invalidate a pending resolver without interrupting a loaded track.
			if (!audio?.getAttribute("src")) sourceGeneration += 1;
			if (!audio) return;
			audio.pause();
			// A pause can precede the next timeupdate, especially on mobile.
			const currentTime = loadedIndex === state.currentIndex && queuedSeek === null
				? finiteMediaValue(audio.currentTime) : state.currentTime;
			remember(true);
			patch({ currentTime, status: currentTime > 0 ? "paused" : "ready", error: null });
		},
		async toggle() {
			if (state.status === "playing" || (playbackRequested && state.status === "loading")) this.pause();
			else await this.play();
		},
		async select(index) {
			if (resumePending && !saved && index === state.currentIndex) return playLoadedSource();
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
				savePosition(0,state.duration);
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
			queuedFromResume = false;
			// Dragging the slider must not start another URL resolver or a media transfer.
			const loaded = loadedIndex === state.currentIndex && audio?.getAttribute("src");
			const duration = (loaded && audio && finiteMediaValue(audio.duration)) || state.duration;
			const target = duration > 0 ? Math.min(seconds, duration) : seconds;
			if (mixedStart !== undefined) mixedStart = target;
			if (audio && loaded && audio.readyState >= 1) {
				queuedSeek = null;
				audio.currentTime = target;
			} else {
				queuedSeek = target;
			}
			// An explicit seek is intentional even on a paused return visit
			// before metadata loads. Never wait for a play event to store it.
			if (!saved) {
				savePosition(target,duration);
				if (!heard) resumePending = target >= 1;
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
			remember(true);
			if (typeof window!=="undefined") {
				window.removeEventListener?.("pagehide",onHide);
				window.removeEventListener?.("pageshow",onReturn);
			}
			if (typeof window!=="undefined" && typeof document!=="undefined") document.removeEventListener?.("visibilitychange",visibility);
			saved=null;
			queuedFromResume = resumePending = heard = false;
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
    playlist: options.playlist.map(track => ({ id: track.id, source: stableSource(track.source), hasLyrics: track.hasLyrics })),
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
        // The first mounted control owns the visit, regardless of hydration
        // order. Later controls and in-site navigation respect a manual pause.
        const startOnEntry = !player && options.autoplay === true;
        const previous = player?.getSnapshot();
        const wasPlaying = previous?.status === "playing" || previous?.pendingPlay;
        unsubscribe(); player?.destroy();
        player = createMusicRuntime(options, dependencies); optionsKey = key;
        unsubscribe = player.subscribe(snapshot => { for (const listener of listeners) listener(snapshot); });
        if (wasPlaying || startOnEntry) void player.play();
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
  document.addEventListener("shirine:play-video", () => sharedController.pauseForClip());
  document.addEventListener("play", event => {
    if (event.target instanceof HTMLAudioElement) sharedController.pauseForClip();
  }, true);
}
export function getMusicRuntime(options: ResolvedMusicOptions): MusicRuntime { return sharedController.get(options); }
export function destroyMusicRuntime(): void { sharedController.destroy(); }
