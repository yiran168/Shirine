<script lang="ts">
import { rememberRoomSource } from "@utils/music/stage";
import I18nKey from "@i18n/i18nKey";
import { i18n } from "@i18n/translation";
import { url } from "@utils/url-utils";
import Icon from "@iconify/svelte";
import { getUserMenuText } from "@i18n/userMenu";
import { getCurrentLang } from "@i18n/current-language";
const copy = getUserMenuText(getCurrentLang());
import { onMount, untrack } from "svelte";
import { initialMusicSnapshot } from "@utils/music/initial-state";
import type { ResolvedMusicOptions } from "@/config/musicConfig";
import type { MusicRuntime, MusicSnapshot } from "@/types/musicConfig";

interface Props {
	options: ResolvedMusicOptions;
}

let { options }: Props = $props();

let runtime = $state<MusicRuntime | null>(null);
let snapshot = $state.raw<MusicSnapshot>(untrack(() => initialMusicSnapshot(options)));
let showControls = $state(false);
let playButton: HTMLButtonElement;
const controlsId = $props.id();

const playing = $derived(snapshot.status === "playing");
const canPause = $derived(playing || snapshot.pendingPlay);
const retry = $derived(snapshot.error === "source-unavailable");
const currentTitle = $derived(snapshot.currentTrack?.title || "Shirine 音乐");
const currentArtist = $derived(snapshot.currentTrack?.artist || "");

function togglePlay() {
	void runtime?.toggle();
}

function buttonKeys(event: KeyboardEvent) {
	if (event.key !== "Escape") return;
	playButton?.focus();
	showControls = false;
}

function nextTrack(e?: MouseEvent) {
	if (e) e.stopPropagation();
	runtime?.next();
}

function prevTrack(e?: MouseEvent) {
	if (e) e.stopPropagation();
	runtime?.previous();
}

onMount(() => {
	let unsubscribe = () => {};
	let active = true;
	const dismiss = (event: PointerEvent) => {
		if (!(event.target instanceof Node) || !playButton?.parentElement?.contains(event.target)) showControls = false;
	};
	document.addEventListener("pointerdown", dismiss);

	void import("@utils/music").then(({ getMusicRuntime }) => {
		if (!active) return;
		const rt = getMusicRuntime(options);
		runtime = rt;
		unsubscribe = rt.subscribe((next) => {
			snapshot = next;
		});
	});

	return () => {
		active = false;
		unsubscribe();
		document.removeEventListener("pointerdown", dismiss);
	};
});
</script>

<div
	class="floating-music-wrapper relative pointer-events-auto select-none"
	role="group" aria-label={currentTitle}
	onmouseenter={() => (showControls = true)}
	onmouseleave={() => (showControls = false)}
	onfocusin={() => (showControls = true)}
	onfocusout={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node)) showControls = false; }}
>
	<!-- 主悬浮音乐控制按钮（含播放状态、跳动动效） -->
	<button
		type="button"
		bind:this={playButton}
		onkeydown={buttonKeys}
		onclick={togglePlay}
		class="floating-music-btn w-11 h-11 sm:w-12 sm:h-12 rounded-full shadow-lg border border-[var(--outline-variant)]/30 flex items-center justify-center transition-all duration-300 relative overflow-hidden group active:scale-95 {playing ? 'bg-primary text-on-primary shadow-primary/30' : 'bg-[var(--surface-container-high)] text-[var(--on-surface)] hover:bg-[var(--surface-container-highest)]'}"
		title={retry ? copy.retrySong + " · " + currentTitle : snapshot.pendingPlay ? "正在加载，点击暂停" : snapshot.error === "autoplay-blocked" ? copy.playAfterBlock + " · " + currentTitle : snapshot.resumePending && snapshot.currentTime ? copy.resumeSong + " · " + currentTitle : playing ? `正在播放 ${currentTitle} (点击暂停)` : "音乐播放器 (点击播放)"}
		aria-label={retry ? copy.retrySong : canPause ? "暂停音乐" : snapshot.error === "autoplay-blocked" ? copy.playAfterBlock : snapshot.resumePending && snapshot.currentTime ? copy.resumeSong : "播放音乐"}
		aria-expanded={showControls}
		aria-controls={controlsId}
	>
		{#if retry}
			<Icon icon="material-symbols:refresh-rounded" class="text-2xl" />
		{:else if snapshot.pendingPlay}
			<Icon icon="material-symbols:pause-rounded" class="text-2xl" />
		{:else if playing}
			<!-- 音乐播放中的跳动动效：4 条声波跳跃波柱 -->
			<div class="music-wave-bars flex items-center justify-center gap-[2.5px] h-5 w-5">
				<span class="wave-bar wave-1"></span>
				<span class="wave-bar wave-2"></span>
				<span class="wave-bar wave-3"></span>
				<span class="wave-bar wave-4"></span>
			</div>
		{:else}
			<Icon icon="material-symbols:music-note-rounded" class="text-2xl transition-transform group-hover:scale-110" />
		{/if}
	</button>
	<div id={controlsId} class="music-expanded" class:music-expanded--open={showControls} inert={!showControls}>
		<div class="music-info-pill" role="group" aria-label="歌曲信息和切歌控制">
			<button type="button" class="music-skip m3-state-layer" disabled={!snapshot.playlist.length} onkeydown={buttonKeys} onclick={prevTrack} aria-label="上一首" title="上一首">
				<Icon icon="material-symbols:skip-previous-rounded" class="text-xl" />
			</button>
			<a class="music-track-info" href={url("/music/")} onclick={rememberRoomSource} onkeydown={buttonKeys}
				aria-label={i18n(I18nKey.musicRoom) + " · " + currentTitle} title={i18n(I18nKey.musicRoom)}>
				<span class="block truncate text-primary font-bold">{currentTitle}</span>
				{#if currentArtist}<span class="block truncate text-[var(--on-surface-variant)]">{currentArtist}</span>{/if}
			</a>
			<button type="button" class="music-skip m3-state-layer" disabled={!snapshot.playlist.length} onkeydown={buttonKeys} onclick={nextTrack} aria-label="下一首" title="下一首">
				<Icon icon="material-symbols:skip-next-rounded" class="text-xl" />
			</button>
		</div>
	</div>
</div>

<style>
	.floating-music-wrapper {
		pointer-events: auto;
	}
	.floating-music-btn { min-width: 44px; min-height: 44px; }
	.music-expanded {
		position: absolute;
		right: 100%;
		top: 50%;
		width: min(208px, calc(100vw - 6.5rem));
		padding-right: 8px;
		box-sizing: border-box;
		opacity: 0;
		visibility: hidden;
		pointer-events: none;
		transform-origin: right center;
		transform: translate(9px, -50%) scale(.97);
		transition: opacity 110ms, transform 140ms var(--control-out), visibility 0s 140ms;
	}
	.music-expanded--open {
		opacity: 1;
		visibility: visible;
		pointer-events: auto;
		transform: translate(0, -50%);
		transition: opacity 135ms, transform 230ms var(--control-return), visibility 0s;
	}
	.music-info-pill { display: flex; align-items: center; gap: 4px; padding: 4px; border-radius: 999px; background: var(--surface-container-high); color: var(--on-surface); border: 1px solid var(--outline-variant); box-shadow: var(--m3e-elevation-2); }
	.music-skip { flex: 0 0 44px; width: 44px; height: 44px; display: grid; place-items: center; border-radius: 50%; color: var(--on-surface-variant); cursor: pointer; }
	.music-track-info { display:flex; flex-direction:column; justify-content:center; min-height:44px; border-radius:.5rem; flex: 1; min-width: 0; font-size: 11px; line-height: 1.5; }
	.music-track-info:hover span:first-child { text-decoration:underline; text-underline-offset:2px; }
	.wave-bar {
		display: inline-block;
		width: 2.5px;
		height: 16px;
		background-color: currentColor;
		border-radius: 9999px;
		transform: scaleY(var(--crest));
	}
	.wave-1 { --crest: .86; --beat: -.45s; }
	.wave-2 { --crest: 1; --beat: -.76s; }
	.wave-3 { --crest: 1.12; --beat: -.08s; }
	.wave-4 { --crest: .74; --beat: -.89s; }
	@media (prefers-reduced-motion: no-preference) {
		:global(html:not(.motion-reduced)) .wave-bar {
			animation: music-beat .78s ease-in-out var(--beat) infinite alternate;
		}
	}
	@keyframes music-beat {
		from { transform: scaleY(.28); }
		to { transform: scaleY(var(--crest)); }
	}
</style>
