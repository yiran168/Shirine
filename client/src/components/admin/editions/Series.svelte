<script lang="ts">
  import { onMount } from "svelte";
  import { editionsText } from "@i18n/editions";
  import { editionClient, type EditionProps } from "./edition-api";

  type Series = { id: number; title: string; summary: string; version: string; posts: number[] };
  type Entry = { id: number; title: string; draft: number };
  const blank = (): Series => ({ id: 0, title: "", summary: "", version: "", posts: [] });
  let { lang, manager, message }: EditionProps = $props();
  const { edition } = editionClient();
  const t = $derived(editionsText(lang));
  let current = $state(blank());
  let initial = $state(JSON.stringify(blank()));
  let list = $state.raw<Series[]>([]);
  let entries = $state.raw<Entry[]>([]);
  let filter = $state("");
  let loading = $state(true),
    saving = $state(false),
    failed = $state(false);
  const map = $derived(new Map(entries.map(e => [e.id, e])));
  const taken = $derived(
    new Set([...list.filter(s => s.id !== current.id).flatMap(s => s.posts), ...current.posts]),
  );
  const options = $derived(
    entries
      .filter(p => !taken.has(p.id) && p.title.toLowerCase().includes(filter.trim().toLowerCase()))
      .slice(0, 60),
  );
  export function changed() {
    return initial !== JSON.stringify(current);
  }
  export function busy() {
    return saving;
  }
  function open(item: Series, force = false) {
    if (!force && changed() && !confirm(t.unsaved)) return;
    initial = JSON.stringify(item);
    current = { ...item, posts: [...item.posts] };
    filter = "";
  }
  const abort = new AbortController();
  async function load(selected = 0) {
    failed = false;
    loading = true;
    const [r, p] = await Promise.all([
      edition<Series[]>("series", undefined, "GET", abort.signal),
      edition<Entry[]>("catalog", undefined, "GET", abort.signal),
    ]);
    if (abort.signal.aborted) return;
    loading = false;
    if (!p.success || !p.data || !r.success || !r.data) {
      failed = true;
      return;
    }
    entries = p.data;
    list = r.data;
    open(list.find(row => row.id === selected) ?? blank(), true);
  }
  onMount(() => {
    void load();
    return () => abort.abort();
  });
  function shift(index: number, by: number) {
    const ids = [...current.posts];
    ids.splice(index + by, 0, ...ids.splice(index, 1));
    current.posts = ids;
  }
  async function save(remove = false) {
    if (saving || (remove && !confirm(t.removeSeries))) return;
    saving = true;
    try {
      const r = remove
        ? await edition("series/" + current.id + "?version=" + encodeURIComponent(current.version), {}, "DELETE")
        : await edition("series", current);
      if (!r.success) {
        message(r.error || t.error, true);
        return;
      }
      message(t.saved);
      initial = JSON.stringify(current);
      await load(remove ? 0 : r.id);
    } finally {
      saving = false;
    }
  }
</script>
<p class="note">{t.seriesHint}</p>
{#if failed}
  <p role="alert">{t.error} <button type="button" onclick={()=>load()}>{t.retry}</button></p>
{:else if loading}<p role="status">{t.busy}</p>
{:else}
  <div class="row">
    <button type="button" class="m3-state-layer" disabled={saving} aria-pressed={!current.id} onclick={()=>open(blank())}>+ {t.create}</button>
    {#each list as col}
      <button type="button" class="m3-state-layer" disabled={saving} aria-pressed={current.id===col.id} onclick={()=>open(col)}>{col.title} · {col.posts.length}</button>
    {/each}
  </div>
  <form class="panel stack" onsubmit={e=>{e.preventDefault();void save();}}>
    <label>{t.title}<input required type="text" maxlength="80" bind:value={current.title} disabled={saving}/></label>
    <label>{t.summary}<textarea rows="2" maxlength="320" bind:value={current.summary} disabled={saving}></textarea></label>
    {#each current.posts as id,i (id)}
      {@const item=map.get(id)}
      <div class="line row">
        <span class="fill">{i+1}. {item?.title||t.unnamed+" #"+id} {item?.draft?" · "+t.draft:""}</span>
        <button type="button" class="m3-state-layer" disabled={saving||!i} title={t.moveUp} aria-label={t.moveUp} onclick={()=>shift(i,-1)}>↑</button>
        <button type="button" class="m3-state-layer" disabled={saving||i===current.posts.length-1} title={t.moveDown} aria-label={t.moveDown} onclick={()=>shift(i,1)}>↓</button>
        <button type="button" class="m3-state-layer" disabled={saving} onclick={()=>current.posts.splice(i,1)}>{t.detach}</button>
      </div>
    {/each}
    <div class="row">
      <button type="submit" class="primary m3-state-layer" disabled={saving||!changed()||!current.title.trim()}>{t.save}</button>
      {#if manager && current.id}
        <button type="button" class="error m3-state-layer" disabled={saving} onclick={()=>save(true)}>{t.remove}</button>
      {/if}
    </div>
  </form>
  <section class="panel stack">
    <input type="search" bind:value={filter} placeholder={t.find} aria-label={t.find}/>
    {#each options as item}
      <div class="row line">
        <span class="fill">{item.title} {item.draft?" · "+t.draft:""}</span>
        <button type="button" disabled={saving||current.posts.length>=300} class="m3-state-layer"
          onclick={()=>current.posts.push(item.id)}>+ {t.add}</button>
      </div>
    {:else}<p class="note">{t.empty}</p>{/each}
  </section>
{/if}
<style>
  button[aria-pressed="true"] {
    background: var(--primary-container);
    color: var(--on-primary-container);
  }
  form,
  section {
    margin-top: 0.85rem;
  }
</style>
