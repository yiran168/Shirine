<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import { dialogExit, showModalDialog } from "@utils/modal-dialog";
  import type { MediaReport } from "../../../../shared/media-references";
  import { getAdminText } from "../../i18n/adminI18n";
  import { editionsText } from "@i18n/editions";
  import { dateLabel } from "./editions/edition-api";
  import { workspace } from "./workspace-context";
  const { mediaApi } = workspace();

  let { objectKey, name, bucket, lang, inspectOnly, onclose, onremoved, removing = $bindable(false) }: {
    objectKey: string; name: string; bucket: string; lang: string; inspectOnly: boolean;
    onclose: () => void; onremoved: () => void; removing?: boolean;
  } = $props();
  const t = $derived(getAdminText(lang));
  const labels = $derived(editionsText(lang));
  let checking = $state(false);
  let accepted = $state(false);
  let report = $state<MediaReport | null>(null);
  let error = $state("");
  let controller: AbortController | undefined;

  function close() {
    if (!removing) onclose();
  }

  async function refresh() {
    if (checking || removing) return;
    const request = new AbortController();
    controller = request;
    checking = true;
    accepted = false;
    report = null;
    error = "";
    try {
      const result = await mediaApi.references(objectKey, request.signal);
      if (request.signal.aborted) return;
      if (result.success && result.report) report = result.report;
      else error = t.referenceFailure;
    } catch {
      if (!request.signal.aborted) error = t.referenceFailure;
    } finally {
      checking = false;
    }
  }

  async function moreReferences() {
    if (!report || checking || removing) return;
    const previous=report;
    checking=true; accepted=false;
    const request=controller=new AbortController();
    const nextPage=Math.floor(previous.examples.length/8)+1;
    try {
      const result=await mediaApi.references(objectKey,request.signal,nextPage);
      if(request.signal.aborted)return;
      const latest:MediaReport=result.report;
      if(!result.success || !latest){report=null;error=t.referenceFailure;return;}
      if(latest.revision!==previous.revision){report=null;error=t.referencesChanged;return;}
      const fresh=latest.examples.slice(previous.examples.length%8);
      report={...previous,examples:[...previous.examples,...fresh]};
    } finally { checking=false; }
  }

  async function remove() {
    if (inspectOnly || checking || removing || !report || (report.count > 0 && !accepted)) return;
    removing = true;
    error = "";
    try {
      const result = await mediaApi.delete(objectKey, report.revision);
      if (result.success) { onremoved(); return; }
      if (result.code === "MEDIA_IN_USE" && result.report) {
        report = result.report;
        error = t.referencesChanged;
      } else if (result.code === "MEDIA_CHANGED") {
        report = null;
        error = t.referencesChanged;
      } else {
        report = null;
        error = t.deletionFailed;
      }
    } catch {
      report = null;
      error = t.deletionFailed;
    } finally {
      removing = false;
      accepted = false;
    }
  }

  onMount(() => { void refresh(); });
  onDestroy(() => controller?.abort());
</script>

<dialog use:showModalDialog out:dialogExit aria-labelledby="media-action-title" oncancel={e => { e.preventDefault(); close(); }}
  class="media-preview flex items-center justify-center p-3 bg-black/50 backdrop-blur-sm">
  <button type="button" tabindex="-1" aria-hidden="true" class="fixed inset-0 cursor-default" onclick={close}></button>
  <section class="relative max-w-md w-full max-h-[92dvh] overflow-y-auto overscroll-contain p-5 rounded-3xl shadow-2xl bg-[var(--surface)] text-sm space-y-3">
    <h2 id="media-action-title" class="text-lg font-bold">{inspectOnly ? t.checkReferences : t.removeMedia}</h2>
    <div class="rounded-xl bg-[var(--surface-container)] p-3 [overflow-wrap:anywhere]">
      <p class="font-semibold">{name}</p>
      <p class="text-xs opacity-80 mt-1">{bucket} · {objectKey}</p>
    </div>
    {#if checking}<p role="status">{t.checkingReferences}</p>{/if}
    {#if error}<p role="alert" class="text-error">{error}</p>{/if}
    {#if report}
      {#if report.count}
        <p role="status" class="font-semibold">{t.referenceCount.replace("{count}", String(report.count))}</p>
        {#if report.scheduled && !inspectOnly}
          <p class="text-error">{labels.pauseMedia.replace("{count}", String(report.scheduled))}</p>
        {/if}
        {#if report.totals}
          <div class="flex flex-wrap gap-2 text-xs">
            {#each Object.entries(report.totals) as [kind,count]}
              <span class="rounded-full px-3 py-1 bg-[var(--secondary-container)] text-[var(--on-secondary-container)]">
                {t.referenceTypes[kind as keyof typeof t.referenceTypes]} · {count}
              </span>
            {/each}
          </div>
        {/if}
        <ul class="max-h-[30dvh] overflow-y-auto divide-y divide-[var(--outline-variant)]/40">
          {#each report.examples as ref}
            <li class="py-2 [overflow-wrap:anywhere]">
              <span class="text-primary font-medium">{t.referenceTypes[ref.kind]}</span>
              {ref.title || "#" + ref.id}
              {#if ref.state === "trash"}<span class="text-xs opacity-75"> · {labels.trash}</span>
              {:else if ref.state === "scheduled"}<span class="text-xs text-primary"> · {labels.schedule} · {dateLabel(ref.dueAt)}</span>
              {:else if ref.state === "paused"}<span class="text-xs text-error"> · {labels.paused}</span>
              {:else if ref.draft}<span class="text-xs opacity-75"> · {t.draft}</span>{/if}
            </li>
          {/each}
        </ul>
        {#if report.count > report.examples.length}
          <button type="button" disabled={checking||removing} class="m3-state-layer rounded-xl px-3 min-h-11 text-primary"
            onclick={moreReferences}>{labels.more} · {report.examples.length} / {report.count}</button>
        {/if}
      {:else}
        <p role="status">{t.noReferences}</p>
      {/if}
      {#if !inspectOnly}
        <p class="text-error">{t.irreversible}</p>
        {#if report.count}
          <label class="flex items-center gap-3 min-h-11 cursor-pointer">
            <input type="checkbox" class="shrink-0 size-5" bind:checked={accepted} disabled={removing} />
            {t.confirmRemoval}
          </label>
        {/if}
      {/if}
    {/if}
    <div class="flex flex-wrap justify-end gap-2">
      <button type="button" data-dialog-close class="min-h-11 rounded-full px-4 bg-[var(--surface-container)]" disabled={removing} onclick={close}>{t.cancel}</button>
      {#if error && !report}
        <button type="button" class="min-h-11 rounded-full px-4 bg-primary text-on-primary" onclick={refresh}>{t.retryCheck}</button>
      {:else if report && !inspectOnly}
        <button type="button" class="min-h-11 rounded-full px-4 bg-[var(--error)] text-[var(--on-error)] disabled:opacity-50"
          disabled={removing || checking || (report.count > 0 && !accepted)} onclick={remove}>{removing ? t.removing : t.removeMedia}</button>
      {/if}
    </div>
  </section>
</dialog>
