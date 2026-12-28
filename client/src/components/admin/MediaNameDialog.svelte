<script lang="ts">
  import { untrack } from "svelte";
  import { getAdminText } from "@i18n/adminI18n";
  import { workspace } from "./workspace-context";
  import { dialogExit, showModalDialog } from "@utils/modal-dialog";
  import { fileName, type MediaFile } from "@utils/media-library";
  const { mediaApi } = workspace();

  let { file, lang, legacy, onclose, onname }: {
    file: MediaFile; lang: string; legacy?: string;
    onclose: () => void; onname: (name: string, saved: boolean) => void;
  } = $props();
  const ui = $derived(getAdminText(lang));
  const t = $derived(ui.library);
  const original = $derived(fileName(file));
  let previous = $state(untrack(() => file.displayName ?? ""));
  let value = $state(untrack(() => previous || legacy || original));
  let pending = $state(false);
  let issue = $state("");
  function close() {
    if (!pending) onclose();
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (pending) return;
    const next = value.trim();
    if (!next || Array.from(next).length > 120 || /[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]|https?:\/\/|\/api\/(?:upload\/)?blob\//i.test(next)) {
      issue = t.nameInvalid;
      return;
    }
    pending = true;
    issue = "";
    try {
      const res = await mediaApi.rename(file.key, !!file.isPreset, next === original ? "" : next, previous);
      if (res.success) onname(res.name, true);
      else if (res.code === "MEDIA_NAME_CONFLICT") {
        previous = res.name;
        onname(previous, false);
        issue = t.nameConflict;
      } else issue = res.error || ui.writing.error;
    } finally {
      pending = false;
    }
  }
</script>

<dialog use:showModalDialog out:dialogExit aria-labelledby="media-name-heading"
  oncancel={e => { e.preventDefault(); close(); }}
  class="media-preview flex items-center justify-center p-3 bg-black/50 backdrop-blur-sm">
  <button type="button" tabindex="-1" aria-hidden="true" class="fixed inset-0 cursor-default" onclick={close}></button>
  <form onsubmit={submit} class="relative w-full max-w-md max-h-[92dvh] overflow-y-auto overscroll-contain rounded-3xl p-5 bg-[var(--surface)] text-sm space-y-4 [overflow-wrap:anywhere]">
    <h2 id="media-name-heading" class="font-bold text-lg">{t.libraryName}</h2>
    <div class="rounded-2xl bg-[var(--surface-container)] p-3 text-xs space-y-1">
      <p>{t.originalName} · {original}</p>
      <p>{file.isPreset ? t.presets : t.bucket} · {file.key}</p>
      {#if previous}<p>{t.currentName} · <strong>{previous}</strong></p>{/if}
      {#if legacy && legacy !== previous}
        <p>{t.previousName} · {legacy}</p>
        <button type="button" class="m3-state-layer text-primary rounded-full px-3 min-h-11" disabled={pending} onclick={() => value = legacy || original}>{t.usePrevious}</button>
      {/if}
    </div>
    <label class="grid gap-2">
      {t.libraryName}
      <input class="w-full bg-[var(--surface-container)] rounded-xl px-3 py-3 text-base" bind:value disabled={pending}
        oninput={() => issue = ""} required maxlength="240" autocomplete="off" aria-describedby="media-name-hint" />
      <span id="media-name-hint" class="text-xs text-[var(--on-surface-variant)]">{t.libraryHint}</span>
    </label>
    {#if issue}<p role="alert" class="text-error">{issue}</p>{/if}
    <div class="flex flex-wrap items-center gap-1 justify-end">
      <button type="button" class="m3-state-layer rounded-full mr-auto min-h-11 px-2 text-primary" disabled={pending} onclick={() => { value = original; issue = ""; }}>{t.resetName}</button>
      <button type="button" data-dialog-close class="m3-state-layer rounded-full min-h-11 px-3" disabled={pending} onclick={close}>{ui.cancel}</button>
      <button type="submit" class="m3-state-layer rounded-full min-h-11 px-4 bg-primary text-on-primary disabled:opacity-50" disabled={pending || !value.trim()}>{t.saveName}</button>
    </div>
  </form>
</dialog>
