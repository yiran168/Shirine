<script lang="ts">
  import { onDestroy,onMount,untrack } from "svelte";
  import { workspace } from "./workspace-context";
  import { uploadFile } from "@services/api";
  import { getAdminText } from "@i18n/adminI18n";
  import { mediaUpgradeText } from "@i18n/mediaUpgrade";
  import { dialogExit,showModalDialog } from "@utils/modal-dialog";
  import { addTargets, allTargets, batchOutcome, editable, targetId, type Selection } from "@utils/media-replacement";
  import { replacementBatchSize, type MediaTarget, type ReplacementPage } from "../../../../shared/media-references";
  import StoragePicker from "./StoragePicker.svelte";
  import "./media-dialog.css";
  const { mediaApi, actor } = workspace();

  let {lang,name,original,src,storage,onclose,refresh,busy=$bindable(false)}:{
    lang:string; name:string; original:string; src:string; storage:string; busy?:boolean;
    onclose:()=>void; refresh:()=>void;
  }=$props();
  const t=$derived(mediaUpgradeText(lang));
  const ui=$derived(getAdminText(lang));
  let destination=$state(untrack(()=>storage));
  let canUpload=$state(false);
  let loading=$state(false),scanning=$state(false),stopping=$state(false);
  let issue=$state(""),stale=$state(false);
  let report=$state.raw<ReplacementPage>();
  let page=$state(1),inspected=$state(0);
  let picked=$state.raw<Selection[]>([]);
  let reviewing=$state(false),finished=$state(false);
  let updated=$state(0),completed=$state(0),planned=$state(0);
  let changed=$state.raw<Selection[]>([]);
  let file=$state<File>();
  let preview=$state("");
  let request=new AbortController();
  let destroyed=false;
  const frozen=$derived(busy || scanning || loading);
  const selected=$derived(new Set(picked.map(targetId)));
  const targets=$derived(report?.targets ?? []);
  const eligible=$derived(targets.filter(editable));
  const pageSelected=$derived(eligible.length>0 && eligible.every(item=>selected.has(targetId(item))));
  const protectedCount=$derived(picked.filter(item=>item.restricted).length);
  const total=$derived(picked.length*(file?.size||0));
  const rows=$derived(reviewing || finished ? picked : targets);

  onMount(()=>{void load(1);});
  onDestroy(()=>{
    destroyed=true;
    request.abort();
    if(preview) URL.revokeObjectURL(preview);
  });
  function choose(input:HTMLInputElement) {
    if(preview) URL.revokeObjectURL(preview);
    file=input.files?.[0]; input.value=""; preview=""; issue="";
    if(file && (!/^image\/(png|jpeg|webp|gif|avif)$/.test(file.type) || file.size>10*1024*1024 || !file.size)) {
      file=undefined;issue=t.failed;
    }
    if(file) preview=URL.createObjectURL(file);
  }
  async function read(next:number) {
    const r=await mediaApi.replacements(original,next,request.signal);
    if (!r.success || !Array.isArray(r.targets) || !r.snapshot) {
      if (!request.signal.aborted) issue=t.scanFailed;
      return null;
    }
    return r as unknown as ReplacementPage;
  }
  async function load(next:number,reset=false) {
    if (frozen) return;
    loading=true;issue="";
    try {
      const response=await read(next);
      if (!response || destroyed) return;
      if (!reset && report && (response.snapshot!==report.snapshot || !addTargets(picked,response.targets))) {
        stale=true;
        return;
      }
      if (reset) {
        stale=reviewing=finished=false;
        picked=[];changed=[];updated=0;
      }
      report=response;page=next;
    } finally {loading=false;}
  }
  function toggle(items:MediaTarget[],checked:boolean) {
    if (frozen || stale) return;
    if (!checked) {
      const keys=new Set(items.map(targetId));
      picked=picked.filter(r=>!keys.has(targetId(r)));
    } else {
      const merged=addTargets(picked,items);
      if (merged) picked=merged;
      else stale=true;
    }
  }
  async function selectAll() {
    if (!report || frozen) return;
    scanning=true; issue=""; inspected=0;
    try {
      const result=await allTargets(report,picked,read,n=>inspected=n);
      if (destroyed || request.signal.aborted || issue) return;
      if (!result) stale=true;
      else picked=result;
    } finally {
      scanning=false;
      if (!destroyed && request.signal.aborted) request=new AbortController();
    }
  }
  async function submit() {
    if (!file || !picked.length || frozen || stale || !canUpload || !destination) return;
    if (!reviewing && !finished && picked.length>1) {reviewing=true;return;}
    const image=file,bucket=destination,chosen=picked;
    busy=true;stopping=false;issue="";completed=0;planned=chosen.length;
    const pending=new Map(chosen.map(row=>[targetId(row),row]));
    try {
      const thumbnail=await import("@utils/image-thumbnail").then(m=>m.imageThumbnail(image)).catch(()=>undefined);
      for (let offset=0; offset<chosen.length && !stopping && !destroyed; offset+=replacementBatchSize) {
        const group=chosen.slice(offset,offset+replacementBatchSize);
        const references=group.map(({kind,id,revision})=>({kind,id,revision}));
        const result=await uploadFile(image,bucket,{original,references,preview:thumbnail},{actor:actor ?? 0});
        const outcome=batchOutcome(group,result.success?result.results:undefined);
        for (const row of [...outcome.updated,...outcome.changed]) pending.delete(targetId(row));
        updated+=outcome.updated.length;
        changed=[...changed,...outcome.changed];
        completed+=group.length;
        if (outcome.failed.length) issue=t.notSaved;
        if (!result.success || outcome.failed.length===group.length) break;
      }
    } finally {
      busy=false;
      picked=[...pending.values()];
      finished=true;reviewing=false;
      if (!destroyed && completed) refresh();
    }
  }
</script>
<dialog use:showModalDialog out:dialogExit class="media-confirm media-replacement" aria-labelledby="replace-title"
  oncancel={event=>{event.preventDefault();if(!busy)onclose();}}>
  <h2 id="replace-title">{reviewing ? t.confirm : t.replace}</h2>
  <div class="choices">{#if src}<img alt="" src={src}/>{/if}<b>{name}</b></div>
  <p>{t.kept}</p>
  <fieldset disabled={busy || reviewing}>
    <StoragePicker {lang} bind:value={destination} bind:canUpload uploadOnly label={ui.library.bucket} onchange={()=>{}}/>
  </fieldset>
  <div class="choices">
    {#if !reviewing && (!finished || picked.length)}
      <label class="pick m3-state-layer">{t.choose}<input type="file" class="sr-only" accept="image/png,image/jpeg,image/webp,image/gif,image/avif" disabled={busy} onchange={e=>choose(e.currentTarget)}/></label>
    {/if}
    {#if file}<img alt="" src={preview}/><small>{file.name}</small>{/if}
  </div>
  {#if busy || scanning}
    <div role="status">
      {scanning ? t.check : t.busy}
      {scanning ? inspected : completed} / {scanning ? report?.total : planned}
      <progress aria-label={scanning ? t.check : t.busy} value={scanning ? inspected : completed} max={scanning ? report?.total : planned}></progress>
    </div>
  {:else if loading}<p role="status">{t.check}</p>
  {:else if !reviewing && !finished && targets.length}
    <b>{t.where} · {report?.total}</b>
    <div class="choices tools">
      <button type="button" class="m3-state-layer" disabled={!eligible.length || stale} onclick={()=>toggle(eligible,!pageSelected)}>{pageSelected?t.unselectPage:t.selectPage}</button>
      {#if page>1 || report?.more}
        <button type="button" class="m3-state-layer" disabled={stale} onclick={selectAll}>{t.selectAll}</button>
      {/if}
      <button type="button" class="m3-state-layer" disabled={!picked.length} onclick={()=>picked=[]}>{t.clear}</button>
    </div>
  {:else if !finished && !reviewing && !issue}<p>{ui.noReferences}</p>{/if}
  {#if finished && !busy}
    <div class="choices" role="status">
      <b>{t.updated} · {updated}</b>
      {#if picked.length}<span>{t.pending} · {picked.length}</span>{/if}
    </div>
    {#if changed.length}
      <details>
        <summary>{t.changed} · {changed.length}</summary>
        {#each changed as row (targetId(row))}
          <p>{ui.referenceTypes[row.kind]} · {row.title} #{row.id}</p>
        {/each}
      </details>
    {/if}
  {/if}
  {#if !frozen && rows.length}
    {#key page+":"+reviewing+":"+finished}
      <ul aria-label={reviewing?t.confirm:t.where}>
        {#each rows as row (targetId(row))}
          <li><label><input type="checkbox" checked={selected.has(targetId(row))}
            disabled={!row.revision || stale || reviewing} onchange={e=>toggle([row],e.currentTarget.checked)}/>
            <span>{ui.referenceTypes[row.kind]} · {row.title || "#"+row.id}
              <small>{row.revision ? "#"+row.id+" × "+row.occurrences : t.locked}{#if row.restricted} · {t.protected}{/if}</small>
            </span>
          </label></li>
        {/each}
      </ul>
    {/key}
    {#if !reviewing && !finished && (report?.more || page>1)}
      <div class="choices paging">
        <button type="button" class="m3-state-layer" disabled={stale || page===1} onclick={()=>load(page-1)}>{t.prev}</button>
        <span>{page} / {Math.ceil((report?.total||0)/8)}</span>
        <button type="button" class="m3-state-layer" disabled={stale || !report?.more} onclick={()=>load(page+1)}>{t.next}</button>
      </div>
    {/if}
  {/if}
  {#if picked.length && !busy}
    <div class="summary" role="status">
      <b>{t.selected} · {picked.length}</b>
      {#if protectedCount}<small>{t.protected} · {protectedCount}</small>{/if}
      {#if total}<small>{t.estimate} · {(total/1048576).toFixed(2)} MiB</small>{/if}
    </div>
  {/if}
  {#if stale || issue}<p role="alert">{stale?t.stale:issue}</p>{/if}
  <footer>
    {#if scanning}
      <button type="button" class="m3-state-layer" onclick={()=>request.abort()}>{t.cancelScan}</button>
    {:else if busy}
      <button type="button" class="m3-state-layer" disabled={stopping} onclick={()=>stopping=true}>{stopping?t.stopping:t.stop}</button>
    {:else}
      {#if reviewing}
        <button type="button" class="m3-state-layer" onclick={()=>reviewing=false}>{t.back}</button>
      {:else}
        <button type="button" class="m3-state-layer" onclick={onclose}>{ui.writing.close}</button>
      {/if}
      {#if stale || finished || (!report && issue)}
        <button type="button" class="m3-state-layer" disabled={loading} onclick={()=>load(1,true)}>{t.recheck}</button>
      {/if}
      {#if !stale && (!finished || picked.length)}
        <button type="button" class="m3-state-layer primary" disabled={loading || !file || !canUpload || !picked.length}
          onclick={submit}>{finished?ui.writing.retry:!reviewing && picked.length>1?t.review:t.apply} · {picked.length}</button>
      {/if}
    {/if}
  </footer>
</dialog>
<style>
  .media-replacement fieldset {min-width:0}
  .media-replacement .tools {gap:.32rem}
  .media-replacement .tools button {padding:.48rem .76rem;font-size:.82rem}
  .media-replacement .paging {justify-content:space-between}
  .media-replacement .summary {display:flex;flex-wrap:wrap;align-items:center;gap:.32rem .8rem}
  .media-replacement .summary b {color:var(--primary)}
  .media-replacement li:has(:disabled) label {cursor:default}
  .media-replacement progress {display:block;width:100%;accent-color:var(--primary)}
  .media-replacement summary {cursor:pointer;color:var(--error)}
  .media-replacement details {overflow:auto;min-height:2rem;max-height:12rem}
  @media(max-width:34rem) {
    .media-replacement[open] {gap:.55rem}
    .media-replacement .tools button {padding:.42rem .58rem}
    .media-replacement img {width:2.75rem;height:2.75rem}
    .media-replacement footer button {padding:.48rem .78rem}
  }
</style>
