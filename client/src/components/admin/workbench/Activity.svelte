<script lang="ts">
  import { undoText } from "@i18n/adminUndo";
  import { isReview, workKinds, type WorkKind } from "../../../../../shared/workbench";
  import { workText } from "@i18n/workbench";
  import { localTime, workbench, type RecordView } from "@utils/workbench";
  import type { WorkJob } from "../../../../../shared/workbench";
  import Mark from "./Mark.svelte";
  import AdminProgress from "../AdminProgress.svelte";

  let { lang,selection,revision,reading,disabled,open }:{
    reading:number|undefined;disabled:boolean;
    lang:string;selection:number|undefined;revision:number;open:(id:number)=>void;
  }=$props();
  const u=$derived(undoText(lang));
  const t=$derived(workText(lang));
  let loading=$state(true), failed=$state(false), more=$state(false);
  let rows=$state<WorkJob[]>([]);
  let kind=$state<WorkKind|"">("");
  const filters=["all","running","ready","undo","trash","failed"] as const;
  let view=$state<RecordView>("all");
  let controller:AbortController|undefined;
  let previousFilter="";
  async function load(type:RecordView,before?:number) {
    controller?.abort();
    const request=controller=new AbortController();
    loading=true;
    failed=false;
    try {
      const result=await workbench.jobs(type,before,request.signal,kind || undefined);
      if (request.signal.aborted) return;
      rows=before?[...rows,...result.items]:result.items;
      more=result.more;
    } catch {
      if (!request.signal.aborted) failed=true;
    } finally {
      if (!request.signal.aborted) loading=false;
    }
  }
  $effect(()=>{
    void revision;
    const filter=view+":"+kind;
    if (previousFilter!==filter) {
      rows=[];
      more=false;
      previousFilter=filter;
    }
    void load(view);
    return ()=>controller?.abort();
  });
</script>

<section class="wb-log wb-stack" aria-labelledby="wb-log-title" aria-busy={loading}>
  <div class="wb-row">
    <h2 id="wb-log-title"><Mark name="activity"/>{t.feed}</h2>
    <div class="wb-line">
      <select class="wb-kind" aria-label={u.filter} bind:value={kind}>
        <option value="">{t.all}</option>
        {#each workKinds as entry}<option value={entry}>{t[entry]}</option>{/each}
      </select>
    <button class="m3-state-layer wb-icon" type="button" aria-label={t.refresh} disabled={loading} onclick={()=>load(view)}><Mark name="refresh"/></button>
    </div>
  </div>
  <div role="group" class="wb-filter" aria-label={t.feed}>
    {#each filters as filter}
      <button type="button" class="m3-state-layer" aria-pressed={view===filter}
        onclick={()=>view=filter}>{filter==="undo"?u.undo:t[filter]}</button>
    {/each}
  </div>
  {#if failed}
    <p role="alert" class="wb-warning">{t.unavailable}</p>
  {/if}
  {#if rows.length}
    <ol>
      {#each rows as row (row.id)}
        <li>
          <button type="button" class="wb-job m3-state-layer" data-job={row.id}
            {disabled} aria-current={selection===row.id?"true":undefined} aria-busy={reading===row.id} onclick={()=>open(row.id)}>
            <span class="wb-badge"><Mark name={row.kind==="queue"?"comment":row.kind}/></span>
            <span class="wb-info">
              <b>{row.title || t[row.kind]}{#if row.targetId} · #{row.targetId}{/if}</b>
              <small>{row.state==="running" ? u.working : t[row.action]} {row.amount?row.amount:""} · {localTime(row.createdAt,lang)}</small>
              {#if row.operator || row.author}<small>{row.operator ? t.executor : t.by} · {row.operator || row.author}</small>{/if}
            </span>
            {#if reading===row.id}
              <AdminProgress compact label={t.loading}/>
            {:else}
              <span class="wb-state" data-state={row.stale?"expired":row.state}>{row.stale?t.expired:row.state==="restored" && !isReview(row.kind)?u.undone:t[row.state]}</span>
            {/if}
          </button>
        </li>
      {/each}
    </ol>
  {:else if loading}
    <div class="wb-rows" aria-hidden="true">
      {#each [1,2,3] as _}
        <div><span class="wb-placeholder"></span><span class="wb-placeholder"></span><span class="wb-placeholder"></span></div>
      {/each}
    </div>
  {:else if !failed}
    <div class="wb-empty" role="status">
      <Mark name="empty" size={32}/>
      <span>{view==="all"?t.empty:t.emptyFilter}</span>
    </div>
  {/if}
  {#if more && rows.length}
    <button type="button" class="m3-state-layer wb-soft" disabled={loading} aria-busy={loading}
      onclick={()=>load(view,rows.at(-1)?.id)}>{t.more}</button>
  {/if}
  <small>{t.hold}</small>
</section>
