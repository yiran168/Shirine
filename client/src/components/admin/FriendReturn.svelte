<script lang="ts">
  import { getAdminText } from "@i18n/adminI18n";
  import { dialogExit, showModalDialog } from "@utils/modal-dialog";
  import { friendsApi } from "@/services/api";

  let { lang, record, close }: {
    lang:string; record: { id:number; name:string; reviewVersion:number }; close:(saved:boolean)=>void;
  } = $props();
  const at = $derived(getAdminText(lang));
  const cp = $derived(at.composer);
  let reason = $state("");
  let saving = $state(false);
  let error = $state("");
  export function busy() { return saving; }
  export function changed() { return !!reason.trim(); }

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (saving || !reason.trim()) return;
    saving = true;
    error = "";
    try {
      const res = await friendsApi.update(record.id,{ status:"returned", reason:reason.trim(),reviewVersion:record.reviewVersion });
      if (res.success) close(true);
      else error = res.error || at.writing.retry;
    } catch { error = at.writing.retry; }
    finally { saving = false; }
  }
</script>

<dialog use:showModalDialog out:dialogExit class="admin-modal" closedby={saving ? "none" : "any"}
  oncancel={e => {e.preventDefault(); if (!saving) close(false);}} aria-labelledby="return-link-title">
  <form onsubmit={submit}>
    <h2 id="return-link-title">{cp.friendReturn} · {record.name}</h2>
    <label>{cp.friendReason}
      <textarea required maxlength="500" rows="4" bind:value={reason} disabled={saving}></textarea>
    </label>
    <p>{cp.friendPrivate}</p>
    {#if error}<p role="alert">{error}</p>{/if}
    <footer>
      <button type="button" class="m3-state-layer" data-dialog-close onclick={() => close(false)} disabled={saving}>{at.cancel}</button>
      <button type="submit" class="m3-state-layer" disabled={saving || !reason.trim()}>{saving ? "…" : cp.friendReturn}</button>
    </footer>
  </form>
</dialog>

<style>
  dialog { width: min(92vw,29rem); margin: auto; max-height: 90dvh; background: var(--surface); color: var(--on-surface); border-radius: 1.7rem; padding: 1.4rem; }
  dialog::backdrop { background: rgb(0 0 0 / .38); }
  form { display: grid; gap: .9rem; overflow-wrap: anywhere; }
  h2 { font-size: 1.15rem; font-weight: 650; }
  textarea { display: block; margin-top: .5rem; width: 100%; font-size: 1rem; border: 1px solid var(--outline-variant); padding: .75rem; border-radius: 1rem; background: var(--surface-container-low); }
  p { font-size: .85rem; color: var(--on-surface-variant); }
  [role="alert"] { color: var(--error); }
  footer { display: flex; flex-wrap: wrap; gap: .5rem; justify-content: flex-end; }
  button { border-radius: 2rem; padding-inline: 1rem; min-height: 44px; color: var(--primary); }
  button[type="submit"] { color: var(--on-primary); background: var(--primary); }
  button:disabled { opacity: .55; }
</style>
