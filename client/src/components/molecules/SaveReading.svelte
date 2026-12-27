<script lang="ts">
  import { untrack } from "svelte";
  import { getCurrentLang } from "@i18n/current-language";
  import { readingText } from "@i18n/reading";
  import { shelf, type ItemKind } from "@/stores/reading.svelte";
  import { authStore } from "@/stores/auth";
  import { showModalDialog } from "@utils/modal-dialog";
  import { showSnackbar } from "@utils/snackbar";

  let {
    kind,
    id,
    compact = false,
    onchange,
  }: { kind: ItemKind; id: number; compact?: boolean; onchange?: () => void } = $props();
  const t = readingText(getCurrentLang());
  let opened = $state(false);
  let folder = $state("");
  let error = $state(false);
  const listId = $props.id();
  const current = $derived(shelf.saved.find(row => row.id === id && row.kind === kind));
  const options = $derived([...new Set(shelf.saved.map(r => r.folder).filter(Boolean))]);
  const title = $derived(current ? t.savedItem : t.save);
  $effect(() => {
    const uid = authStore.user?.id;
    if (!uid) opened = false;
    if (uid && kind !== "post") void untrack(() => shelf.load(uid));
  });
  async function open() {
    const uid = authStore.user?.id;
    if (!uid) return authStore.openAuthModal("login");
    if (!shelf.ready) await shelf.load(uid);
    if (!shelf.ready) return showSnackbar(t.error);
    folder = current?.folder ?? "";
    opened = true;
    error = false;
  }
  async function change(destination?: string) {
    error = false;
    if (!(await shelf.save(kind, id, destination))) {
      error = true;
      return;
    }
    opened = false;
    onchange?.();
  }
</script>

<button class="save m3-state-layer" type="button" aria-label={title} {title} aria-pressed={!!current}
  onclick={open} data-pagefind-ignore>
  <svg aria-hidden="true" viewBox="0 0 24 24" width="19" height="19" fill={current?"currentColor":"none"}
    stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M6 4q0-1 1-1h10q1 0 1 1v17l-6-4-6 4Z"/></svg>
  {#if !compact}{title}{/if}
</button>
{#if opened}
  <dialog use:showModalDialog aria-label={t.saved} oncancel={()=>opened=false}>
    <form onsubmit={event=>{event.preventDefault();void change(folder);}}>
      <strong>{current?t.move:t.saved}</strong>
      <label>{t.folder}
        <input type="text" list={listId} maxlength="48" bind:value={folder} placeholder={t.defaultFolder} />
        <datalist id={listId}>{#each options as option}<option value={option}></option>{/each}</datalist>
      </label>
      {#if options.length}
        <div class="options">
          {#each ["",...options] as name}
            <button type="button" aria-pressed={name===folder} onclick={()=>folder=name}>{name||t.defaultFolder}</button>
          {/each}
        </div>
      {/if}
      {#if error}<p class="text-error" role="alert">{t.error}</p>{/if}
      <div class="buttons">
        {#if current}<button type="button" class="text-error" disabled={shelf.busy} onclick={()=>change()}>{t.remove}</button>{/if}
        <button type="button" data-dialog-close onclick={()=>opened=false}>{t.cancel}</button>
        <button type="submit" class="primary" disabled={shelf.busy}>{t.confirm}</button>
      </div>
    </form>
  </dialog>
{/if}
<style>
  button {
    color: var(--primary);
    font-weight: 600;
    font-size: 0.85rem;
    min-height: 44px;
    min-width: 44px;
    padding: 0 0.8rem;
    border-radius: 2rem;
    cursor: pointer;
  }
  .save {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.35rem;
    vertical-align: middle;
  }
  .save[aria-pressed="true"],
  .options [aria-pressed="true"] {
    background: var(--secondary-container);
    color: var(--on-secondary-container);
  }
  dialog {
    padding: 0;
    margin: auto;
    width: min(24rem, calc(100% - 2rem));
    max-height: 90dvh;
    border-radius: 1.6rem;
    color: var(--on-surface);
    background: var(--surface-container-low);
    box-shadow: var(--m3-elevation-3);
  }
  dialog::backdrop {
    background: color-mix(in srgb, var(--on-surface) 24%, transparent);
  }
  form,
  label {
    display: grid;
    min-width: 0;
    gap: 0.8rem;
  }
  form {
    padding: 1.3rem;
    font-size: 1rem;
    text-align: left;
  }
  label {
    font-size: 0.86rem;
    color: var(--on-surface-variant);
  }
  input {
    min-width: 0;
    width: 100%;
    font-size: 1rem;
    background: var(--surface-container-high);
    border-radius: 0.8rem;
    padding: 0.8rem;
    color: var(--on-surface);
  }
  .options,
  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 0.2rem;
  }
  .options {
    max-height: 25dvh;
    overflow: auto;
  }
  .options button {
    overflow-wrap: anywhere;
  }
  .buttons {
    justify-content: flex-end;
  }
  button.primary {
    background: var(--primary);
    color: var(--on-primary);
  }
  button.text-error {
    color: var(--error);
    margin-right: auto;
  }
</style>
