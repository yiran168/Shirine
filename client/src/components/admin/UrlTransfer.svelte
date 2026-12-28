<script lang="ts">
  import { workspace } from "./workspace-context";
  import { onDestroy } from "svelte";
  import { mediaUpgradeText } from "@i18n/mediaUpgrade";
  import { getAdminText } from "@i18n/adminI18n";
  import StoragePicker from "./StoragePicker.svelte";
  const { actor } = workspace();
  let {lang,storage=$bindable(""),busy=$bindable(false),onstored,original,disabled=false}: {
    lang:string;storage?:string;busy?:boolean;onstored:(url:string)=>void;
    original?:(address:string)=>boolean;disabled?:boolean;
  }=$props();
  const t=$derived(mediaUpgradeText(lang));
  const ui=$derived(getAdminText(lang));
  let address=$state("");
  let canUpload=$state(false);
  let issue=$state("");
  let saved=$state(false);
  const controller=new AbortController();
  onDestroy(()=>controller.abort());
  function useLink(){
    if (busy || disabled || !original) return;
    if (original(address.trim())){address="";issue="";} else issue=ui.library.invalid;
  }
  async function upload(){
    if (busy || disabled || !canUpload || !storage || !address.trim()) return;
    const destination=storage;
    busy=true; issue=""; saved=false;
    try {
      const {transferImage}=await import("@utils/session-media");
      const url=await transferImage(address.trim(),destination,controller.signal,actor ?? 0);
      if (controller.signal.aborted) return;
      if (!url) {issue=t.failed; return;}
      onstored(url); saved=true; address="";
    } catch {issue=t.failed;}
    finally {busy=false;}
  }
  export function hasAddress(){return !!address.trim();}
</script>
<fieldset disabled={busy} aria-busy={busy}>
  <input type="url" inputmode="url" maxlength="2048" aria-label={ui.library.url} placeholder="https://…" bind:value={address} oninput={()=>{issue="";saved=false;}}
    onkeydown={e=>{if(e.key==="Enter"){e.preventDefault();if(original) useLink();else void upload();}}}/>
  <div class="actions">
    {#if original}
      <button type="button" class="m3-state-layer" disabled={!address.trim() || disabled} onclick={useLink}>{t.external}</button>
    {/if}
    <StoragePicker {lang} bind:value={storage} bind:canUpload uploadOnly label={ui.library.bucket} onchange={()=>{}}/>
    <button type="button" class="m3-state-layer store" disabled={!address.trim() || disabled || !canUpload}
      onclick={upload}>{busy?t.busy:t.bucket}</button>
  </div>
  {#if issue}<small role="alert">{issue}</small>
  {:else if saved}<small role="status">{t.done}</small>
  {:else}<small>{t.hint}</small>{/if}
</fieldset>
<style>
  fieldset { border:0; min-width:0; display:grid; gap:.65rem; }
  .actions { display:flex; align-items:center; flex-wrap:wrap; gap:.55rem; }
  button,input { min-height:2.75rem; background:var(--surface-container-high); border-radius:1rem; padding:.55rem .95rem; }
  button.store { color:var(--on-primary-container); background:var(--primary-container); }
  input { width:100%; min-width:0; }
  small { font-size:.82rem; color:var(--on-surface-variant); }
  small[role="alert"] { color:var(--error); }
  button:disabled { opacity:.5; }
</style>
