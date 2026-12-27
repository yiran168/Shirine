<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import Icon from "@iconify/svelte";
  import I18nKey from "@i18n/i18nKey";
  import { i18n } from "@i18n/translation";
  import { url } from "@utils/url-utils";
  import type { ResolvedMusicOptions } from "@/config/musicConfig";
  import type { MusicRuntime, MusicSnapshot, PlaybackMode } from "@/types/musicConfig";
  import { playbackAction } from "@utils/music/controls";
  import { initialMusicSnapshot } from "@utils/music/initial-state";
  import { activeLyric, loadLyrics, type LyricLine } from "@utils/music/lyrics";
  import { filterPlaylist, formatTime, roomSource } from "@utils/music/stage";

  let { options }: { options: ResolvedMusicOptions } = $props();
  let player = $state<MusicRuntime>();
  let snapshot = $state.raw<MusicSnapshot>(untrack(() => initialMusicSnapshot(options)));
  let filter = $state(""), back = $state(""), failedCover = $state("");
  let input = $state<HTMLInputElement>();
  let list = $state<HTMLDivElement>();
  let dialog: HTMLDialogElement;
  let panel = $state<HTMLDivElement>();
  let fullscreen = $state(false), loading = $state(false), follow = $state(true);
  let lines = $state.raw<LyricLine[]>([]);
  const current = $derived(snapshot.currentTrack);
  const tracks = $derived(snapshot.playlist);
  const entries = $derived(filterPlaylist(tracks,filter));
  const action = $derived(playbackAction(snapshot));
  const playIcon = $derived(action === I18nKey.musicPause ? "material-symbols:pause-rounded"
    : action === I18nKey.musicRetry ? "material-symbols:refresh-rounded" : "material-symbols:play-arrow-rounded");
  const progress = $derived(formatTime(snapshot.currentTime));
  const duration = $derived(snapshot.duration > 0 ? formatTime(snapshot.duration) : "–:––");
  const seekLabel = $derived(i18n(I18nKey.musicProgress).replace("{current}",progress).replace("{duration}",duration));
  const hasLines = $derived(!!current?.hasLyrics && !current.remoteId && !current.lyricsId);
  const active = $derived(activeLyric(lines,snapshot.currentTime));

  const modes: PlaybackMode[] = ["sequence","repeat-one","shuffle"];
  const labels = {
    sequence: i18n(I18nKey.musicModeSequence), "repeat-one": i18n(I18nKey.musicModeRepeatOne), shuffle: i18n(I18nKey.musicModeShuffle),
  };
  const icons = {
    sequence:"material-symbols:repeat-rounded","repeat-one":"material-symbols:repeat-one-rounded",shuffle:"material-symbols:shuffle-rounded",
  };
  const errors = {
    "empty-playlist":i18n(I18nKey.musicErrorEmptyPlaylist), "source-unavailable":i18n(I18nKey.musicErrorSourceUnavailable),
    "autoplay-blocked":i18n(I18nKey.musicErrorAutoplayBlocked),"invalid-track":i18n(I18nKey.musicErrorInvalidTrack),
  };

  onMount(() => {
    back = roomSource();
    let live = true;
    let stop = () => {};
    void import("@utils/music").then(({ getMusicRuntime }) => {
      if (!live) return;
      player = getMusicRuntime(options);
      stop = player.subscribe(value => { snapshot = value; });
      void player.initialize();
    });
    return () => { live = false; stop(); dialog?.close(); };
  });

  // The stage only asks for lyrics attached to this site's configured library.
  $effect(() => {
    lines = [];
    loading = false;
    follow = true;
    if (!fullscreen || !current || !hasLines) return;
    const controller = new AbortController();
    loading = true;
    void loadLyrics(current, controller.signal).then(result => {
      if (!controller.signal.aborted) lines = result;
    }).catch(() => {}).finally(() => {
      if (!controller.signal.aborted) loading = false;
    });
    return () => controller.abort();
  });

  $effect(() => {
    const index = active;
    const parent = panel;
    if (!fullscreen || !follow || !parent || !lines.length || index < 0) return;
    const frame = requestAnimationFrame(() => {
      const row = parent.children[index] as HTMLElement | undefined;
      if (row) parent.scrollTop = row.offsetTop - (parent.clientHeight - row.offsetHeight) / 2;
    });
    return () => cancelAnimationFrame(frame);
  });

  function openLyrics() {
    dialog.showModal();
    fullscreen = true;
  }

  async function revealCurrent() {
    filter = "";
    await tick();
    if (!list) return;
    const button = list.querySelector<HTMLButtonElement>("[aria-current=true]");
    if (button) {
      button.focus({preventScroll:true});
      list.scrollTop = button.offsetTop - (list.clientHeight-button.offsetHeight)/2;
    }
  }
</script>

{#snippet playerControls()}
  <div class="seek">
    <time>{progress}</time>
    <input type="range" min="0" max={snapshot.duration || 1} step=".1" value={snapshot.currentTime}
      disabled={!snapshot.duration} aria-label={seekLabel} aria-valuetext={seekLabel}
      oninput={event => player?.seek(event.currentTarget.valueAsNumber)}/>
    <time>{duration}</time>
  </div>
  <div class="controls">
    <button class="icon m3-state-layer" type="button" aria-label={labels[snapshot.mode]} title={labels[snapshot.mode]}
      onclick={() => player?.setMode(modes[(modes.indexOf(snapshot.mode)+1)%modes.length])}>
      <Icon icon={icons[snapshot.mode]} width="21"/>
    </button>
    <button class="icon m3-state-layer" type="button" disabled={!tracks.length} aria-label={i18n(I18nKey.musicPrevious)}
      onclick={() => void player?.previous()}><Icon icon="material-symbols:skip-previous-rounded" width="27"/></button>
    <button class="icon main m3-state-layer" type="button" disabled={!player || !current}
      aria-label={i18n(action)} title={i18n(action)}
      onclick={() => void player?.toggle()}>
      <Icon icon={playIcon} width="32"/>
    </button>
    <button class="icon m3-state-layer" type="button" disabled={!tracks.length} aria-label={i18n(I18nKey.musicNext)}
      onclick={() => void player?.next()}><Icon icon="material-symbols:skip-next-rounded" width="27"/></button>
    <button type="button" class="icon m3-state-layer" aria-label={snapshot.muted ? i18n(I18nKey.musicUnmute) : i18n(I18nKey.musicMute)}
      onclick={() => player?.setMuted(!snapshot.muted)}>
      <Icon icon={snapshot.muted ? "material-symbols:volume-off-rounded" : "material-symbols:volume-up-rounded"} width="21"/>
    </button>
  </div>
  {#if snapshot.error}<p role="status" class="issue">{errors[snapshot.error]}</p>{/if}
{/snippet}

<section class="stage card-base" data-music-stage data-music-controls>
  <header>
    <a class="back m3-state-layer" href={back || url("/")}>
      <Icon icon="material-symbols:arrow-back-rounded" width="20"/>
      {back ? i18n(I18nKey.musicBack) : i18n(I18nKey.backToHome)}
    </a>
    <h1>{i18n(I18nKey.musicRoom)}</h1>
  </header>
  <div class="body">
    {#if current}
      <div class="now">
        <div class="sleeve" class:playing={snapshot.status === "playing"}>
          {#if current.cover && failedCover !== current.cover}
            {@const src = current.cover}
            <img {src} alt="" decoding="async" referrerpolicy="no-referrer" onerror={() => failedCover = src} />
          {:else}
            <div class="vinyl" aria-hidden="true"><div><Icon icon="material-symbols:music-note-rounded" width="36"/></div></div>
          {/if}
        </div>
        <div class="name">
          <h2>{current.title}</h2>
          {#if current.artist}<p>{current.artist}</p>{/if}
        </div>
        {@render playerControls()}
        {#if hasLines}
          <button type="button" class="lyrics m3-state-layer" onclick={openLyrics}>
            <Icon icon="material-symbols:fullscreen-rounded" width="21"/>{i18n(I18nKey.musicStageLyrics)}
          </button>
        {:else}
          <p class="absent">{i18n(I18nKey.musicStageEmpty)}</p>
        {/if}
      </div>
    {/if}

    <div class="library" class:empty={!current}>
      <div class="tools">
        <h2>{i18n(I18nKey.musicStageQueue)} <small>{filter ? entries.length + " / " : ""}{tracks.length}</small></h2>
        {#if current}
          <button type="button" class="icon m3-state-layer" title={i18n(I18nKey.musicStageFind)}
            aria-label={i18n(I18nKey.musicStageFind)} onclick={revealCurrent}>
            <Icon icon="material-symbols:my-location-rounded" width="21"/>
          </button>
        {/if}
      </div>
      {#if tracks.length}
        <label class="search">
          <Icon icon="material-symbols:search-rounded" width="21"/>
          <input type="search" maxlength="120" bind:this={input} bind:value={filter}
            placeholder={i18n(I18nKey.musicFilter)} aria-label={i18n(I18nKey.musicFilter)}/>
        </label>
        <div class="list" bind:this={list}>
          {#each entries as {track,index} (index)}
            <button type="button" class="row m3-state-layer" aria-current={index === snapshot.currentIndex ? "true" : undefined}
              onclick={() => void (index === snapshot.currentIndex ? player?.toggle() : player?.select(index))}>
              <span class="index">
                {#if index === snapshot.currentIndex}
                  <Icon icon={playIcon} width="22"/>
                {:else}{index+1}{/if}
              </span>
              <span class="info"><strong>{track.title}</strong>{#if track.artist}<small>{track.artist}</small>{/if}</span>
              {#if track.duration}<time>{formatTime(track.duration)}</time>{/if}
            </button>
          {:else}
            <div class="message"><p role="status">{i18n(I18nKey.musicNotFound)}</p>
              <button class="lyrics m3-state-layer" type="button" onclick={() => { filter = ""; input?.focus(); }}>{i18n(I18nKey.clear)}</button>
            </div>
          {/each}
        </div>
      {:else}
        <div class="message">
          <p role="status">{snapshot.status === "loading" ? i18n(I18nKey.musicLoading) : snapshot.error ? errors[snapshot.error] : i18n(I18nKey.musicEmpty)}</p>
          {#if snapshot.status !== "loading"}
            <button type="button" class="lyrics m3-state-layer" onclick={() => void player?.initialize()}>{i18n(I18nKey.musicStageRetry)}</button>
          {/if}
        </div>
      {/if}
    </div>
  </div>
</section>

<dialog bind:this={dialog} data-music-controls aria-label={i18n(I18nKey.musicStageLyrics)} onclose={() => fullscreen = false}>
  {#if fullscreen}
    <div class="sheet">
      <header>
        <div><h2>{current?.title}</h2>{#if current?.artist}<p>{current.artist}</p>{/if}</div>
        <button class="icon m3-state-layer" type="button" aria-label={i18n(I18nKey.close)}
          onclick={() => dialog.close()}><Icon icon="material-symbols:close-rounded" width="26"/></button>
      </header>
      {#if !lines.length}
        <p class="message" role="status">{i18n(loading ? I18nKey.musicLyricsLoading : I18nKey.musicStageEmpty)}</p>
      {:else}
        <!-- svelte-ignore a11y_no_noninteractive_tabindex (plain lyrics need keyboard scrolling) -->
        <div class="lines" role="region" aria-label={i18n(I18nKey.musicStageLyrics)}
          tabindex={lines[0].at === null ? 0 : undefined} bind:this={panel}
          onwheel={() => follow = false} ontouchmove={() => follow = false}>
          {#each lines as line}
            {#if line.at !== null}
              <button type="button" aria-current={line.at === lines[active]?.at ? "true" : undefined}
                onclick={() => { player?.seek(line.at ?? 0); follow = true; }}>{line.text}</button>
            {:else}
              <p>{line.text}</p>
            {/if}
          {/each}
        </div>
      {/if}
      <footer>
        {#if !follow && lines[0]?.at != null}
          <button class="lyrics m3-state-layer" type="button" onclick={() => follow = true}>{i18n(I18nKey.musicStageFollow)}</button>
        {/if}
        {@render playerControls()}
      </footer>
    </div>
  {/if}
</dialog>


<style>
  .stage, dialog { color:var(--on-surface); }
  .stage { container-type:inline-size; padding:clamp(.9rem,2vw,1.65rem); }
  header,.tools,.controls,.back,.icon,.lyrics,.seek,.search { display:flex; align-items:center; gap:.5rem; }
  .tools,header { justify-content:space-between; }
  .stage > header { margin-bottom:1.2rem; padding-bottom:.72rem; border-bottom:1px solid var(--outline-variant); flex-direction:row-reverse; }
  h1 { font-size:1.26rem; font-weight:690; }
  h2 { font-size:1.08rem; font-weight:650; line-height:1.4; overflow-wrap:anywhere; }
  .body { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1.1fr); gap:1.65rem; }
  .back,button { border-radius:999px; min-height:44px; cursor:pointer; }
  .back,.lyrics { color:var(--primary); font-size:.88rem; font-weight:580; padding-inline:.83rem; }
  .lyrics { justify-content:center; background:var(--secondary-container); color:var(--on-secondary-container); margin:.6rem auto 0; }
  .now { background:linear-gradient(156deg,color-mix(in srgb,var(--primary) 11%,transparent),transparent 70%),var(--surface-container-low);
    border-radius:1.45rem; align-self:start; padding:1.35rem clamp(.65rem,2.8cqw,1.65rem) 1rem; text-align:center; }
  .sleeve { width:clamp(9rem,26cqw,16rem); aspect-ratio:1; margin:0 auto; }
  .sleeve img { width:100%; height:100%; object-fit:cover; border-radius:1.45rem; box-shadow:var(--m3e-elevation-2); }
  .vinyl,.vinyl div { display:grid; place-items:center; border-radius:50%; }
  .vinyl { aspect-ratio:1; color:var(--on-primary-container); background:
    repeating-radial-gradient(circle,transparent 0 2px,#fff1 2.5px 3px),
    conic-gradient(from .32turn,#1c2538,#526077 14%,#1e2639 31%,#283048 50%,#526077 64%,#20293d 81%,#1c2538);
    box-shadow:var(--m3e-elevation-2); }
  .vinyl div { background:var(--primary-container); width:43%; aspect-ratio:1; }
  .name { margin:1.2rem auto .4rem; }
  .name h2 { font-size:1.24rem; }
  p,small,time,.index { color:var(--on-surface-variant); overflow-wrap:anywhere; }
  .name p,.sheet header p { font-size:.9rem; margin-top:.2rem; }
  .absent,.issue { font-size:.82rem; margin:.95rem 0 .5rem; }
  .seek { gap:.72rem; margin:.15rem auto .3rem; }
  time,small,.index { font-size:.78rem; font-variant-numeric:tabular-nums; }
  time { flex-shrink:0; }
  input { min-width:0; flex:1; outline:none; background:transparent; height:44px; }
  input[type=range] { accent-color:var(--primary); cursor:pointer; width:100%; }
  input[type=range]:focus-visible,.search:focus-within { outline:2px solid var(--primary); outline-offset:2px; }
  .controls,.icon { justify-content:center; }
  .controls { gap:clamp(.08rem,1cqw,.85rem); }
  .icon { flex:none; width:44px; height:44px; }
  .main { width:56px; height:56px; background:var(--primary); color:var(--on-primary); }
  button:disabled { opacity:.5; cursor:default; }
  .library { min-width:0; }
  .empty { grid-column:1/-1; }
  .tools small { font-weight:500; margin-inline-start:.35rem; }
  .search { background:var(--surface-container); color:var(--on-surface-variant); padding-inline:1rem; border-radius:2rem; margin:.55rem 0 .8rem; }
  .search input { font-size:1rem; color:var(--on-surface); width:100%; }
  .list,.lines { position:relative; overflow-y:auto; scrollbar-width:thin; overscroll-behavior:contain; }
  .list { max-height:clamp(19rem,44cqw,26rem); }
  .row { display:flex; align-items:center; gap:.6rem; text-align:start; width:100%; padding:.75rem .8rem; border-radius:1rem; }
  .row[aria-current] { background:var(--primary-container); color:var(--on-primary-container); }
  .row[aria-current] :is(.index,time,small) { color:inherit; }
  .index { width:1.65rem; display:grid; place-items:center; }
  .info { min-width:0; flex:1; display:grid; gap:.17rem; }
  .info > * { overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }
  .info strong { font-size:.94rem; font-weight:600; }
  .message { align-self:center; text-align:center; padding:1.3rem 0; }
  dialog { margin:0; inset:0; width:100%; max-width:none; height:100dvh; max-height:none; background:var(--surface); padding:0; }
  :global(html:has(dialog[open] .sheet)) { overflow:hidden; }
  .sheet { max-width:56rem; margin:auto; height:100%; display:grid; grid-template-rows:auto minmax(5rem,1fr) auto; gap:1rem;
    padding:max(1rem,env(safe-area-inset-top)) clamp(1rem,4vw,3rem) max(1rem,env(safe-area-inset-bottom)); }
  .sheet header h2 { max-height:3em; overflow:hidden; }
  .lines { padding-block:20dvh; text-align:center; }
  .lines button,.lines p { display:block; width:100%; padding:.68rem; font-size:clamp(1rem,2vw,1.45rem); line-height:1.6;
    color:var(--on-surface-variant); overflow-wrap:anywhere; }
  .lines button[aria-current],.lines button:hover { color:var(--primary); }
  .lines button[aria-current] { font-weight:720; }
  footer { width:min(36rem,100%); margin:auto; }
  @media (prefers-reduced-motion:no-preference) {
    .playing .vinyl { animation:spin 20s linear infinite; }
    .lines { scroll-behavior:smooth; }
    .lines button { transition:color .2s; }
  }
  @keyframes spin { to { rotate:360deg; } }
  @container(max-width:42rem) {
    .body { grid-template-columns:1fr; gap:.8rem; }
    .now { display:grid; grid-template-columns:auto minmax(0,1fr); align-items:center; padding:.95rem; }
    .sleeve { width:clamp(4.4rem,23cqw,7rem); margin:0 .9rem 0 0; }
    .name { text-align:start; margin:0; }
    .name h2 { font-size:1.07rem; }
    .now > :not(.name,.sleeve) { grid-column:1/-1; }
    .seek { width:100%; margin:.4rem 0 .12rem; }
    .list { max-height:26rem; }
    .stage > header { margin-bottom:.75rem; padding-bottom:.38rem; }
    .back { padding-inline:.15rem; }
    .main { height:50px; width:50px; }
  }
  @container(max-width:18rem) {
    .now { padding-inline:.4rem; }
    .controls { gap:0; }
    .icon { width:39px; }
    .main { width:44px; height:44px; }
  }
</style>
