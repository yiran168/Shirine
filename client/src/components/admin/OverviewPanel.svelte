<script lang="ts">
  import type { Snippet } from "svelte";
  import { collapse } from "@utils/motion";
  let { kind, title, period, children }: {
    kind: "performance" | "deployment"; title: string; period?: string; children: Snippet;
  } = $props();
  let open = $state(false);
  let visited = $state(false);
</script>

<section data-performance={kind === "performance" ? "" : undefined} data-deployment={kind === "deployment" ? "" : undefined}>
  <button type="button" class="heading m3-state-layer" aria-expanded={open} aria-controls={"overview-" + kind}
    onclick={() => { visited = true; open = !open; }}>
    <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
      <path d={kind === "deployment" ? "M7 18a5 5 0 0 1-1-9.9A7 7 0 0 1 19.4 9a4.6 4.6 0 0 1-1.5 9M9 15l3-3 3 3m-3-3v9" : "M4 4v15a1 1 0 0 0 1 1h15M9 15v-4m5 4V5m5 10V8"}/>
    </svg>
    {title}
    {#if period}<small>{period}</small>{/if}
    <svg class="arrow" width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="m5 8 5 5 5-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
  </button>
  <div id={"overview-" + kind} inert={!open} use:collapse={{open}}>
    {#if visited}{@render children()}{/if}
  </div>
</section>
<style>
  section { margin-top:1rem; border:1px solid var(--outline-variant); border-radius:1.5rem; background:var(--surface); container-type:inline-size; }
  .heading { display:flex; align-items:center; gap:.55rem; width:100%; padding:1rem 1.3rem; border-radius:inherit; font-size:1.05rem; font-weight:650; text-align:start; }
  .heading svg { color:var(--primary); }
  small { font-size:.82rem; color:var(--on-surface-variant); }
  .arrow { margin-inline-start:auto; }
  .heading[aria-expanded=true] .arrow { rotate:180deg; }
</style>
