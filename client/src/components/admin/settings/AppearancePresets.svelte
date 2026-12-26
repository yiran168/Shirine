<script lang="ts">
  import ReadingLayout from "./ReadingLayout.svelte";
  import { sameLayout } from "../../../../../shared/reading-layout";
  import { onDestroy } from "svelte";
  import { configApi } from "@services/api";
  import { appearanceText } from "@i18n/adminAppearance";
  import { getAdminText } from "@i18n/adminI18n";
  import type { CursorLabels } from "@i18n/cursor";
  import { appearanceFields, appearanceLimit, sameAppearance, validAppearance, validAppearanceName,
    type Appearance, type SavedAppearance } from "../../../../../shared/appearance-presets";

  let {lang,current,cursor,disabled,revision,conflict,apply,publish,resolve}:{
    lang:string;current:Appearance;cursor:CursorLabels;disabled:boolean;revision:number;
    conflict:Appearance|null;apply:(value:Appearance)=>void;publish:()=>void;resolve:(latest:boolean)=>void;
  }=$props();
  const t=$derived(appearanceText(lang));
  const c=$derived(getAdminText(lang).composer);
  const glass=$derived({none:c.glassNone,subtle:c.glassSubtle,vibrant:c.glassVibrant,crystal:c.glassCrystal,liquid:c.glassLiquid});
  let name=$state("");
  let presets=$state.raw<SavedAppearance[]>([]);
  let previous=$state.raw<Appearance|null>(null);
  let removing=$state("");
  let message=$state("");
  let loading=$state(true),saving=$state(false),staged=$state(false);
  const busy=$derived(disabled || loading || saving);
  let read:AbortController|undefined;
  let closed=false;

  $effect(()=>{
    void revision;
    void load();
  });
  onDestroy(()=>{closed=true;read?.abort();});

  async function load() {
    read?.abort();
    const request=new AbortController();
    read=request;
    loading=true;message="";staged=false;
    const result=await configApi.appearance(request.signal);
    if (request.signal.aborted || closed) return;
    if (result.success && Array.isArray(result.presets)) {
      presets=result.presets;
      previous=validAppearance(result.previous)?result.previous:null;
      removing="";
    } else message=t.failed;
    loading=false;
  }
  async function save(id?:string) {
    if (busy) return;
    if (!id && !validAppearanceName(name)) {message=t.invalid;return;}
    const draft=name;
    saving=true;message="";staged=false;
    try {
      const result=await configApi.saveAppearance(id ? {action:"remove",id} :
        {action:"save",name:draft.trim(),settings:appearanceFields(current)});
      if (closed) return;
      if (!result.success || !Array.isArray(result.presets)) {
        message=result.code==="PRESET_CONFLICT"?t.conflict:t.failed;
        return;
      }
      presets=result.presets;
      if (!id && name===draft) name="";
      removing="";
    } finally {saving=false;}
  }
  function choose(settings:Appearance) {
    apply(appearanceFields(settings));
    staged=true;removing="";message="";
  }
  function jump(id:string) {
    const target=document.getElementById(id);
    target?.scrollIntoView({block:"center"});
    const control=target?.querySelector<HTMLElement>("input:checked,button[aria-pressed=true]") ?? target?.querySelector<HTMLElement>("input:not(:disabled)");
    control?.focus({preventScroll:true});
  }
</script>
{#snippet summary(value:Appearance)}
  <span class="tokens">
    <i style:--sample={value.themeHue} aria-hidden="true"></i>
    <span>{value.themeHue}°</span>
    <span>{value.topAppBarAlign==="left"?t.left:t.center}</span>
    <span>{t.glass} · {glass[value.liquidGlassMode]}</span>
    <span>{value.cursorEffect.enabled?cursor.styles[value.cursorEffect.style]+" "+value.cursorEffect.intensity+"%":t.off}</span>
    {#if !sameLayout(value.readingLayout)}
      {@const layout=value.readingLayout}
      <span>{t.customLayout}</span>
      {#if layout?.gap!=null}<span>{t.gap} {layout.gap}px</span>{/if}
      {#if layout?.radius!=null}<span>{t.radius} {layout.radius}px</span>{/if}
      {#if layout?.opacity!=null}<span>{t.opacity} {layout.opacity}%</span>{/if}
      {#each ["primary","secondary"] as column}
        {@const order=column==="primary"?layout?.primary:layout?.secondary}
        {#if order}<span>{column==="primary"?t.primary:t.secondary} · {order.map(id=>t[id]).join(" › ")}</span>{/if}
      {/each}
    {/if}
  </span>
{/snippet}
<section data-appearance aria-labelledby="appearance-title">
  <div class="heading">
    <h2 id="appearance-title">{t.title}</h2>
    <button type="button" id="publish-appearance" class="m3-state-layer publish" disabled={disabled || saving || !!conflict} onclick={publish}>{t.publish}</button>
  </div>
  <p>{t.hint}</p>
  {#if conflict}
    <div tabindex="-1" role="alert" class="alert" data-appearance-conflict>
      <b>{t.changed}</b>
      {@render summary(conflict)}
      <div class="actions">
        <button type="button" class="m3-state-layer" disabled={disabled} onclick={()=>resolve(true)}>{t.latest}</button>
        <button type="button" class="m3-state-layer" disabled={disabled} onclick={()=>resolve(false)}>{t.keep}</button>
      </div>
    </div>
  {/if}
  <div class="selection">
    <div class="fields">
      <label for="config-site-theme-hue">{t.palette} · {current.themeHue}°
        <input id="config-site-theme-hue" type="range" min="0" max="360" value={current.themeHue}
          oninput={e=>apply({...current,themeHue:e.currentTarget.valueAsNumber})}/>
      </label>
      <select id="config-site-top-app-bar-align" aria-label={current.topAppBarAlign==="center"?t.center:t.left}
        value={current.topAppBarAlign} onchange={e=>apply({...current,topAppBarAlign:e.currentTarget.value==="left"?"left":"center"})}>
        <option value="center">{t.center}</option>
        <option value="left">{t.left}</option>
      </select>
    </div>
    <div class="actions">
      <i style:--sample={current.themeHue} aria-hidden="true"></i>
      <button type="button" class="m3-state-layer" onclick={()=>jump("settings-liquid-glass")}>{t.glass} · {glass[current.liquidGlassMode]} ↓</button>
      <button type="button" class="m3-state-layer" onclick={()=>jump("cursor-settings")}>
        {current.cursorEffect.enabled?t.cursor+" · "+cursor.styles[current.cursorEffect.style]+" "+current.cursorEffect.intensity+"%":t.off} ↓
      </button>
    </div>
  </div>
  <ReadingLayout {lang} layout={current.readingLayout} {disabled}
    change={readingLayout=>apply({...current,readingLayout})} />
  <div class="row previous">
    {#if previous}
      <div><b>{t.previous}</b>{@render summary(previous)}</div>
      <button type="button" class="m3-state-layer" disabled={busy || !!conflict || sameAppearance(current,previous)} onclick={()=>previous && choose(previous)}>
        {t.restore}
      </button>
    {:else if !loading && !message}
      <p>{t.none}</p>
    {/if}
  </div>
  <div class="saved" aria-busy={loading || saving}>
    <h3>{t.saved} <small>{presets.length} / {appearanceLimit}</small></h3>
    <form onsubmit={e=>{e.preventDefault();void save();}}>
      <input type="text" aria-label={t.name} placeholder={t.name} bind:value={name} maxlength="32" autocomplete="off"/>
      <button type="submit" class="m3-state-layer tonal" disabled={busy || !name.trim() || presets.length>=appearanceLimit}>{t.save}</button>
    </form>
    {#each presets as preset (preset.id)}
      {@const matches=sameAppearance(current,preset.settings)}
      <div class="row">
        <div><b>{preset.name}</b>{@render summary(preset.settings)}</div>
        <div class="actions">
          {#if removing===preset.id}
            <button type="button" class="m3-state-layer" disabled={busy} onclick={()=>removing=""}>{t.cancel}</button>
            <button type="button" class="m3-state-layer danger" disabled={busy} onclick={()=>save(preset.id)}>{t.confirm}</button>
          {:else}
            <button type="button" class="m3-state-layer" disabled={disabled || matches || !!conflict} onclick={()=>choose(preset.settings)}>{matches?t.match:t.apply}</button>
            <button type="button" class="m3-state-layer remove" aria-label={t.remove+" "+preset.name} disabled={busy} onclick={()=>removing=preset.id}>{t.remove}</button>
          {/if}
        </div>
      </div>
    {/each}
  </div>
  {#if staged}<p role="status">{t.staged}</p>{/if}
  {#if message}<div class="actions" role="alert">{message}
    <button type="button" class="m3-state-layer" disabled={busy} onclick={load}>{t.refresh}</button>
  </div>{/if}
</section>
<style>
  section {border:1px solid color-mix(in srgb,var(--outline-variant) 45%,transparent);background:var(--surface);border-radius:1.5rem;padding:clamp(1rem,3vw,1.5rem);font-size:.87rem;container-type:inline-size}
  .heading,.row,form,.fields,.actions,.tokens {display:flex;align-items:center;gap:.45rem .7rem;flex-wrap:wrap}
  .heading,.row,.fields {justify-content:space-between}
  h2 {font-weight:700;font-size:1.125rem}
  h3,label,b {font-weight:600}
  p,.tokens,small,.remove {color:var(--on-surface-variant);font-size:.815rem;line-height:1.6}
  small {margin-inline-start:.4rem;font-weight:400}
  p,.tokens {margin-top:.35rem}
  .tokens span {overflow-wrap:anywhere}
  .selection,.alert {padding:.9rem 1rem;border-radius:1.1rem;margin-top:.85rem;background:var(--surface-container-low)}
  .fields label {flex:1;min-width:9rem}
  .actions {gap:.25rem}
  .selection .actions,.alert .actions {margin-top:.5rem}
  i {display:inline-block;width:1.1rem;height:1.1rem;border-radius:50%;background:oklch(.68 .14 var(--sample));border:1px solid color-mix(in srgb,var(--on-surface) 14%,transparent)}
  .selection i {margin-inline-end:.32rem}
  button {min-height:2.75rem;padding:.5rem .78rem;border-radius:2rem;color:var(--primary);font-weight:600;overflow-wrap:anywhere}
  button:disabled {opacity:.55;cursor:default}
  .publish {background:var(--primary);color:var(--on-primary);padding-inline:1.05rem}
  .tonal {background:var(--primary-container);color:var(--on-primary-container)}
  [role=alert],.danger {color:var(--error)}
  [role=status] {color:var(--primary)}
  select,input[type=text] {padding:.6rem .85rem;min-height:2.75rem;border:1px solid var(--outline-variant);border-radius:.85rem;background:var(--surface);color:var(--on-surface);min-width:0;max-width:100%}
  input[type=range] {display:block;width:100%;accent-color:var(--primary);height:1.8rem}
  input[type=text] {flex:1}
  form {margin:.7rem 0}
  .row {padding:.75rem 0;overflow-wrap:anywhere}
  .saved,.row+.row {border-top:1px solid var(--outline-variant)}
  .saved {padding-top:.95rem}
  .saved .row:last-child {padding-bottom:0}
  @container(max-width:30rem) {
    .heading,.fields {align-items:stretch;flex-direction:column}
    .row .actions,.previous button {margin-inline-start:auto}
    .tokens {gap:.2rem .5rem}
    .selection {padding:.8rem}
    button {padding-inline:.65rem}
    input[type=text],select {font-size:1rem}
  }
</style>
