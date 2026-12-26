<script lang="ts">
  import { getAdminText } from "@i18n/adminI18n";
  import { glassModes, type GlassMode } from "../../../../shared/appearance";

  let { lang, mode = $bindable(), disabled }: {lang: string; mode: GlassMode; disabled: boolean} = $props();
  const t = $derived(getAdminText(lang).composer);
  const labels = $derived({
    none: [t.glassNone, t.glassFlat], subtle: [t.glassSubtle, t.glassSoft],
    vibrant: [t.glassVibrant, t.glassColor], crystal: [t.glassCrystal, t.glassEdge],
    liquid: [t.glassLiquid, t.glassLens],
  });
</script>

<section id="settings-liquid-glass" aria-labelledby="glass-settings-title" data-glass-panel>
  <h2 id="glass-settings-title">{t.glass}</h2>
  <p>{t.glassInfo}</p>
  <fieldset aria-labelledby="glass-settings-title" {disabled}>
    {#each glassModes as value}
      <label class="m3-state-layer">
        <input type="radio" name="glass-mode" {value} bind:group={mode} onchange={() => { document.body.dataset.liquidGlass = value; }} />
        <span class="swatch" data-mode={value} aria-hidden="true"><i data-lens-sample={value === "liquid" || undefined}></i></span>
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
  fieldset { display:grid; min-inline-size:0; grid-template-columns:repeat(5,minmax(0,1fr)); gap:.7rem; margin-top:1rem; }
  label { position:relative; padding:.45rem; display:grid; grid-template-columns:minmax(0,1fr) auto; grid-template-rows:auto auto 1fr; gap:.15rem .1rem; border:1px solid color-mix(in srgb,var(--outline-variant) 60%,transparent); background:color-mix(in srgb,var(--surface) 60%,transparent); cursor:pointer; border-radius:1.2rem; }
  label:has(:checked) { border-color:var(--primary); box-shadow:0 0 0 1px var(--primary); background:color-mix(in srgb,var(--primary-container) 48%,transparent); }
  label:has(:focus-visible) { outline:3px solid var(--primary); outline-offset:3px; }
  fieldset:disabled label { cursor:progress; }
  input { grid-column:2; grid-row:2; align-self:center; accent-color:var(--primary); width:1rem; height:1rem; margin:.45rem .15rem 0 0; }
  strong,small { display:block; padding-inline:.25rem; overflow-wrap:anywhere; }
  strong { grid-column:1; grid-row:2; font-size:.95rem; font-weight:620; margin-top:.45rem; }
  small { grid-column:1/-1; font-size:.76rem; }
  .swatch { grid-column:1/-1; grid-row:1; aspect-ratio:1.65; width:100%; border-radius:.85rem; overflow:hidden; display:grid; place-items:center;
    background:radial-gradient(ellipse at 88% 12%,oklch(.75 .1 276) 0 23%,transparent 24%),
      radial-gradient(ellipse at 16% 88%,var(--primary) 0 35%,transparent 36%),var(--primary-container); }
  i { width:70%; height:65%; display:grid; place-items:center start; padding-inline:.7rem; background:var(--surface); box-shadow:0 3px 14px #09153321; border-radius:.85rem; }
  i::before { content:""; width:52%; height:.26rem; border-radius:1rem; background:var(--on-surface); box-shadow:0 .6rem color-mix(in srgb,var(--on-surface) 45%,transparent); opacity:.68; transform:translateY(-.3rem); }
  [data-mode=subtle] i { background:color-mix(in srgb,var(--surface) 78%,transparent); backdrop-filter:blur(6px); }
  [data-mode=vibrant] i { background:linear-gradient(110deg,color-mix(in srgb,var(--primary-container) 75%,transparent),color-mix(in srgb,var(--secondary-container) 55%,transparent)); backdrop-filter:saturate(1.7) blur(9px); }
  [data-mode=crystal] i { background:linear-gradient(135deg,#fff7,transparent 50%,#fff3); border:1px solid #fffc; box-shadow:inset 1px 2px 1px #fff9,inset -1px -1px 1px #fff6,0 4px 10px #13285029; backdrop-filter:blur(3px); }
  [data-mode=liquid] i {
    width:78%; height:57%; border-radius:999px;
    background-color:color-mix(in srgb, var(--surface) 20%, transparent);
    backdrop-filter:blur(2px) saturate(155%);
  }
  @media (prefers-reduced-motion:no-preference) {
    :global(html:not(.motion-reduced)) [data-mode=liquid] i {
      transition: scale 280ms var(--control-return);
    }
    :global(html:not(.motion-reduced)) fieldset:enabled label:active [data-mode=liquid] i {
      scale: .96 .9;
      transition-duration: 75ms;
    }
  }
  .fallback { display:none; }
  @media (forced-colors:active), (prefers-reduced-transparency:reduce), (prefers-contrast:more) {
    .fallback { display:block; }
    .swatch i { backdrop-filter:none; background:var(--surface); border:1px solid var(--outline); box-shadow:none; }
  }
  @container(max-width:680px) {
    fieldset { grid-template-columns:repeat(2,minmax(0,1fr)); }
    label:first-child { grid-column:1/-1; grid-template-columns:4.75rem minmax(0,1fr) auto; grid-template-rows:auto auto; align-items:center; column-gap:.5rem; }
    label:first-child .swatch { grid-column:1; grid-row:1/-1; }
    label:first-child strong, label:first-child small { grid-column:2; grid-row:auto; margin:0; }
    label:first-child input { grid-column:3; grid-row:1/-1; margin-top:0; }
    .swatch { max-height:7rem; }
  }
  @container(max-width:260px) {
    fieldset { gap:.5rem; }
    label { padding:.3rem; }
    strong,small { padding-inline:.1rem; }
  }
</style>
