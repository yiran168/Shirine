<script lang="ts">
  import type { Snippet } from "svelte";
  import { getAdminText } from "@i18n/adminI18n";
  import { getContentText } from "@i18n/adminContent";
  import { momentsApi, postsApi } from "@services/api";
  import { dialogExit, showModalDialog } from "@utils/modal-dialog";
  import { taxonomyItems, type Labels, type WritingRow } from "@utils/admin-writing-list";
  import type { WritingKind } from "../../../../shared/writing-calendar";
  import AdminProgress from "./AdminProgress.svelte";
  import TaxonomyReview from "./TaxonomyReview.svelte";
  import { taxonomyPreview, retryTaxonomy, runTaxonomy, type TaxonomyPlan, type Taxonomy } from "@utils/post-taxonomy";

  let {
    adminLang, taxSource, items, labels, tagBusy = $bindable(), taxonomy = $bindable(),
    rowsLocked, listBusy, listFailed, listFeedback, errorMsg, successMsg,
    showMessage, loadContentList, closeTagManager, focusTaxonomy, addTag, applied,
  }: {
    adminLang: string; taxSource: WritingKind; items: WritingRow[]; labels: Labels;
    taxonomy: Taxonomy; tagBusy: boolean; rowsLocked: boolean; listBusy: boolean; listFailed: boolean;
    listFeedback: Snippet<[WritingKind]>; errorMsg: string; successMsg: string;
    showMessage: (message: string, isError?: boolean) => void;
    loadContentList: (tab: WritingKind) => Promise<void>;
    closeTagManager: () => void;
    focusTaxonomy: (name: string | false, kind: Taxonomy) => void;
    addTag: (name: string) => void;
    applied: (plan: TaxonomyPlan) => void;
  } = $props();

  const at = $derived(getAdminText(adminLang));
  const copy = $derived(getContentText(adminLang));
  const taxonomyRows = $derived(labels[taxonomy]);
  const missingCount = $derived(labels.missing[taxonomy]);
  const taxItems = $derived(taxonomyItems(items));
  let newTagName = $state("");
  let renamingOldTag = $state("");
  let renamingNewTag = $state("");
  let fillMissing = $state(false);
  let taxPlan = $state<TaxonomyPlan>();
  let taxPending = $state(false);
  let taxPaused = $state(false);
  let taxMerging = $state(false);

  function handleAddNewTag() {
    const name = newTagName.trim();
    if (!name || rowsLocked) return;
    if (/[,，]/.test(name)) return showMessage(copy.oneTag, true);
    if (labels.tag.some(tag => tag.name === name)) return showMessage(copy.tagExists, true);
    addTag(name);
    newTagName = "";
  }

  function updateTag(oldName: string, replacement?: string) {
    if (rowsLocked) return;
    const next = replacement?.trim() || "";
    if (replacement !== undefined && (!next || next === oldName)) { renamingOldTag = ""; return; }
    if (taxonomy === "tag" && /[,，]/.test(next)) return showMessage(copy.oneTag, true);
    taxPlan = taxonomyPreview(taxItems, taxonomy, oldName, next);
    fillMissing = false;
    taxMerging = !!oldName && !!next && taxonomyRows.some(tag => tag.name === next);
    taxPending = taxPaused = false;
    renamingOldTag = renamingNewTag = "";
  }

  async function prepareRemaining() {
    if (!taxPlan || rowsLocked) return;
    const current = taxPlan;
    await loadContentList(taxSource);
    if (listFailed || listBusy || current !== taxPlan) return;
    taxPlan = retryTaxonomy(current, taxItems);
    taxPending = taxPaused = false;
  }

  async function applyTaxonomy() {
    if (!taxPlan || rowsLocked || tagBusy || taxPending) return;
    const plan = taxPlan;
    tagBusy = true;
    taxPending = true;
    try {
      const writer = taxSource === "moments" ? momentsApi : postsApi;
      await runTaxonomy(plan, (id, data) => writer.update(id, data), () => taxPaused);
      if (!plan.rows.every(row => row.status === "saved" || row.status === "skipped")) return;
      applied(plan);
      if (!plan.rows.length) taxPlan = undefined;
    } finally {
      try { await loadContentList(taxSource); } finally { tagBusy = false; }
    }
  }
</script>

<dialog use:showModalDialog out:dialogExit data-record-dialog class="admin-modal tag-manager" closedby={tagBusy ? "none" : "any"}
  oncancel={e => { e.preventDefault(); closeTagManager(); }} aria-labelledby="tags-heading">
  <div class="tags-content">
    <header>
      <h2 id="tags-heading">{at.composer.taxTitle}</h2>
      <button type="button" aria-label={at.writing.close} class="m3-state-layer" data-dialog-close
        disabled={tagBusy} onclick={closeTagManager}>×</button>
    </header>
    {#if taxPlan}
      {@render listFeedback(taxSource)}
      <TaxonomyReview lang={adminLang} plan={taxPlan} moment={taxSource==="moments"} busy={tagBusy} locked={rowsLocked} merging={taxMerging}
        pending={taxPending} paused={taxPaused} onrun={applyTaxonomy} onretry={prepareRemaining}
        onpause={() => taxPaused = true} onback={() => taxPlan = undefined}/>
    {:else}
    <div class="flex flex-wrap gap-2">
      {#each ["tag", "category"] as kind}
        <button type="button" class="m3-state-layer" class:primary={kind === taxonomy} aria-pressed={kind === taxonomy}
          onclick={() => { taxonomy = kind as Taxonomy; fillMissing=false; renamingOldTag = renamingNewTag = ""; }}>
          {kind === "tag" ? at.composer.tags : at.composer.category}
        </button>
      {/each}
    </div>
    {#if taxSource === "moments"}
    <p>{at.composer.momentTaxHelp}</p>
    {:else if taxonomy === "tag"}
    <p>{copy.tagHelp}</p>
    <form onsubmit={e => { e.preventDefault(); handleAddNewTag(); }}>
      <input type="text" bind:value={newTagName} placeholder={copy.tagName} aria-label={copy.tagName} disabled={rowsLocked} />
      <button type="submit" class="primary m3-state-layer" disabled={rowsLocked || !newTagName.trim()}>{copy.addTag}</button>
    </form>
    {:else}<p>{at.composer.taxHelp}</p>{/if}
    {#if errorMsg}<p role="alert" class="text-error">{errorMsg}</p>{/if}
    {#if successMsg}<p role="status">{successMsg}</p>{/if}
    {#if tagBusy}<AdminProgress compact label={at.inbox.loading}/>{/if}
    {@render listFeedback(taxSource)}
    <ul aria-busy={tagBusy || listBusy}>
      {#if missingCount}
        <li>
          <div>
            <button class="m3-state-layer" type="button" disabled={rowsLocked}
              onclick={() => focusTaxonomy(false,taxonomy)}>{taxonomy==="tag"?at.composer.untagged:at.composer.unclassified}</button>
            <small>{(taxSource==="moments"?at.composer.momentCount:copy.count).replace("{n}",String(missingCount))}</small>
          </div>
          {#if fillMissing}
            <form onsubmit={e => {e.preventDefault(); updateTag("",renamingNewTag);}}>
              <input type="text" bind:value={renamingNewTag} disabled={rowsLocked} list="fill-choices"
                aria-label={taxonomy === "tag" ? copy.tagName : at.composer.category}/>
              <datalist id="fill-choices">{#each taxonomyRows as row}<option value={row.name}></option>{/each}</datalist>
              <button type="submit" class="primary m3-state-layer" disabled={rowsLocked || !renamingNewTag.trim()}>{at.composer.taxReview}</button>
              <button type="button" class="m3-state-layer" onclick={() => {fillMissing=false;renamingNewTag="";}}>{at.cancel}</button>
            </form>
          {:else}
            <button type="button" class="m3-state-layer" disabled={rowsLocked}
              onclick={()=>{fillMissing=true;renamingOldTag=renamingNewTag="";}}>{at.composer.fillMetadata}</button>
          {/if}
        </li>
      {/if}
      {#each taxonomyRows as tag (tag.name)}
        <li>
          <div>
            <button class="m3-state-layer tax-link" type="button" disabled={rowsLocked || !tag.count}
            onclick={() => focusTaxonomy(tag.name,taxonomy)}><strong>{taxonomy === "tag" ? "#" : ""}{tag.name}</strong></button>
            <small>{(taxSource==="moments"?at.composer.momentCount:copy.count).replace("{n}", String(tag.count))}</small>
          </div>
          {#if renamingOldTag === tag.name}
            <form onsubmit={e => { e.preventDefault(); updateTag(tag.name, renamingNewTag); }}>
              <input type="text" bind:value={renamingNewTag} disabled={rowsLocked}
                placeholder={taxonomy === "tag" ? copy.tagName : at.composer.category} aria-label={taxonomy === "tag" ? copy.tagName : at.composer.category} />
              <button type="submit" class="primary m3-state-layer" disabled={rowsLocked || !renamingNewTag.trim() || renamingNewTag.trim() === tag.name}>{at.composer.taxReview}</button>
              <button type="button" class="m3-state-layer" disabled={tagBusy}
                onclick={() => { renamingOldTag = renamingNewTag = ""; }}>{at.cancel}</button>
            </form>
          {:else}
            <div>
              <button type="button" class="m3-state-layer" disabled={rowsLocked}
                onclick={() => { fillMissing=false; renamingOldTag = tag.name; renamingNewTag = tag.name; }}>{copy.rename}</button>
              <button type="button" class="remove m3-state-layer" disabled={rowsLocked}
                onclick={() => updateTag(tag.name)}>{at.delete}</button>
            </div>
          {/if}
        </li>
      {:else}
        {#if !missingCount && !listBusy && !listFailed}<li>{taxonomy === "tag" ? copy.noTags : at.composer.taxEmpty}</li>{/if}
      {/each}
    </ul>
    {/if}
  </div>
</dialog>

<style>
  .tag-manager { width: min(94vw, 38rem); }
  .tags-content {
    display: flex; flex-direction: column; max-height: 92dvh; overflow-y: auto; gap: .75rem; padding: 1.25rem;
    font-size: .88rem; overflow-wrap: anywhere;
  }
  .tags-content :is(header, form, li, li > div) {
    display: flex; align-items: center; flex-wrap: wrap; gap: .5rem;
  }
  .tags-content header, .tags-content li { justify-content: space-between; }
  .tags-content h2 { font-size: 1.25rem; font-weight: 700; }
  .tags-content li form { flex: 1 0 100%; }
  .tags-content small, .tags-content p:first-of-type { color: var(--on-surface-variant); }
  .tags-content ul { overflow-y: auto; min-height: min(5rem, 28dvh); }
  .tags-content li { border-top: 1px solid var(--outline-variant); padding: .65rem .3rem; }
  .tags-content input {
    min-width: min(9rem, 100%); flex: 1; min-height: 44px; padding: .5rem .75rem; font-size: 1rem;
    background: var(--surface-container-low); border: 1px solid var(--outline-variant); border-radius: .8rem;
  }
  .tags-content button {
    min-height: 44px; min-width: 44px; border-radius: 1.5rem; padding-inline: .75rem; color: var(--primary);
  }
  .tags-content button:disabled { opacity: .5; }
  .tags-content header button { font-size: 1.3rem; }
  .tags-content .primary { background: var(--primary); color: var(--on-primary); }
  .tags-content .remove { color: var(--error); }
  .tags-content .tax-link { padding-inline: .25rem; color:var(--primary); max-width:100%; overflow-wrap:anywhere; text-align:start; }
  @media (max-height: 450px) {
    .tags-content { display: block; }
    .tags-content ul, .tags-content form { margin-top: .75rem; }
  }
</style>
