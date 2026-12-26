<script lang="ts">
  import { onDestroy,onMount,untrack } from "svelte";
  import { mediaApi,uploadFile } from "@services/api";
  import { getAdminText } from "@i18n/adminI18n";
  import { mediaUpgradeText } from "@i18n/mediaUpgrade";
  import { dialogExit,showModalDialog } from "@utils/modal-dialog";
  import type { MediaTarget } from "../../../../shared/media-references";
  import StoragePicker from "./StoragePicker.svelte";
  import "./media-dialog.css";

  let {lang,name,original,src,storage,onclose,refresh,busy=$bindable(false)}:{
    lang:string; name:string; original:string; src:string; storage:string; busy?:boolean;
    onclose:()=>void; refresh:()=>void;
  }=$props();
  const t=$derived(mediaUpgradeText(lang));
  const ui=$derived(getAdminText(lang));
  let destination=$state(untrack(()=>storage));
  let canUpload=$state(false);
  let loading=$state(false);
  let issue=$state("");
  let targets=$state.raw<MediaTarget[]>([]);
  let page=$state(1), more=$state(false), updated=$state(0);
  let picked=$state<string[]>([]);
  let file=$state<File>();
  let preview=$state("");
  const request=new AbortController();
  const id=(r:MediaTarget)=>r.kind+":"+r.id;
  const total=$derived(picked.length*(file?.size||0));

  onMount(()=>{void load(1);});
  onDestroy(()=>{request.abort();if(preview)URL.revokeObjectURL(preview);});
  function choose(input:HTMLInputElement) {
    if(preview) URL.revokeObjectURL(preview);
    file=input.files?.[0]; input.value=""; preview=""; issue="";
    if(file && (!/^image\/(png|jpeg|webp|gif|avif)$/.test(file.type) || file.size>10*1024*1024)) {
      file=undefined;issue=t.failed;
    }
    if(file) preview=URL.createObjectURL(file);
  }
  async function load(next:number) {
    if (loading || busy) return;
    loading=true; issue=""; picked=[];
    try {
      const r=await mediaApi.replacements(original,next,request.signal);
      if(!r.success){issue=t.conflict;targets=[];return;}
      if(!r.total && !r.targets.length) next=1;
      if(next>1 && !r.targets.length){loading=false;return load(1);}
      targets=r.targets;more=r.more;page=next;
    } finally {loading=false;}
  }
  async function submit() {
    const chosen=targets.filter(item=>item.revision && picked.includes(id(item)));
    if (!file || !chosen.length || busy || loading || !canUpload) return;
    const image=file,bucket=destination;
    busy=true;issue="";updated=0;
    let failed=false;
    try {
      for (const {kind,id,revision} of chosen) {
        const result=await uploadFile(image,bucket,{original,reference:{kind,id,revision:revision!}});
        if (!result.success) failed=true;
        else updated++;
      }
    } finally {
      busy=false;
      if (updated) refresh();
      await load(1);
      if (failed) issue=t.conflict;
    }
  }
</script>
<dialog use:showModalDialog out:dialogExit class="media-confirm" aria-labelledby="replace-title"
  oncancel={event=>{event.preventDefault();if(!busy)onclose();}}>
  <h2 id="replace-title">{t.replace}</h2>
  <div class="choices"><img alt="" src={src}/><b>{name}</b></div>
  <p>{t.kept}</p>
  <fieldset disabled={busy}>
    <StoragePicker {lang} bind:value={destination} bind:canUpload uploadOnly label={ui.library.bucket} onchange={()=>{}}/>
  </fieldset>
  <div class="choices">
    <label class="pick m3-state-layer">{t.choose}<input type="file" class="sr-only" accept="image/png,image/jpeg,image/webp,image/gif,image/avif" disabled={busy} onchange={e=>choose(e.currentTarget)}/></label>
    {#if file}<img alt="" src={preview}/><small>{file.name}</small>{/if}
  </div>
  {#if loading}<p role="status">{t.check}</p>
  {:else if targets.length}
    <b>{t.where}</b>
    <ul>
      {#each targets as row (id(row))}
        <li><label><input type="checkbox" value={id(row)} bind:group={picked} disabled={!row.revision || busy}/>
          <span>{ui.referenceTypes[row.kind]} · {row.title || "#"+row.id}
            <small>{row.revision ? "#"+row.id+" × "+row.occurrences : t.locked}{#if row.restricted} · {t.protected}{/if}</small>
          </span>
        </label></li>
      {/each}
    </ul>
    {#if more || page>1}
      <div class="choices">
        <button type="button" disabled={busy || page===1 || !!picked.length} onclick={()=>load(page-1)}>{t.prev}</button>
        <span>{page}</span>
        <button type="button" disabled={busy || !more || !!picked.length} onclick={()=>load(page+1)}>{t.next}</button>
      </div>
    {/if}
  {:else if !issue}<p>{ui.noReferences}</p>{/if}
  {#if updated}<p role="status">{t.updated} · {updated}</p>{/if}
  {#if issue}<p role="alert">{issue} <button type="button" disabled={busy} onclick={()=>load(page)}>{ui.writing.retry}</button></p>{/if}
  <footer>
    {#if total}<small>{(total/1048576).toFixed(2)} MiB</small>{/if}
    <button type="button" class="m3-state-layer" disabled={busy} onclick={onclose}>{ui.writing.close}</button>
    <button type="button" class="m3-state-layer primary" disabled={busy || loading || !file || !canUpload || !picked.length}
      aria-busy={busy} onclick={submit}>{busy?t.busy:t.apply} · {picked.length}</button>
  </footer>
</dialog>
