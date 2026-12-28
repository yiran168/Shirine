<script lang="ts">
  import { onMount, tick, type Component } from "svelte";
  import type { PanelStatus } from "@utils/admin-panel.svelte";
  import { getAdminText } from "@i18n/adminI18n";
  import { getUserMenuText } from "@i18n/userMenu";
  import { workspaceText } from "@i18n/workspace";
  import { readCollection, saveCollection } from "@services/collections";
  import { collectionSnapshot } from "@utils/collection-editor";
  import { collectionRows, isCollectionList, type CollectionKey } from "../../../../../shared/site-sections";
  import { collectionEditors, type CollectionProps } from "./registry";

  let { section, lang, status, showMessage }: {
    section: CollectionKey;
    lang: string;
    status: PanelStatus;
    showMessage: (message: string, isError?: boolean) => void;
  } = $props();
  const at = $derived(getAdminText(lang));
  const text = $derived(workspaceText(lang));
  let Editor = $state.raw<Component<CollectionProps>>();
  let rows = $state<object[]>([]);
  let original = "";
  let version = "";
  let loading = $state(true);
  let saving = $state(false);
  let failed = $state(false);
  let conflict = $state(false);
  let assetError = $state(false);
  let attempt = $state(0);
  let notice = $state<HTMLDivElement>();
  const controller = new AbortController();

  export function changed() {
    return !!version && original !== collectionSnapshot(rows);
  }
  export function busy() {
    return saving;
  }

  async function load() {
    if (saving || (changed() && !window.confirm(at.discardEdits))) return;
    const { signal } = controller;
    loading = true;
    failed = assetError = false;
    try {
      const [component, result] = await Promise.all([collectionEditors[section].open(), readCollection(section, signal)]);
      if (signal.aborted) return;
      if (!result.success || !result.data?.version || !isCollectionList(result.data.items, section)) {
        failed = true;
        return;
      }
      Editor = component.default;
      rows = collectionRows(section, result.data.items);
      original = collectionSnapshot(rows);
      version = result.data.version;
      conflict = false;
      attempt++;
    } catch {
      if (!signal.aborted) assetError = true;
    } finally {
      if (!signal.aborted) loading = false;
    }
  }

  async function save() {
    if (saving || loading || !version) return;
    if (conflict) return notice?.focus();
    saving = true;
    const sent = collectionSnapshot(rows);
    try {
      const result = await saveCollection(section, { version, items: JSON.parse(sent) });
      if (controller.signal.aborted) return;
      if (result.code === "COLLECTION_CHANGED") {
        conflict = true;
        await tick();
        notice?.focus();
      } else if (!result.success || !result.data?.version) {
        showMessage(result.code === "CONTENT_TOO_LARGE" ? text.listLarge : text.listFailed, true);
      } else {
        original = sent;
        version = result.data.version;
        failed = false;
        showMessage(text.listSaved);
      }
    } finally {
      saving = false;
    }
  }

  onMount(() => {
    void load();
    return () => controller.abort();
  });
</script>

{#if assetError}
  {@render status(at[section], { retry: load, repeated: collectionEditors[section].repeated })}
{:else if loading && !Editor}
  {@render status(at[section])}
{:else}
  {#if failed || conflict}
    <div role="alert" tabindex="-1" bind:this={notice}
      class="rounded-2xl p-4 mb-4 flex flex-wrap items-center justify-between gap-3 bg-[var(--surface-container)] text-sm">
      <span>{failed ? at.overviewPanel.listFailed : text.listConflict}</span>
      <button type="button" class="m3-state-layer min-h-11 px-4 rounded-full text-primary"
        onclick={load} disabled={loading || saving}>{failed ? getUserMenuText(lang).retry : text.listReload}</button>
    </div>
  {/if}
  {#if Editor}
    {#key attempt}
      <fieldset data-collection={section} class="min-w-0 border-0 p-0 m-0" disabled={saving || loading} aria-busy={saving || loading}>
        <Editor bind:items={rows} {lang} {save} {saving} />
      </fieldset>
    {/key}
  {/if}
{/if}
