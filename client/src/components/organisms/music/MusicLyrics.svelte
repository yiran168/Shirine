<script lang="ts">
  import { getUserMenuText } from "@i18n/userMenu";
  import { getCurrentLang } from "@i18n/current-language";
  import { collapse } from "@utils/motion";
  import { activeLyric, loadLyrics, type LyricLine } from "@utils/music/lyrics";
  import type { MusicRuntime, MusicSnapshot } from "@/types/musicConfig";

  let { snapshot, runtime, displayTime }: {
    snapshot: MusicSnapshot; runtime: MusicRuntime | null; displayTime: string;
  } = $props();
  const copy = getUserMenuText(getCurrentLang());
  const track = $derived(snapshot.currentTrack);
  const capable = $derived(!!(track?.hasLyrics || track?.inlineLyrics || track?.lyricsId));
  const resume = $derived(snapshot.resumePending && !snapshot.pendingPlay && snapshot.currentTime >= 1);
  let open = $state(false);
  let busy = $state(false);
  let lines = $state.raw<LyricLine[]>([]);
  let panel = $state<HTMLDivElement>();
  let last: typeof track;
  const active = $derived(activeLyric(lines, snapshot.currentTime));

  $effect(() => {
    if (!open || !track || !capable) {
      if (!capable) open = false;
      return;
    }
    if (last === track) return;
    const current = track;
    const controller = new AbortController();
    lines = [];
    last = null;
    busy = true;
    void loadLyrics(current, controller.signal).then(data => {
      if (controller.signal.aborted) return;
      lines = data;
      last = data.length ? current : null;
    }).catch(() => {}).finally(() => {
      if (!controller.signal.aborted) busy = false;
    });
    return () => controller.abort();
  });

  $effect(() => {
    if (!open || !lines.length) return;
    const index = active;
    const frame = requestAnimationFrame(() => {
      if (!panel) return;
      const line = panel.children[index] as HTMLElement | undefined;
      panel.scrollTop = line ? line.offsetTop - (panel.clientHeight - line.offsetHeight) / 2 : 0;
    });
    return () => cancelAnimationFrame(frame);
  });
</script>

{#if resume || capable}
  <div class="music-extras">
    {#if resume}
      <button type="button" class="continue m3-state-layer" data-music-resume onclick={() => void runtime?.play()}>
        {copy.resumeSong} · {displayTime}
      </button>
      <button type="button" class="m3-state-layer" onclick={() => { runtime?.seek(0); void runtime?.play(); }}>{copy.restartSong}</button>
    {/if}
    {#if capable}
      <button type="button" class="m3-state-layer" aria-expanded={open} aria-controls="song-lines" onclick={() => open = !open}>
        {copy.lyricsShow}
        <svg width="14" height="14" viewBox="0 0 20 20" aria-hidden="true"><path d="m5 8 5 5 5-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
      </button>
    {/if}
  </div>
  {#if capable}
    <div id="song-lines" inert={!open} use:collapse={{ open }}>
      {#if busy || !lines.length}
        <p role="status">{busy ? copy.lyricsLoading : copy.lyricsNone}</p>
      {:else}
        <!-- A plain, untimed lyric sheet is a scrollable region with no focusable children. -->
        <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
        <div class="lines" tabindex={lines[0]?.at == null ? 0 : undefined} role="region" aria-label={copy.lyricsShow} bind:this={panel}>
          {#each lines as line, index}
            {#if line.at !== null}
              <button type="button" aria-current={line.at === lines[active]?.at ? "true" : undefined}
                onclick={() => runtime?.seek(line.at ?? 0)}>{line.text}</button>
            {:else}
              <p>{line.text}</p>
            {/if}
          {/each}
        </div>
      {/if}
    </div>
  {/if}
{/if}

<style>
  .music-extras { display:flex; justify-content:center; gap:.25rem; flex-wrap:wrap; }
  button, p { color: var(--on-surface-variant); font-size:.8rem; line-height:1.55; text-align:center; padding:.37rem .55rem; overflow-wrap:anywhere; }
  button { cursor:pointer; border-radius:var(--radius-full, 2rem); min-height:2.25rem; }
  .music-extras button { display:inline-flex; align-items:center; gap:.15rem; font-weight:550; }
  .continue, button[aria-expanded=true] { color:var(--on-secondary-container); background:var(--secondary-container); }
  [aria-expanded=true] svg { rotate:180deg; }
  .lines { max-height:8.4rem; position:relative; overflow-y:auto; scrollbar-width:thin; margin-top:.5rem; overscroll-behavior:contain; }
  .lines button { display:block; width:100%; border-radius:.75rem; }
  .lines button:is([aria-current],:hover) { color:var(--primary); background:color-mix(in srgb,var(--primary) 9%, transparent); }
  .lines [aria-current] { font-weight:650; }
  @media (prefers-reduced-motion:no-preference) {
    svg { transition:rotate .2s; }
    .lines { scroll-behavior:smooth; }
  }
</style>
