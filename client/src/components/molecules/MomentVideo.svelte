<script lang="ts">
  import { tick } from "svelte";
  import { getCurrentLang } from "@i18n/current-language";
  import { getUserMenuText } from "@i18n/userMenu";
  import { videoFrame, type MomentVideo } from "../../../../shared/moment-video";

  let { video }: {video: MomentVideo} = $props();
  const text = getUserMenuText(getCurrentLang());
  const provider = $derived(video.provider === "bilibili" ? "Bilibili" : "YouTube");
  const title = $derived(video.title || provider + " · " + video.id);
  let active = $state(false);
  let loaded = $state(false);
  let slow = $state(false);
  let broken = $state(false);
  let playButton = $state<HTMLButtonElement>();
  let frame = $state<HTMLIFrameElement>();

  $effect(() => {
    if (!active) return;
    const stop = () => active = false;
    const audio = (event: Event) => { if (event.target instanceof HTMLAudioElement) stop(); };
    document.addEventListener("shirine:play-video", stop);
    document.addEventListener("shirine:play-music", stop);
    document.addEventListener("play", audio, true);
    document.addEventListener("astro:before-swap", stop);
    window.addEventListener("pagehide", stop);
    const timer = setTimeout(() => slow = true, 8500);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("shirine:play-video", stop);
      document.removeEventListener("shirine:play-music", stop);
      document.removeEventListener("play", audio, true);
      document.removeEventListener("astro:before-swap", stop);
      window.removeEventListener("pagehide", stop);
    };
  });

  async function play() {
    document.dispatchEvent(new Event("shirine:play-video"));
    for (const audio of document.querySelectorAll("audio")) if (!audio.paused) audio.pause();
    slow = loaded = false;
    active = true;
    await tick();
    frame?.focus({ preventScroll:true });
  }
  async function close() {
    active = false;
    await tick();
    playButton?.focus({ preventScroll:true });
  }
</script>

<figure data-video-card>
  <div class="stage">
    {#if active}
      {#if !loaded}
        <span class="status" role="status">{slow ? text.videoFallback : text.videoLoad}</span>
      {/if}
      <iframe bind:this={frame} src={videoFrame(video)} {title} onload={() => loaded = true}
        referrerpolicy="strict-origin-when-cross-origin" allowfullscreen
        sandbox="allow-scripts allow-same-origin allow-presentation"
        allow="autoplay; encrypted-media; picture-in-picture"></iframe>
    {:else}
      <button type="button" class="poster" aria-label={text.videoStart + " · " + title} onclick={play} bind:this={playButton}>
        {#if video.cover && !broken}
          <img src={video.cover} alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror={() => broken = true}/>
        {/if}
        <span class="badge">{provider}{video.page>1 ? " · P" + video.page : ""}</span>
        <span class="start">
          <svg viewBox="0 0 24 24" width="28" height="28" fill="currentColor" aria-hidden="true">
            <path d="M7 5.8c0-1.6 1.7-2.5 3-1.7l10 6.2a2 2 0 0 1 0 3.4L10 20c-1.3.8-3-.1-3-1.7z"/>
          </svg>
        </span>
      </button>
    {/if}
  </div>
  <figcaption>
    <span>{title}</span>
    {#if active}<button type="button" class="m3-state-layer" onclick={close}>{text.videoClose}</button>{/if}
    <a href={video.url} target="_blank" rel="noopener noreferrer" class="m3-state-layer">{text.videoSource} ↗</a>
  </figcaption>
</figure>

<style>
  figure { margin:.45rem 0; border-radius:1.4rem; background:var(--surface-container-low); overflow:hidden; border:1px solid color-mix(in srgb,var(--outline-variant) 65%,transparent); }
  .stage { position:relative; width:100%; aspect-ratio:16/9; overflow:hidden; isolation:isolate; background:var(--inverse-surface); }
  iframe, .poster, img { display:block; width:100%; height:100%; inset:0; border:0; position:absolute; }
  img { object-fit:cover; }
  .poster { background:radial-gradient(ellipse at 80% 15%,var(--tertiary-container),transparent 65%),linear-gradient(128deg,var(--primary-container),var(--secondary-container)); cursor:pointer; }
  .poster:focus-visible { outline-offset:-4px; }
  .status,.start,.badge { display:grid; place-items:center; position:absolute; }
  .status { inset:0; padding:1rem; font-size:.88rem; text-align:center; color:var(--inverse-on-surface); }
  .start,.badge { border:1px solid #ffffff4d; background:#111522a6; color:#fff; border-radius:4rem; }
  .badge { top:.8rem; left:.8rem; padding:.32rem .75rem; font-size:.76rem; font-weight:570; }
  .start { inset:0; margin:auto; width:3.65rem; height:3.65rem; box-shadow:0 .35rem 1.6rem #0002; }
  figcaption { display:flex; align-items:center; flex-wrap:wrap; gap:.15rem; padding:.4rem .6rem .4rem 1rem; }
  figcaption span { flex:1 1 8rem; font-weight:580; font-size:.92rem; overflow-wrap:anywhere; }
  figcaption a,figcaption button { padding:.65rem; font-size:.82rem; color:var(--primary); border-radius:1.5rem; }
  @media (prefers-reduced-motion:no-preference) {
    .start { transition: transform 180ms ease-out,background-color 180ms; }
    .poster:is(:hover,:focus-visible) .start { transform:scale(1.07); background:#111522cc; }
    .poster:active .start { transform:scale(.94); }
  }
</style>
