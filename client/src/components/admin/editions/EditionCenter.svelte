<script module lang="ts">
  import { adminPanel, type PanelStatus } from "@utils/admin-panel.svelte";

  const tools = {
    studio: adminPanel("Intelligence", () => import("./Intelligence.svelte")),
    ops: adminPanel("Operations", () => import("./Operations.svelte")),
    desk: adminPanel("ControlDesk", () => import("./ControlDesk.svelte")),
    health: adminPanel("Maintenance", () => import("./Maintenance.svelte")),
    backup: adminPanel("Backup", () => import("./Backup.svelte")),
    series: adminPanel("Series", () => import("./Series.svelte")),
  };
</script>

<script lang="ts">
  import { editionEntryText } from "@i18n/editionEntry";
  import { editionsText } from "@i18n/editions";
  import { selectionMotion } from "@utils/selection-motion";
  import EditionRecords from "./EditionRecords.svelte";
  import type { EditionPanel, EditionProps } from "./edition-api";
  import "./editions.css";

  let { lang, manager, edit, message, moduleStatus }: EditionProps & { moduleStatus: PanelStatus } = $props();
  const heading = $derived(editionEntryText(lang).workspace);
  const t = $derived(editionsText(lang));
  const panels = ["schedule", "desk", "studio", "ops", "series", "health", "trash", "journal", "incidents", "backup"] as const;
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
      {#if manager || name==="desk" || name==="health" || name==="schedule" || name==="series"}
        <button class="m3-state-layer" type="button" onclick={()=>switchTo(name)}
          data-edition={name} aria-pressed={tab===name} disabled={busy()}>{t[name]}</button>
      {/if}
    {/each}
  </nav>
  {#key tab}
    {#if tab === "desk" || tab === "health" || tab === "series" || ((tab === "backup" || tab==="studio" || tab==="ops") && manager)}
      {@const panel = tools[tab]}
      {#await panel.open()}
        {@render moduleStatus(t[tab])}
      {:then { default: Tool }}
        <Tool {manager} {lang} {edit} {message} bind:this={record}/>
      {:catch}
        {@render moduleStatus(t[tab], panel)}
      {/await}
    {:else if tab!=="backup" && tab!=="studio" && tab!=="ops"}
      <EditionRecords {tab} {manager} {lang} {edit} {message} bind:this={record} />
    {/if}
  {/key}
</section>
