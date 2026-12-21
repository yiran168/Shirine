<script lang="ts">
  let { label, kind = "panel", compact = false }: {
    label: string;
    kind?: "post" | "moment" | "album" | "panel" | "workbench";
    compact?: boolean;
  } = $props();
</script>

<span class="progress" class:compact role="status" aria-atomic="true">
  <span class="mark" aria-hidden="true">
    {#if kind === "panel" || compact}
      <span class="pulse"><i></i><i></i><i></i></span>
    {:else}
      <svg width="42" height="42" viewBox="0 0 48 48" fill="none" stroke="currentColor"
        stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round">
        {#if kind === "workbench"}
          <path d="M7 17.5 24 8l17 9.5v17L24 44 7 34.5zM7 17.5 24 27l17-9.5M24 27v17" opacity=".45"/>
          <path class="spark" d="M23 12q1.4 10.4 11 12-9.6 1.6-11 12-1.4-10.4-11-12 9.6-1.6 11-12Z" fill="var(--primary)" stroke="var(--surface)" stroke-width="1.5"/>
          <path class="spark small" d="M37 3v10m-5-5h10"/>
        {:else if kind === "moment"}
          <path d="M12 10h24a7 7 0 0 1 7 7v12a7 7 0 0 1-7 7H23l-10 6v-6h-1a7 7 0 0 1-7-7V17a7 7 0 0 1 7-7Z"/>
          <g class="pulse" fill="currentColor" stroke="none">
            <circle cx="15" cy="23" r="2.5"/><circle cx="24" cy="23" r="2.5"/><circle cx="33" cy="23" r="2.5"/>
          </g>
        {:else if kind === "album"}
          <rect x="5" y="9" width="38" height="30" rx="6"/>
          <circle cx="32" cy="18" r="3"/>
          <path class="ink" pathLength="1" d="m6 33 11-12 11 12 6-6 8 8"/>
        {:else}
          <path class="ink" pathLength="1" d="M3 36c4-9 11-14 13-12 3 4-12 18-8 19 3 2 13-11 15-9 2 1-5 7-1 7 2 0 5-3 7-3 2 0 2 2 5 2h8"/>
          <g class="pen">
            <path fill="var(--surface)" d="M20 28l2-8L36 6a4.3 4.3 0 0 1 6 6L28 26Z"/>
            <path d="m33 9 6 6M22 20l6 6"/>
          </g>
        {/if}
      </svg>
    {/if}
  </span>
  <span>{label}</span>
</span>

<style>
  .progress {
    display: inline-flex;
    align-items: center;
    gap: .9rem;
    font-size: .95rem;
    line-height: 1.55;
    font-weight: 600;
    color: var(--on-surface);
    overflow-wrap: anywhere;
  }
  .mark {
    display: grid;
    place-items: center;
    flex: none;
    width: var(--admin-progress-size, 3.75rem);
    aspect-ratio: 1;
    border-radius: 36%;
    color: var(--primary);
    background: color-mix(in srgb, var(--primary) 9%, var(--surface));
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--primary) 9%, transparent);
  }
  .mark svg { max-width: 72%; }
  .compact { gap: .55rem; font-size: .83rem; font-weight: 500; color: var(--on-surface-variant); }
  .compact .mark { width: auto; aspect-ratio: auto; background: none; box-shadow: none; }
  .pulse { display: flex; gap: .26em; }
  .pulse i { width: .39em; aspect-ratio: 1; border-radius: 50%; background: currentColor; }
  @media (prefers-reduced-motion: no-preference) {
    :global(html:not(.motion-reduced)) .pulse > * {
      animation: tap 1.45s var(--m3e-easing-standard) var(--delay, 0s) infinite;
    }
    .pulse > :nth-child(2) { --delay: .12s; }
    .pulse > :nth-child(3) { --delay: .24s; }
    :global(html:not(.motion-reduced)) .spark {
      transform-box: fill-box;
      transform-origin: center;
      animation: glow 1.8s ease-in-out infinite alternate;
    }
    :global(html:not(.motion-reduced)) .spark.small { animation-delay: -1.45s; }
    :global(html:not(.motion-reduced)) .ink {
      stroke-dasharray: 1;
      animation: sign 2.25s ease-in-out infinite;
    }
    :global(html:not(.motion-reduced)) .pen {
      transform-origin: 20px 28px;
      animation: write 2.25s ease-in-out infinite;
    }
  }
  @keyframes glow { from { opacity: .55; scale: .75; } to { opacity: 1; scale: 1.08; } }
  @keyframes tap {
    0%, 45%, 100% { transform: translateY(0); opacity: .5; }
    22% { transform: translateY(-2px); opacity: 1; }
  }
  @keyframes sign {
    0% { stroke-dashoffset: 1; opacity: .55; }
    65%, 78% { stroke-dashoffset: 0; opacity: 1; }
    100% { stroke-dashoffset: 0; opacity: 0; }
  }
  @keyframes write {
    0%, 100% { transform: translate(-6px, 1px) rotate(-6deg); }
    23% { transform: translate(-2px, -3px) rotate(2deg); }
    42% { transform: translate(1px, 1px) rotate(-5deg); }
    66%, 78% { transform: translate(4px, -1px) rotate(5deg); }
  }
  @media (forced-colors: active) {
    .pulse i { background: CanvasText; }
  }
</style>
