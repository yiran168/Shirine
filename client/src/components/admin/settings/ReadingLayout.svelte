<script lang="ts">
  import { tick } from "svelte";
  import { appearanceText } from "@i18n/adminAppearance";
  import {
    cardControls, defaultLayout, readLayout, sameLayout, sidebarOrders,
    type CardControl, type Column, type ReadingLayout, type WidgetId,
  } from "../../../../../shared/reading-layout";

  let {lang,layout,disabled,change}: {
    lang:string;
    layout?:ReadingLayout;
    disabled:boolean;
    change:(next:ReadingLayout)=>void;
  }=$props();
  const t=$derived(appearanceText(lang));
  const value=$derived(readLayout(layout));
  const defaults=$derived(sameLayout(layout));
  const columns=["primary","secondary"] as const;
  const sliders=Object.keys(cardControls) as CardControl[];
  const order=(column:Column):readonly WidgetId[]=>value[column] ?? sidebarOrders[column];
  let dragging=$state<{pointer:number;column:Column;source:WidgetId;target:WidgetId|null}|null>(null);
  let status=$state("");

  async function move(column:Column,source:WidgetId,index:number) {
    const items=[...order(column)];
    const from=items.indexOf(source);
    if (disabled || from===index || from<0 || index<0 || index>=items.length) return;
    const keepFocus=document.activeElement?.closest("[data-layout-widget]")?.querySelector<HTMLElement>(".handle");
    items.splice(from,1);
    items.splice(index,0,source);
    const natural=items.every((id,i)=>id===sidebarOrders[column][i]);
    change({...value,[column]:natural ? null : items});
    status=t[source]+" · "+t.slot+" "+(index+1)+" / "+items.length;
    await tick();
    if (keepFocus && (!document.activeElement || document.activeElement===document.body)) keepFocus.focus({preventScroll:true});
  }

  function start(event:PointerEvent,column:Column,id:WidgetId) {
    if (disabled || dragging || !event.isPrimary || event.button!==0) return;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    dragging={pointer:event.pointerId,column,source:id,target:id};
  }
  function track(event:PointerEvent) {
    if (!dragging || event.pointerId!==dragging.pointer) return;
    const target=document.elementFromPoint(event.clientX,event.clientY)?.closest<HTMLElement>("[data-layout-widget]");
    const id=target?.dataset.layoutWidget;
    dragging.target=order(dragging.column).find(item=>item===id) ?? null;
  }
  function drop(event:PointerEvent) {
    if (!dragging || event.pointerId!==dragging.pointer) return;
    track(event);
    const {column,source,target}=dragging;
    dragging=null;
    if (target) void move(column,source,order(column).indexOf(target));
  }
  function key(event:KeyboardEvent,column:Column,id:WidgetId,index:number) {
    if (event.key==="Escape") dragging=null;
    if (event.key==="ArrowUp" || event.key==="ArrowDown") {
      event.preventDefault();
      void move(column,id,index+(event.key==="ArrowUp"?-1:1));
    }
  }
</script>

<details data-reading-layout ontoggle={()=>{dragging=null;}}>
  <summary>
    <strong>{t.layout}</strong>
    <span>{defaults?t.auto:t.customLayout}</span>
  </summary>
  <fieldset disabled={disabled}>
    <legend class="sr-only">{t.layout}</legend>
    <div class="sliders">
      {#each sliders as key}
        {@const control=cardControls[key]}
        {@const label="reading-"+key}
        <div>
          <label for={label}>{t[key]} <output for={label}>{value[key]===null?t.auto:value[key]+control.unit}</output></label>
          <div class="slider">
            <input type="range" id={label} min={control.min} max={control.max} step="1"
              value={value[key] ?? control.initial}
              aria-valuetext={value[key]===null?t.auto:value[key]+control.unit}
              oninput={e=>change({...value,[key]:e.currentTarget.valueAsNumber})} />
            <button type="button" class="m3-state-layer reset" aria-label={t.reset+" "+t[key]}
              disabled={value[key]===null} onclick={()=>change({...value,[key]:null})}>{t.reset}</button>
          </div>
        </div>
      {/each}
    </div>
    <p>{t.cardHint}</p>
    <div class="columns">
      {#each columns as column}
        <section data-layout-column={column}>
          <h3>{t[column]}</h3>
          <ol>
            {#each order(column) as id,i (id)}
              {@const boundary=i===(column==="primary"?3:2)}
              <li data-layout-widget={id} class:boundary class:source={dragging?.source===id}
                class:target={dragging?.target===id && dragging?.source!==id}>
                {#if boundary}<span class="sr-only">{t.sticky}</span>{/if}
                <button type="button" class="m3-state-layer handle" aria-label={t[id]+" · "+t.move} title={t.move}
                  onpointerdown={e=>start(e,column,id)} onpointermove={track} onpointerup={drop}
                  onlostpointercapture={()=>{dragging=null;}} onpointercancel={()=>{dragging=null;}}
                  onkeydown={e=>key(e,column,id,i)}>
                  <svg aria-hidden="true" width="18" height="20" viewBox="0 0 18 20" fill="currentColor">
                    {#each [4,10,16] as cy}<circle cx="6" {cy} r="1.55"/><circle cx="12" {cy} r="1.55"/>{/each}
                  </svg>
                </button>
                <span class="name">{t[id]}</span>
                {#each [-1,1] as by}
                  {@const action=by===-1?t.up:t.down}
                  <button type="button" class="m3-state-layer step" aria-label={action+" "+t[id]} title={action}
                    disabled={i+by<0 || i+by>=order(column).length} onclick={()=>move(column,id,i+by)}>
                    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" aria-hidden="true">
                      <path d={by===-1?"M4 11 9 6l5 5":"M4 7l5 5 5-5"}/>
                    </svg>
                  </button>
                {/each}
              </li>
            {/each}
          </ol>
        </section>
      {/each}
    </div>
    <p>{t.columnHint}</p>
    <span role="status" class="sr-only">{status}</span>
    <button type="button" class="m3-state-layer reset all" disabled={defaults} onclick={()=>change(defaultLayout())}>{t.resetLayout}</button>
  </fieldset>
</details>

<style>
  details {margin-top:.7rem;padding-inline:1rem;background:var(--surface-container-low);border-radius:1.1rem;line-height:1.55}
  summary {padding-block:.85rem;cursor:pointer}
  summary::marker,output,button {color:var(--primary)}
  strong,h3,label {font-weight:600}
  summary span,p {font-size:.81rem;color:var(--on-surface-variant)}
  summary span {margin-inline-start:.6rem}
  summary:hover strong {color:var(--primary)}
  fieldset {min-width:0;padding-bottom:.75rem}
  label,.slider,li,button {display:flex;align-items:center}
  label {justify-content:space-between;gap:.25rem;flex-wrap:wrap}
  output {font-size:.79rem;font-variant-numeric:tabular-nums}
  .slider {gap:.4rem}
  input[type=range] {accent-color:var(--primary);height:2.75rem;width:100%;min-width:3rem;flex:1}
  .sliders,.columns {display:grid;gap:1rem;grid-template-columns:repeat(3,minmax(0,1fr))}
  .columns {grid-template-columns:repeat(2,minmax(0,1fr));margin-block:.9rem .6rem}
  section {min-width:0}
  h3 {margin-bottom:.45rem}
  ol {padding:.2rem .35rem;background:var(--surface);border-radius:1rem}
  li {position:relative;border-radius:.75rem;transition:background-color var(--m3e-duration-short)}
  li.boundary {margin-top:.5rem}
  li.boundary::before {content:"";position:absolute;inset:-.25rem .6rem auto;border-top:1px dashed var(--outline-variant)}
  li.source {color:var(--on-primary-container);background:var(--primary-container)}
  li.target {background:var(--surface-container-highest);outline:2px solid var(--primary);outline-offset:-2px}
  .name {flex:1;overflow-wrap:anywhere;line-height:1.3}
  button {min-height:2.75rem;min-width:2.75rem;justify-content:center;border-radius:1.5rem;font-weight:600}
  button:disabled {opacity:.36;cursor:default}
  .reset {font-size:.8rem;padding-inline:.4rem}
  .all {margin-top:.25rem;padding-inline:.85rem;background:var(--surface)}
  .handle {touch-action:none;cursor:grab;user-select:none;color:var(--on-surface-variant)}
  .handle:active {cursor:grabbing}
  @container (max-width:45rem) {
    .sliders {grid-template-columns:1fr;gap:.25rem}
  }
  @container (max-width:36rem) {
    details {padding-inline:.75rem}
    .columns {grid-template-columns:1fr}
    .columns ol {padding-inline:.1rem}
    .name {font-size:.83rem}
  }
</style>
