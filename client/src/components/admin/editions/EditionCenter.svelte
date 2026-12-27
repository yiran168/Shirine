<script lang="ts">
  import { editionEntryText } from "@i18n/editionEntry";
  import { editionsText } from "@i18n/editions";
  import { selectionMotion } from "@utils/selection-motion";
  import EditionRecords from "./EditionRecords.svelte";
  import type { EditionPanel, EditionProps } from "./edition-api";
  import "./editions.css";

  let { lang, manager, edit, message }: EditionProps = $props();
  const heading = $derived(editionEntryText(lang).workspace);
  const t = $derived(editionsText(lang));
  const panels = ["schedule", "series", "health", "trash", "journal", "incidents", "backup"] as const;
  type Tab = (typeof panels)[number];
  let tab = $state<Tab>("schedule");
  let record = $state<EditionPanel>();
  export const changed = () => !!record?.changed?.();
  export const busy = () => !!record?.busy?.();
  function switchTo(next: Tab) {
    if (tab === next || busy() || (changed() && !confirm(t.unsaved))) return;
    tab = next;
  }
</script>
<section class="editions">
  <h1>{heading}</h1>
  <nav class="edition-tabs" use:selectionMotion={tab} aria-label={heading}>
    {#each panels as name}
      {#if manager || name==="health" || name==="schedule" || name==="series"}
        <button class="m3-state-layer" type="button" onclick={()=>switchTo(name)}
          aria-pressed={tab===name} disabled={busy()}>{t[name]}</button>
      {/if}
    {/each}
  </nav>
  {#key tab}
    {#if tab==="health"}
      {#await import("./Maintenance.svelte")}
        <p role="status">{t.busy}</p>
      {:then {default:Maintenance}}
        <Maintenance {manager} {lang} {edit} {message} bind:this={record}/>
      {:catch}
        <p role="alert">{t.error}</p>
      {/await}
    {:else if tab==="backup" && manager}
      {#await import("./Backup.svelte")}
        <p role="status">{t.busy}</p>
      {:then {default:Backup}}
        <Backup {manager} {lang} {edit} {message} bind:this={record}/>
      {:catch}
        <p role="alert">{t.error}</p>
      {/await}
    {:else if tab==="series"}
      {#await import("./Series.svelte")}
        <p role="status">{t.busy}</p>
      {:then {default:Series}}
        <Series {manager} {lang} {edit} {message} bind:this={record}/>
      {:catch}
        <p role="alert">{t.error}</p>
      {/await}
    {:else if tab!=="backup"}
      <EditionRecords {tab} {manager} {lang} {edit} {message} bind:this={record} />
    {/if}
  {/key}
</section>
