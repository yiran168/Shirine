<script lang="ts">
  import Switch from "@components/atoms/selection/Switch.svelte";
  import type { CursorLabels } from "@i18n/cursor";
  import type { CursorState } from "@utils/cursor-effects";
  import { cursorStyles, type CursorEffect } from "../../../../shared/cursor-effect";

  let { value, labels, title, scope, support, following, onfollow, onchange }: {
    value: CursorEffect;
    labels: CursorLabels;
    title?: string;
    scope: "guest" | "site" | "admin";
    support?: CursorState;
    following?: boolean;
    onfollow?: () => void;
    onchange: (next: CursorEffect) => void;
  } = $props();

  const heading = $derived(title ?? labels.title);
  const compact = $derived(cursorStyles.every(style => labels.styles[style].length <= 4));
  function enable(enabled: boolean) {
    onchange({ ...value, enabled });
  }
</script>

<section class="effects" data-cursor-control={scope} aria-label={heading}>
  <div class="effect-header">
    <h3>{heading}</h3>
    <Switch label={heading} bind:checked={() => value.enabled, enable} icons />
  </div>
  <div class="styles" class:compact role="group" aria-label={heading}>
    {#each cursorStyles as style}
      <button type="button" data-style={style} class="effect-tile m3-state-layer"
        title={labels.styles[style]} aria-label={labels.styles[style]} aria-pressed={value.style === style && value.enabled}
        onclick={() => onchange({ ...value, enabled: true, style })}>
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none"
          stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
          {#if style === "white"}
            <circle cx="12" cy="12" r="4.6" />
            <path d="M12 2v2.2m0 15.6V22M2 12h2.2m15.6 0H22M5 5l1.6 1.6m10.8 10.8L19 19M5 19l1.6-1.6M17.4 6.6 19 5"/>
          {:else if style === "theme"}
            <path d="M21.5 11.3c0 3.7-2.4 4.7-5 4.7h-1.4c-1.8 0-2.2 1.3-1.6 2.4.9 1.6.2 3.1-1.8 3.1a9.5 9.5 0 1 1 9.8-10.2Z"/>
            <path stroke-width="2.9" d="M6.8 12h.01M9 7.9h.01M13.6 6.9h.01M17.1 10h.01"/>
          {:else if style === "stars"}
            <path d="m12 2.7 3 6 6.6 1-4.8 4.7 1.1 6.6-5.9-3.1L6.1 21l1.1-6.6-4.8-4.7 6.6-1Z"/>
          {:else if style === "ripple"}
            <path d="M15 9a3 3 0 1 1-6 0c0-1.8 3-5.9 3-5.9S15 7.2 15 9Z"/>
            <path d="M7.8 14.5c-2.1 2.6 10.5 2.6 8.4 0M5 13c-6.3 3.1-.4 7.1 7 7.1s13.3-4 7-7.1"/>
          {:else}
            <path d="M12 10c-2.6-7.4-8.5-6.4-9-3.1-.6 4.3 5.9 5.6 9 3.1Zm0 0c2.6-7.4 8.5-6.4 9-3.1.6 4.3-5.9 5.6-9 3.1Z"/>
            <path d="M10.6 6.6 9.1 3.5m4.3 3.1 1.5-3.1M9.4 11.2C7.2 15 9.6 20.6 12 20.6s4.8-5.6 2.6-9.4M8.9 15h6.2"/>
          {/if}
        </svg>
        <span>{labels.styles[style]}</span>
      </button>
    {/each}
  </div>
  <label class="strength">
    <span>{labels.strength}</span>
    <input type="range" min="1" max="100" step="1" aria-label={labels.strength} aria-valuetext={value.intensity + "%"}
      value={value.intensity} oninput={event => onchange({ ...value, intensity: event.currentTarget.valueAsNumber })} />
    <span>{value.intensity}%</span>
  </label>
  {#if onfollow}
    <button type="button" class="follow m3-state-layer" aria-pressed={following} disabled={following} onclick={onfollow}>
      <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" aria-hidden="true">
        {#if following}<path d="m4 10 4 4 8-9"/>
        {:else}<path d="M4 9a6 6 0 1 1 1.6 5M4 4v5h5"/>{/if}
      </svg>
      {labels.follow}
    </button>
  {/if}
  {#if value.enabled && support && support !== "ready"}
    <p role="status">{labels[support]}</p>
  {/if}
</section>

<style>
  .effects { container-type: inline-size; min-width: 0; color: var(--on-surface); text-align: start; display: grid; gap: .45rem; }
  .effect-header, .strength, .follow { display: flex; align-items: center; gap: .5rem; }
  .effect-header { justify-content: space-between; min-height: 2.75rem; }
  .effect-header :global(.m3-switch) { align-items: center; min-height: 2.75rem; }
  h3 { font-size: .9rem; font-weight: 650; margin: 0; color: var(--on-surface-variant); }
  .strength, p, .follow { font-size: .78rem; line-height: 1.45; font-weight: 500; }
  p { color: var(--on-surface-variant); overflow-wrap: anywhere; }
  .styles { display: flex; gap: .2rem; flex-wrap: wrap; }
  .effect-tile {
    display: flex; flex: 1 0 29%; min-width: 0; min-height: 3.25rem; padding: .46rem .12rem;
    flex-direction: column; gap: .28rem; align-items: center; justify-content: center;
    font: inherit; font-size: max(11px, .75rem); font-weight: 500; line-height: 1.35;
    overflow-wrap: anywhere; text-wrap: balance;
    border: 0; border-radius: var(--shape-corner-s); background: transparent;
    color: var(--on-surface-variant); cursor: pointer;
    transition: background-color var(--m3e-duration-short), color var(--m3e-duration-short), scale var(--m3e-duration-short);
  }
  .effect-tile span { max-width: 100%; }
  .effect-tile svg { width: 19px; height: 19px; }
  /* Leave room for four CJK characters plus the gaps. Longer labels and
     narrow settings columns share the same two-row layout. */
  @container (min-width: max(237px, 16rem)) {
    .compact .effect-tile { flex-basis: 0; padding-inline: 0; }
  }
  .effect-tile[aria-pressed="true"] { background: var(--secondary-container); color: var(--on-secondary-container); }
  .effects:not([data-cursor-control="guest"]) .effect-tile[aria-pressed="true"] {
    background: var(--primary-container); color: var(--on-primary-container);
  }
  .effect-tile:active { scale: .96; }
  @media (forced-colors: active) {
    .effect-tile[aria-pressed="true"] { outline: 2px solid Highlight; outline-offset: -2px; }
  }
  .strength { color: var(--on-surface-variant); }
  .strength input { min-width: 2rem; flex: 1; height: 2.1rem; margin: 0; accent-color: var(--primary); cursor: pointer; }
  .strength span:last-child { min-width: 4ch; text-align: end; font-variant-numeric: tabular-nums; }
  .follow { padding: .42rem .75rem; border-radius: 2rem; min-height: 2.35rem; justify-content: center; cursor: pointer; color: var(--primary); background: var(--surface-container); }
  .follow:disabled { color: var(--on-surface-variant); background: transparent; cursor: default; }
  :is(button,input):focus-visible { outline: 2px solid var(--primary); outline-offset: 3px; }
  @media (pointer: coarse) { .strength input, .follow { min-height: 44px; } }
</style>
