<script lang="ts">
  import { onMount } from "svelte";
  import { getAdminText } from "@i18n/adminI18n";
  import { glassModes, type GlassMode } from "../../../../shared/appearance";

  let { lang, mode = $bindable(), disabled }: {lang: string; mode: GlassMode; disabled: boolean} = $props();
  const t = $derived(getAdminText(lang).composer);
  const labels = $derived({
    none: [t.glassNone, t.glassFlat], subtle: [t.glassSubtle, t.glassSoft],
    vibrant: [t.glassVibrant, t.glassColor], crystal: [t.glassCrystal,t.glassEdge],
  });

  // Preview is scoped to this settings tab, including while a save is pending.
  // On failure, leaving the tab restores the last successful configuration.
  let original: string | undefined;
  function preview(value: GlassMode) {
    original ??= document.body.dataset.liquidGlass || "none";
    document.body.dataset.liquidGlass = value;
  }
  onMount(() => {
    const commit = () => { original = undefined; };
    window.addEventListener("shirine:glass-commit", commit);
    return () => {
      window.removeEventListener("shirine:glass-commit", commit);
      if (original !== undefined) document.body.dataset.liquidGlass = original;
    };
  });
</script>

<section id="settings-liquid-glass" aria-labelledby="glass-settings-title" data-glass-panel>
  <h2 id="glass-settings-title">{t.glass}</h2>
  <p>{t.glassInfo}</p>
  <fieldset aria-labelledby="glass-settings-title" {disabled}>
    {#each glassModes as value}
      <label class="m3-state-layer">
        <input type="radio" name="glass-mode" {value} bind:group={mode} onchange={() => preview(value)} />
        <span class="swatch" data-mode={value} aria-hidden="true"><i></i></span>
        <strong>{labels[value][0]}</strong>
        <small>{labels[value][1]}</small>
      </label>
    {/each}
  </fieldset>
  <p class="fallback">{t.glassFallback}</p>
</section>

<style>
  section { padding:clamp(1rem,3vw,1.5rem); border:1px solid color-mix(in srgb,var(--outline-variant) 40%,transparent); border-radius:1.5rem; background:var(--surface); container-type:inline-size; }
  h2 { font-size:1.125rem; font-weight:700; }
  p,small { color:var(--on-surface-variant); font-size:.82rem; line-height:1.6; }
  p { margin-top:.35rem; }
  fieldset { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:.7rem; margin-top:1rem; }
  label { position:relative; padding:.45rem; display:flex; flex-direction:column; border:1px solid color-mix(in srgb,var(--outline-variant) 60%,transparent); background:color-mix(in srgb,var(--surface) 60%,transparent); cursor:pointer; border-radius:1.2rem; }
  label:has(:checked) { border-color:var(--primary); box-shadow:0 0 0 1px var(--primary); background:color-mix(in srgb,var(--primary-container) 48%,transparent); }
  label:has(:focus-visible) { outline:3px solid var(--primary); outline-offset:3px; }
  fieldset:disabled label { cursor:progress; }
  input { accent-color:var(--primary); position:absolute; width:1rem; height:1rem; bottom:2.1rem; right:.65rem; }
  strong,small { display:block; padding-inline:.25rem; overflow-wrap:anywhere; }
  strong { font-size:.95rem; font-weight:620; margin:.6rem 1.1rem .15rem 0; }
  small { font-size:.76rem; }
  .swatch { aspect-ratio:1.65; width:100%; border-radius:.85rem; overflow:hidden; display:grid; place-items:center;
    background:radial-gradient(ellipse at 88% 12%,oklch(.75 .1 276) 0 23%,transparent 24%),
      radial-gradient(ellipse at 16% 88%,var(--primary) 0 35%,transparent 36%),var(--primary-container); }
  i { width:70%; height:65%; display:grid; place-items:center start; padding-inline:.7rem; background:var(--surface); box-shadow:0 3px 14px #09153321; border-radius:.85rem; }
  i::before { content:""; width:52%; height:.26rem; border-radius:1rem; background:var(--on-surface); box-shadow:0 .6rem color-mix(in srgb,var(--on-surface) 45%,transparent); opacity:.68; transform:translateY(-.3rem); }
  [data-mode=subtle] i { background:color-mix(in srgb,var(--surface) 78%,transparent); backdrop-filter:blur(6px); }
  [data-mode=vibrant] i { background:linear-gradient(110deg,color-mix(in srgb,var(--primary-container) 75%,transparent),color-mix(in srgb,var(--secondary-container) 55%,transparent)); backdrop-filter:saturate(1.7) blur(9px); }
  [data-mode=crystal] i { background:linear-gradient(135deg,#fff7,transparent 50%,#fff3); border:1px solid #fffc; box-shadow:inset 1px 2px 1px #fff9,inset -1px -1px 1px #fff6,0 4px 10px #13285029; backdrop-filter:blur(3px); }
  .fallback { display:none; }
  @media (forced-colors:active), (prefers-reduced-transparency:reduce), (prefers-contrast:more) {
    .fallback { display:block; }
    .swatch i { backdrop-filter:none; }
  }
  @container(max-width:550px) { fieldset { grid-template-columns:repeat(2,minmax(0,1fr)); } }
</style>
