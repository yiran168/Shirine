<script lang="ts">
import IconButton from "@components/atoms/action/IconButton.svelte";
import ProgressIndicator from "@components/atoms/feedback/ProgressIndicator.svelte";
import Tooltip from "@components/atoms/overlay/Tooltip.svelte";
import Icon from "@iconify/svelte";
import { rememberRoomSource, formatTime } from "@utils/music/stage";
import I18nKey from "@i18n/i18nKey";
import { i18n } from "@i18n/translation";
import { url } from "@utils/url-utils";
import MusicLyrics from "./MusicLyrics.svelte";
import { getUserMenuText } from "@i18n/userMenu";
import { getCurrentLang } from "@i18n/current-language";
import { collapse } from "@utils/motion";
import { onMount, untrack } from "svelte";
import { hasRemotePlaylist, initialMusicSnapshot } from "@utils/music/initial-state";
import { type ResolvedMusicOptions } from "@/config/musicConfig";
import type {
	MusicErrorCode,
	MusicRuntime,
	MusicSnapshot,
	PlaybackMode,
} from "@/types/musicConfig";

interface Labels {
	previous: string;
	play: string;
	pause: string;
	next: string;
	mute: string;
	unmute: string;
	playbackMode: string;
	modeSequence: string;
	modeRepeatOne: string;
	modeShuffle: string;
	progress: string;
	volume: string;
	showPlaylist: string;
	hidePlaylist: string;
	empty: string;
	loading: string;
	nowPlaying: string;
	errors: Record<MusicErrorCode, string>;
}

interface Props {
	options: ResolvedMusicOptions;
	labels: Labels;
}

let { options, labels }: Props = $props();
let runtime = $state<MusicRuntime | null>(null);
const hasInitialTracks = $derived(options.playlist.length > 0);
const hasMeting = $derived(hasRemotePlaylist(options));

let snapshot = $state.raw<MusicSnapshot>(untrack(() => initialMusicSnapshot(options)));
let playlistOpen = $state(false);
let playlistVisited = $state(false);
const playlistId = "sidebar-music-playlist";

const modeLabels: Record<PlaybackMode, string> = $derived({
	sequence: labels.modeSequence,
	"repeat-one": labels.modeRepeatOne,
	shuffle: labels.modeShuffle,
});
const modeIcons: Record<PlaybackMode, string> = {
	sequence: "material-symbols:repeat-rounded",
	"repeat-one": "material-symbols:repeat-one-rounded",
	shuffle: "material-symbols:shuffle-rounded",
};

const playing = $derived(snapshot.status === "playing");
const canPause = $derived(playing || snapshot.pendingPlay);
const retry = $derived(snapshot.error === "source-unavailable");
const playHint = $derived(snapshot.error === "autoplay-blocked" ? labels.errors["autoplay-blocked"] : "");
const playLabel = $derived(retry ? getUserMenuText(getCurrentLang()).retrySong : canPause ? labels.pause : labels.play);
const loading = $derived(snapshot.status === "loading");
const hasTracks = $derived(snapshot.playlist.length > 0);
const currentTitle = $derived(
	snapshot.currentTrack?.title ?? (loading ? labels.loading : labels.empty),
);
const currentArtist = $derived(
	snapshot.currentTrack?.artist ?? (loading ? "..." : "—"),
);

const modeLabel = $derived(modeLabels[snapshot.mode]);
const modeIcon = $derived(modeIcons[snapshot.mode]);
const duration = $derived(Math.max(0, snapshot.duration));
let draggingSeek = $state(false);
let dragTime = $state<number | null>(null);
// The floating controls may initialize the shared player before this sidebar.
// Keep display-only image candidates local to this island in either mount order.
const localCovers = $derived(new Map(options.playlist.map(track => [track.id, track])));
const artwork = $derived.by(() => {
	const track = snapshot.currentTrack;
	if (!track) return null;
	const local = localCovers.get(track.id);
	return local?.source === track.source && local.cover ? local : track;
});
const coverUrl = $derived(artwork?.cover);
let coverFailed = $state(false);

$effect(() => {
	coverUrl;
	coverFailed = false;
});

function onCoverError(event: Event) {
	const image = event.currentTarget as HTMLImageElement;
	if (!image.isConnected || image.getAttribute("src") !== coverUrl) return;
	if (image.hasAttribute("srcset")) {
		image.removeAttribute("srcset");
		return;
	}
	coverFailed = true;
}

const currentEffectiveTime = $derived(
	draggingSeek && dragTime !== null ? dragTime : snapshot.currentTime,
);
const progressMax = $derived(duration > 0 ? duration : 1);
const progressRatio = $derived(
	duration > 0 ? Math.min(Math.max(currentEffectiveTime / duration, 0), 1) : 0,
);
const displayTime = $derived(formatTime(currentEffectiveTime));
const displayDuration = $derived(duration > 0 ? formatTime(duration) : "--:--");
const progressLabel = $derived(
	labels.progress
		.replace("{current}", displayTime)
		.replace("{duration}", displayDuration),
);
const volumeLabel = $derived(
	labels.volume.replace("{volume}", String(Math.round(snapshot.volume * 100))),
);
const liveMessage = $derived.by(() => {
	if (snapshot.error && snapshot.status === "error")
		return labels.errors[snapshot.error];
	if (snapshot.status === "loading") return labels.loading;
	if (snapshot.currentTrack && snapshot.status === "playing") {
		return labels.nowPlaying.replace("{title}", snapshot.currentTrack.title);
	}
	return "";
});

onMount(() => {
	let unsubscribe = () => {};
	let active = true;

	void import("@utils/music").then(({ getMusicRuntime }) => {
		if (!active) return;
		runtime = getMusicRuntime(options);
		unsubscribe = runtime.subscribe((next) => {
			snapshot = next;
		});
		// Mixed playlists can render local tracks without any network request.
		if (options.provider !== "mixed" || !hasInitialTracks || playlistOpen) void runtime.initialize();
	});

	return () => {
		active = false;
		unsubscribe();
	};
});

function cycleMode(): void {
	const modes: PlaybackMode[] = ["sequence", "repeat-one", "shuffle"];
	const index = modes.indexOf(snapshot.mode);
	runtime?.setMode(modes[(index + 1) % modes.length]);
}

function togglePlaylist(): void {
	playlistOpen = !playlistOpen;
	if (playlistOpen) {
		playlistVisited = true;
		void runtime?.initialize();
	}
}

function onProgressPointerDown(): void {
	draggingSeek = true;
}

function onProgressInput(event: Event): void {
	const val = Number((event.currentTarget as HTMLInputElement).value);
	dragTime = Number.isFinite(val) ? Math.max(0, val) : null;
}

function onProgressChange(event: Event): void {
	const val = Number((event.currentTarget as HTMLInputElement).value);
	draggingSeek = false;
	dragTime = null;
	if (Number.isFinite(val)) {
		runtime?.seek(Math.max(0, val));
	}
}

function onProgressPointerUp(event: PointerEvent): void {
	draggingSeek = false;
	const input = event.currentTarget as HTMLInputElement;
	const val = Number(input.value);
	dragTime = null;
	if (Number.isFinite(val)) {
		runtime?.seek(Math.max(0, val));
	}
}

function setVolume(event: Event): void {
	runtime?.setVolume(Number((event.currentTarget as HTMLInputElement).value));
}
</script>

	<div class="music-player" data-music-player>
		<div class="music-player__track">
			<div class={`music-player__cover${playing ? " music-player__cover--playing" : ""}`}>
				{#if artwork?.cover && !coverFailed}
					{#key coverUrl}
						<img
							src={artwork.cover}
							srcset={artwork.coverSrcset}
							sizes={artwork.coverSizes}
							width={artwork.coverWidth}
							height={artwork.coverHeight}
							alt=""
							loading="lazy"
							decoding="async"
							referrerpolicy="no-referrer"
							onerror={onCoverError}
						/>
					{/key}
				{:else}
					<Icon icon="material-symbols:music-note-rounded" aria-hidden="true" />
				{/if}
			</div>
			<div class="music-player__metadata">
				<strong><a class="room-link" href={url("/music/")} onclick={rememberRoomSource}
					title={i18n(I18nKey.musicRoom)} aria-label={i18n(I18nKey.musicRoom) + " · " + currentTitle}>{currentTitle}</a></strong>
				<span title={playHint ? currentArtist + " · " + playHint : currentArtist}>{playHint || currentArtist}</span>
				<div class="music-player__submeta">
					<div class="music-player__time-display" aria-hidden="true">
						<span>{displayTime}</span>
						<span class="music-player__time-separator">/</span>
						<span>{displayDuration}</span>
					</div>
					<div class="music-player__volume-inline">
						<Tooltip label={snapshot.muted ? labels.unmute : labels.mute} placement="top">
							<IconButton
								icon="material-symbols:volume-up-rounded"
								checkedIcon="material-symbols:volume-off-rounded"
								label={snapshot.muted ? labels.unmute : labels.mute}
								size="xsmall"
								toggle
								checked={snapshot.muted}
								onclick={() => runtime?.setMuted(!snapshot.muted)}
							/>
						</Tooltip>
						<div class="music-player__volume-slider-wrap">
							<input
								type="range"
								min="0"
								max="1"
								step="0.01"
								value={snapshot.volume}
								aria-label={volumeLabel}
								oninput={setVolume}
								class="music-player__volume-slider"
								style={`--vol-pct: ${Math.round(snapshot.volume * 100)}%`}
							/>
						</div>
					</div>
				</div>
			</div>
		</div>

		<div class="music-player__progress">
			<div class="music-player__progress-control">
				<ProgressIndicator
					variant="linear"
					wavy
					progress={progressRatio}
					amplitude={playing ? 1 : 0}
					label={progressLabel}
					ariaHidden
					showStop={false}
					showThumb
					class="music-player__progress-visual"
				/>
				<input
					type="range"
					min="0"
					max={progressMax}
					step="0.1"
					value={Math.min(currentEffectiveTime, progressMax)}
					disabled={duration <= 0 || !hasTracks}
					aria-label={progressLabel}
					onpointerdown={onProgressPointerDown}
					onpointerup={onProgressPointerUp}
					oninput={onProgressInput}
					onchange={onProgressChange}
				/>
			</div>
		</div>

		<div class="music-player__controls">
			<Tooltip label={modeLabel} placement="top">
				<IconButton
					icon={modeIcon}
					label={`${labels.playbackMode}: ${modeLabel}`}
					size="xsmall"
					disabled={!hasTracks}
					onclick={cycleMode}
				/>
			</Tooltip>
			<Tooltip label={labels.previous} placement="top">
				<IconButton
					icon="material-symbols:skip-previous-rounded"
					label={labels.previous}
					size="small"
					disabled={!hasTracks}
					onclick={() => void runtime?.previous()}
				/>
			</Tooltip>
			<Tooltip label={playHint || playLabel} placement="top">
				<IconButton
					icon={retry ? "material-symbols:refresh-rounded" : "material-symbols:play-arrow-rounded"}
					checkedIcon="material-symbols:pause-rounded"
					label={playLabel}
					variant="filled"
					size="medium"
					toggle
					checked={canPause}
					disabled={!hasTracks && !hasMeting}
					onclick={() => void runtime?.toggle()}
				/>
			</Tooltip>
			<Tooltip label={labels.next} placement="top">
				<IconButton
					icon="material-symbols:skip-next-rounded"
					label={labels.next}
					size="small"
					disabled={!hasTracks}
					onclick={() => void runtime?.next()}
				/>
			</Tooltip>
			<Tooltip label={playlistOpen ? labels.hidePlaylist : labels.showPlaylist} placement="top">
				<IconButton
					icon="material-symbols:queue-music-rounded"
					label={playlistOpen ? labels.hidePlaylist : labels.showPlaylist}
					size="xsmall"
					class="music-player__playlist-toggle"
					ariaExpanded={playlistOpen}
					ariaControls={playlistId}
					disabled={!hasTracks && !hasMeting}
					onclick={togglePlaylist}
				/>
			</Tooltip>
		</div>

		<MusicLyrics {snapshot} {runtime} {displayTime} />
		<div
			id={playlistId}
			class="music-player__playlist-panel"
			inert={!playlistOpen}
			aria-hidden={!playlistOpen}
			use:collapse={{ open: playlistOpen }}
		>
		{#if playlistVisited && hasTracks}
			<ol class="music-player__playlist">
				{#each snapshot.playlist as track, index (track.id)}
					<li>
						<button
							type="button"
							class={`music-player__playlist-item m3-state-layer${index === snapshot.currentIndex ? " music-player__playlist-item--current" : ""}`}
							aria-current={index === snapshot.currentIndex ? "true" : undefined}
							onclick={() => void runtime?.select(index)}
						>
							<span class="music-player__playlist-index" aria-hidden="true">
								{#if index === snapshot.currentIndex && playing}
									<Icon icon="material-symbols:play-arrow-rounded" />
								{:else}
									{index + 1}
								{/if}
							</span>
							<span class="music-player__playlist-copy">
								<strong>{track.title}</strong>
								{#if track.artist}<span>{track.artist}</span>{/if}
							</span>
							{#if track.duration}
								<time>{formatTime(track.duration)}</time>
							{/if}
						</button>
					</li>
				{/each}
			</ol>
		{:else if playlistVisited}
			<p class="music-player__empty">{loading ? labels.loading : labels.empty}</p>
		{/if}
	</div>

	{#if snapshot.error && !playHint && snapshot.status === "error"}
		<p class="music-player__error">{labels.errors[snapshot.error]}</p>
	{/if}
	<p class="sr-only" aria-live="polite" aria-atomic="true">{liveMessage}</p>
</div>


<style>
  .room-link { color:inherit; display:block; text-overflow:ellipsis; overflow:hidden; }
  .room-link:hover { color:var(--primary); text-decoration:underline; text-underline-offset:.18em; }
</style>
