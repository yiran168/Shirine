<script lang="ts">
  import { onMount } from "svelte";
  import { workspace } from "./workspace-context";
  import type { RecentUpload } from "@services/session-uploads";
  import { getAdminText } from "@i18n/adminI18n";
  import { mediaUpgradeText } from "@i18n/mediaUpgrade";
  import { dialogExit,showModalDialog } from "@utils/modal-dialog";
  import "./media-dialog.css";
  const { mediaApi } = workspace();

  let {files,lang,written,onclose}:{
    files:RecentUpload[]; lang:string; written?:Promise<void>; onclose:()=>void;
  }=$props();
  const t=$derived(mediaUpgradeText(lang));
  let checking=$state(true), deleting=$state(false), failed=$state(false);
  let unused=$state.raw<RecentUpload[]>([]);
  let picked=$state<string[]>([]);
  async function check(signal:AbortSignal) {
    await written;
    const safe=new Set<string>();
    for (const bucket of new Set(files.map(f=>f.storage))) {
      const group=files.filter(f=>f.storage===bucket);
      for (let i=0;i<group.length;i+=30) {
        if(signal.aborted)return;
        const keys=group.slice(i,i+30).map(f=>f.key);
        const result=await mediaApi.usage(bucket,keys,signal);
        if(!result.success || !Array.isArray(result.unused)) {failed=true;continue;}
        for(const key of result.unused) if(keys.includes(key))safe.add(key);
      }
    }
    if(signal.aborted)return;
    unused=files.filter(f=>safe.has(f.key));
    checking=false;
    if(!unused.length && !failed) onclose();
  }
  onMount(()=>{
    const controller=new AbortController();
    void check(controller.signal).catch(()=>{failed=true;checking=false;});
    return ()=>controller.abort();
  });
  async function remove(){
    if(deleting || checking || !picked.length || !confirm(getAdminText(lang).irreversible+" ("+picked.length+")"))return;
    deleting=true;
    try {
      const kept:RecentUpload[]=[];
      for(const file of unused){
        // Deliberately omit confirmedReferences. The server rechecks every
        // source and refuses deletion if any new reference has appeared.
        if(!picked.includes(file.key)) kept.push(file);
        else if(!(await mediaApi.delete(file.key)).success)failed=true;
      }
      unused=kept;picked=[];
      if(!failed && !kept.length)onclose();
    } finally {deleting=false;}
  }
</script>
<dialog use:showModalDialog out:dialogExit class="media-confirm" aria-labelledby="session-title" oncancel={e=>{e.preventDefault();if(!deleting)onclose();}}>
  <h2 id="session-title">{t.cleanup}</h2>
  {#if checking}<p role="status">{t.check}</p>
  {:else if unused.length}
    <p>{t.unused}</p>
    <ul>
      {#each unused as file (file.key)}
        <li><label><input type="checkbox" disabled={deleting} bind:group={picked} value={file.key}/>
          <span>{file.name}<small>{file.storage} · {Math.ceil(file.size/1024)} KiB · {file.key.slice(-13)}</small></span>
        </label></li>
      {/each}
    </ul>
  {/if}
  {#if failed}<p role="alert">{t.skipped}</p>{/if}
  <footer>
    <button type="button" class="m3-state-layer" disabled={deleting} onclick={onclose}>{t.keep}</button>
    {#if unused.length}
      <button type="button" class="danger m3-state-layer" disabled={deleting || !picked.length} aria-busy={deleting} onclick={remove}>{t.deleteSelected} · {picked.length}</button>
    {/if}
  </footer>
</dialog>
