<script lang="ts">
  import { onMount } from "svelte";
  import type { WritingKind } from "@utils/writing-page";
  import { getAdminText } from "@i18n/adminI18n";
  import AdminProgress from "./AdminProgress.svelte";

  let { kind, lang, title, post, author, avatar, reading, error = "", close, retry, retryLabel, assetError = false, reloadLabel = "" }: {
    kind: WritingKind;
    lang: string;
    title: string;
    post?: { title: string; category: string; tags: string[]; hasCover: boolean };
    author: string;
    avatar: string;
    reading: boolean;
    error?: string;
    close: () => void;
    retry: () => void;
    retryLabel: string;
    assetError?: boolean;
    reloadLabel?: string;
  } = $props();
  const ui = $derived(getAdminText(lang));
  const label = $derived(reading ? ui.opening[kind] : ui.opening.editor);
  let slow = $state(false);
  let back: HTMLButtonElement;

  // Only the hint is delayed. A warm load can skip this view completely.
  onMount(() => { back.focus({ preventScroll: true }); });
  function tryAgain() {
    // The retry button disappears as soon as reading resumes.
    back.focus({ preventScroll: true });
    retry();
  }
  $effect(() => {
    slow = false;
    if (error) return;
    const timer = window.setTimeout(() => slow = true, 5000);
    return () => window.clearTimeout(timer);
  });
</script>

<div class="writer-status" data-writer-pending={kind}>
  <header data-glass-panel>
    <button type="button" data-dialog-close bind:this={back} class="m3-state-layer back" onclick={close}
      title={ui.cancel} aria-label={ui.cancel}>
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
        stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M20 12H4m7-7-7 7 7 7"/>
      </svg>
    </button>
    <h2>{title}</h2>
    {#if !error}
      <div class="actions shapes" aria-hidden="true"><i></i><i></i></div>
    {/if}
  </header>
  {#if error}
    <div class="recovery">
      <svg width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        stroke-width="1.7" stroke-linecap="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9.5"/><path d="M12 7v6m0 3v.2"/>
      </svg>
      <p role="alert">{error}</p>
      <button type="button" class="m3-state-layer retry" data-asset-retry={assetError || undefined}
        onclick={tryAgain}>{retryLabel}</button>
      {#if reloadLabel}
        <button type="button" class="m3-state-layer px-5 text-primary" data-asset-reload
          onclick={() => location.reload()}>{reloadLabel}</button>
      {/if}
    </div>
  {:else}
    <div class="body">
      <div class="paper">
        {#if kind === "post"}
          {#if post?.hasCover}
            <div class="cover shapes" aria-hidden="true"></div>
          {/if}
          {#if post?.title}
            <p class="headline" dir="auto">{post.title}</p>
          {:else if reading}
            <div class="shapes" aria-hidden="true"><i class="title"></i></div>
          {:else}
            <p class="headline placeholder" aria-hidden="true">{ui.composer.title}</p>
          {/if}
          {#if post && (post.category || post.tags.length)}
            <div class="metadata">
              {#if post.category}<span dir="auto">{post.category}</span>{/if}
              {#each post.tags as tag}<span dir="auto">#{tag}</span>{/each}
            </div>
          {:else}
            <div class="metadata shapes" aria-hidden="true"><i></i><i></i><i></i></div>
          {/if}
        {:else}
          <div class="byline">
            <img src={avatar} width="42" height="42" alt="" referrerpolicy="no-referrer"/>
            <div><strong dir="auto">{author}</strong><small>{title}</small></div>
          </div>
        {/if}
        <div class="tools shapes" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
        <div class="feedback">
          <AdminProgress {kind} {label}/>
          {#if slow}<p role="status">{ui.opening.slow}</p>{/if}
        </div>
        <div class="lines shapes" aria-hidden="true">
          <i></i><i></i><i></i>
          {#if kind === "post"}<i></i><i></i><i></i>{/if}
        </div>
      </div>
      {#if kind === "post"}
        <div class="settings shapes" data-glass-panel aria-hidden="true">
          <strong>{ui.composer.settings}</strong>
          <i></i><i></i><i></i><i></i><i></i><i></i>
        </div>
      {/if}
    </div>
    <footer class="shapes" data-glass-panel aria-hidden="true"><i></i><i></i><i></i></footer>
  {/if}
</div>

<style>
  .writer-status {
    --ghost: color-mix(in srgb, var(--on-surface-variant) 11%, transparent);
    --line: color-mix(in srgb, var(--outline-variant) 57%, transparent);
    height: 100%;
    display: flex;
    flex-direction: column;
    background: var(--surface);
    color: var(--on-surface);
    overflow: hidden;
  }
  :global(body[data-liquid-glass]:not([data-liquid-glass="none"])) .writer-status {
    background-color: var(--glass-ground);
    background-image: var(--glass-sky);
  }
  header, footer, .actions, .metadata, .tools, .byline { display: flex; align-items: center; gap: .65rem; }
  header, footer {
    flex: none;
    padding-inline: clamp(.8rem, 2.5vw, 2.6rem);
  }
  header {
    padding-block: max(.55rem, env(safe-area-inset-top)) .55rem;
    border-bottom: 1px solid var(--line);
  }
  h2 { font-size: 1.08rem; font-weight: 650; overflow-wrap: anywhere; }
  button { cursor: pointer; min-height: 44px; border-radius: 2rem; }
  button:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
  .back { display: grid; place-items: center; width: 46px; flex: none; }
  .back:hover { background-color: var(--surface-container); }
  .shapes { user-select: none; pointer-events: none; }
  .shapes i { display: block; background: var(--ghost); border-radius: 1rem; }
  .actions { margin-inline-start: auto; }
  .actions i { width: 6.6rem; height: 2.35rem; border-radius: 2rem; }
  .actions i:last-child { background: color-mix(in srgb, var(--primary) 17%, transparent); }
  .body { flex: 1; min-height: 0; display: flex; overflow: hidden; }
  .paper {
    flex: 1;
    min-width: 0;
    max-width: 58rem;
    margin-inline: auto;
    padding: clamp(1rem, 3.5vw, 3rem) clamp(1rem, 3.5vw, 3.4rem);
    overflow-y: auto;
  }
  /* Match the cover slot in PostStudio without starting another image request. */
  .cover {
    height: clamp(7rem, 18dvh, 16rem);
    margin-bottom: 1rem;
    border-radius: 1.4rem;
    background: linear-gradient(115deg, var(--ghost), color-mix(in srgb, var(--primary) 7%, transparent));
  }
  .title { width: 61%; height: clamp(1.5rem, 2.6vw, 2.6rem); margin-block: .45rem .8rem; }
  .headline {
    font-size: clamp(1.6rem, 2.65vw, 2.75rem);
    letter-spacing: -.02em;
    line-height: 1.4;
    font-weight: 720;
    white-space: nowrap;
    text-overflow: ellipsis;
    overflow: hidden;
  }
  .placeholder { color: var(--on-surface-variant); opacity: .6; }
  .metadata { gap: 1rem; margin: .4rem 0 1.15rem; min-height: 38px; color: var(--on-surface-variant); font-size: .82rem; }
  .metadata span, .byline strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .metadata span:first-child { color: var(--primary); }
  .metadata i, footer i { height: .8rem; width: 4.5rem; }
  .metadata i:nth-child(2) { width: 3rem; }
  .byline { margin-bottom: 1rem; gap: .75rem; min-height: 38px; }
  .byline img { flex: none; width: 42px; height: 42px; object-fit: cover; border-radius: 50%; }
  .byline div { min-width: 0; font-size: .875rem; }
  .byline strong, .byline small { display: block; }
  .byline small { color: var(--on-surface-variant); }
  .tools { min-height: 3.65rem; border-block: 1px solid var(--line); gap: 1.05rem; }
  .tools i { width: min(7%, 3.6rem); height: .92rem; }
  .tools i:first-child { width: 19%; }
  .tools i:last-child { margin-inline-start: auto; width: 15%; }
  .feedback { padding-block: clamp(1.9rem, 5dvh, 3.2rem); }
  .feedback p { margin-block-start: .6rem; font-size: .88rem; color: var(--on-surface-variant); }
  .lines { display: grid; gap: 1.15rem; overflow: hidden; }
  .lines i { height: .75rem; width: 94%; }
  .lines i:nth-child(2) { width: 100%; }
  .lines i:nth-child(3) { width: 61%; }
  .lines i:nth-child(4) { width: 85%; margin-block-start: 1.45rem; }
  .lines i:last-child { width: 42%; }
  .settings {
    flex: 0 0 clamp(19rem, 26vw, 23rem);
    background: var(--surface-container-low);
    border-inline-start: 1px solid var(--line);
    padding: 1.3rem;
    font-size: .95rem;
  }
  .settings i { height: 2.8rem; margin-top: 1.2rem; }
  .settings i:nth-child(2) { border-radius: 1.5rem; }
  .settings i:nth-child(odd) { height: .7rem; width: 28%; margin-top: 1.8rem; }
  .settings i:nth-child(6) { height: 6rem; }
  footer { border-top: 1px solid var(--line); min-height: 3.15rem; padding-inline-start: max(3.25rem, env(safe-area-inset-left)); gap: 1.15rem; }
  footer i { width: min(18%, 4rem); }
  .recovery {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: safe center;
    gap: 1rem;
    flex-direction: column;
    margin: auto;
    width: min(100%, 34rem);
    padding: 1rem;
    text-align: center;
    overflow: auto;
    overflow-wrap: anywhere;
  }
  .recovery svg { flex: none; color: var(--error); }
  .retry { padding-inline: 1.3rem; color: var(--on-primary); background: var(--primary); font-weight: 600; }
  @media (max-width: 1079px) { .settings { display: none; } }
  @media (max-width: 660px), (max-height: 500px) {
    header { padding: max(.3rem, env(safe-area-inset-top)) .55rem .3rem; gap: .4rem; }
    h2 { font-size: .96rem; }
    .actions i { width: 4.3rem; height: 2rem; }
    .actions i:first-child { display: none; }
    .paper { padding: .8rem 1rem; }
    .byline { min-height: 42px; }
    .title { margin-block: .25rem .6rem; }
    .metadata { margin-bottom: .3rem; }
    .byline img { width: 36px; height: 36px; }
    .tools { min-height: 3.1rem; }
    .lines { gap: .95rem; }
  }
  @media (max-height: 610px) {
    .feedback { padding-block: .75rem; }
  }
  @media (max-height: 540px) { .tools { display: none; } }
  @media (max-height: 470px) {
    .paper { padding-block: .5rem; }
    .cover, .title, .headline, .byline, .metadata, footer { display: none; }
    .recovery { padding-block: .5rem; gap: .5rem; }
  }
  @media (prefers-reduced-motion: no-preference) {
    :global(html:not(.motion-reduced)) .body {
      animation: arrive var(--m3e-duration-medium) var(--m3e-easing-emphasized-decelerate);
    }
    :global(html:not(.motion-reduced)) .lines {
      animation: breathe 2.3s ease-in-out infinite;
    }
  }
  @keyframes arrive { from { opacity: .55; } }
  @keyframes breathe { 50% { opacity: .55; } }
</style>
