<script lang="ts">
  import { tick, type Snippet } from "svelte";
  import { workspaceText } from "@i18n/workspace";
  import { getAdminText } from "@i18n/adminI18n";
  import { moveItem } from "@utils/collection-editor";
  import type { CollectionKey } from "../../../../../shared/site-sections";
  import type { CollectionProps } from "./registry";

  let { items = $bindable(), lang, save, saving, section, title, saveLabel, addLabel, add, reset, summary, children }:
    CollectionProps & {
      section: CollectionKey;
      title: string;
      saveLabel: string;
      addLabel: string;
      add: () => void;
      reset?: () => void;
      summary: Snippet<[number]>;
      children: Snippet<[number]>;
    } = $props();
  const text = $derived(workspaceText(lang));
  const at = $derived(getAdminText(lang));
  const zh = $derived(lang === "zh_CN");
  let dragged = $state<number | null>(null);
  let list: HTMLDivElement;

  function drop(target: number) {
    moveItem(items, dragged, target);
    dragged = null;
  }

  async function move(from: number, to: number) {
    if (!moveItem(items, from, to)) return;
    await tick();
    list.querySelector<HTMLButtonElement>('[data-grip="' + to + '"]')?.focus();
  }
</script>

{#snippet submit()}
  <button type="button" class="m3-state-layer save" onclick={save} aria-busy={saving} disabled={saving}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>
    {saving ? text.listSaving : zh ? saveLabel : at.save}
  </button>
{/snippet}

<div class="collection">
  <header>
    <h1>{zh ? title : at[section]} <small>{items.length}</small></h1>
    <div class="actions">
      {#if reset}
        <button class="m3-state-layer" type="button" onclick={() => { if (window.confirm(at.discardEdits)) reset?.(); }}>{text.listPreset}</button>
      {/if}
      <a class="m3-state-layer" href={"/" + section + "/"} target="_blank" rel="noopener">{at.composer.preview} ↗</a>
      <button type="button" class="m3-state-layer add" onclick={add}>+ {zh ? addLabel : text.listAdd}</button>
      {@render submit()}
    </div>
  </header>

  <div class="records" bind:this={list}>
    {#each items as row, idx (row)}
      <div role="group" aria-label={at[section] + " " + (idx + 1)} class="record" class:dragging={dragged === idx}
        ondragover={(e) => { if (dragged !== null) e.preventDefault(); }}
        ondrop={(e) => { if (dragged !== null) { e.preventDefault(); drop(idx); } }}>
        <div class="record-head">
          <button type="button" class="m3-state-layer grip" draggable="true" data-grip={idx}
            title={text.listDrag} aria-label={text.listDrag}
            ondragstart={(e) => {
              dragged = idx;
              if (e.dataTransfer) {
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("application/x-shirine-row", String(idx));
              }
            }}
            ondragend={() => dragged = null}
            onkeydown={(e) => {
              if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
              e.preventDefault();
              void move(idx, idx + (e.key === "ArrowUp" ? -1 : 1));
            }}>
            <svg viewBox="0 0 24 24" aria-hidden="true" class="dots">
              {#each [5,12,19] as y}
                <circle cx="8" cy={y} r="1.8"/><circle cx="16" cy={y} r="1.8"/>
              {/each}
            </svg>
          </button>
          <span class="number">{idx + 1}</span>
          <div class="summary">{@render summary(idx)}</div>
          <div class="actions">
            <button type="button" class="m3-state-layer" onclick={() => move(idx, idx - 1)}
              disabled={idx === 0} title={at.composer.navUp} aria-label={at.composer.navUp}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 15 7-7 7 7"/></svg>
            </button>
            <button type="button" class="m3-state-layer" onclick={() => move(idx, idx + 1)}
              disabled={idx === items.length - 1} title={at.composer.navDown} aria-label={at.composer.navDown}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 9 7 7 7-7"/></svg>
            </button>
            <button type="button" class="m3-state-layer remove" onclick={() => items.splice(idx, 1)}
              title={at.delete} aria-label={at.delete}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6m4-6v6M6 7l1 14h10l1-14M9 7V3h6v4"/></svg>
            </button>
          </div>
        </div>
        {@render children(idx)}
      </div>
    {:else}
      <p class="py-6 text-sm text-center">{text.listEmpty}</p>
    {/each}
  </div>
  {#if items.length > 1}<div class="actions">{@render submit()}</div>{/if}
</div>

<style>
  .collection, .records, .record { display: grid; grid-template-columns: minmax(0, 1fr); gap: 1rem; }
  .record {
    padding: clamp(.75rem, 2vw, 1.25rem);
    background: var(--surface);
    border: 1px solid color-mix(in srgb, var(--outline-variant) 40%, transparent);
    border-radius: 1.25rem;
  }
  header, .record-head, .summary, .actions, button, a {
    display: flex; align-items: center; gap: .5rem; flex-wrap: wrap;
  }
  header, .record-head { justify-content: space-between; }
  .record-head { padding-bottom: .625rem; border-bottom: 1px solid color-mix(in srgb, var(--outline-variant) 32%, transparent); }
  h1 { font-size: 1.45rem; font-weight: 700; line-height: 1.4; }
  .summary { flex: 1 1 7rem; min-width: 0; overflow-wrap: anywhere; font-size: .875rem; font-weight: 600; }
  .actions { gap: .25rem; justify-content: flex-end; margin-inline-start: auto; }
  .record-head .actions { gap: 0; }
  .number, small {
    display: inline-grid; place-items: center; min-width: 1.6rem; padding: .15rem .35rem;
    color: var(--on-primary-container); background: var(--primary-container);
    border-radius: 1rem; font-size: .8rem; font-weight: 650; vertical-align: middle;
  }
  button, a {
    min-height: 44px; min-width: 44px; justify-content: center; padding-inline: 1rem; border-radius: 2rem;
    font-size: .85rem; color: var(--primary); font-weight: 600;
  }
  button:disabled { opacity: .4; }
  .record-head button { padding: 0; }
  button.grip { cursor: grab; color: var(--on-surface-variant); }
  .dragging { border-color: var(--primary); opacity: .6; }
  .add { background: var(--primary-container); color: var(--on-primary-container); }
  .remove { color: var(--error); }
  .save { color: var(--on-primary); background: var(--primary); }
  svg { width: 1.15rem; height: 1.15rem; stroke: currentColor; fill: none; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; pointer-events: none; }
  .dots { fill: currentColor; stroke: none; }
  @media (max-width: 540px) {
    header .actions { margin: 0; justify-content: flex-start; }
    .record-head { gap: .25rem; }
    .record-head .actions { margin-inline-start: auto; }
    .summary { flex-basis: calc(100% - 6rem); }
  }
</style>
