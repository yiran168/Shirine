<script lang="ts">
  import { untrack } from "svelte";
  import Icon from "@components/atoms/display/Icon.svelte";
  import { mediaApi } from "@/services/api";
  import { getAdminText } from "@i18n/adminI18n";
  import { dialogExit, showModalDialog } from "@utils/modal-dialog";
  import { collectMediaPages, editorMediaPath, imageAddress, mergeMediaFiles, orderMedia,
    type MediaOrder, type MediaFile } from "@utils/media-library";
  import StoragePicker from "./StoragePicker.svelte";

  let { lang, storage, single = false, oninsert, onclose }: {
    lang: string; storage: string; single?: boolean; oninsert: (urls: string[]) => void; onclose: () => void;
  } = $props();
  const ui = $derived(getAdminText(lang));
  const tr = $derived(ui.library);
  const presets = mergeMediaFiles([], __SHIRINE_PRESET_MEDIA__);
  let destination = $state(untrack(() => storage));
  let source = $state<"bucket" | "presets" | "url">(untrack(() => storage ? "bucket" : "presets"));
  let busy = $state(false);
  let issue = $state("");
  let uploaded = $state.raw<MediaFile[]>([]);
  let chosen = $state<string[]>([]);
  let search = $state("");
  let address = $state("");
  let order = $state<MediaOrder>("recent");
  let limit = $state(36);
  let reload = $state(0);
  const name = (file: MediaFile) => file.originalName || file.key.split("/").pop() || file.key;
  const matches = $derived.by(() => {
    const files = source === "presets" ? presets : uploaded;
    const q = search.trim().toLowerCase();
    return orderMedia(files.filter(f => /^(?:image\/(?:webp|png|jpeg|gif|avif|svg\+xml))$/i.test(f.httpMetadata?.contentType || "") ||
      /\.(?:png|jpe?g|webp|gif|avif|svg)$/i.test(f.key))
      .filter(f => !q || (name(f) + " " + f.key).toLowerCase().includes(q)), order);
  });
  $effect(() => {
    const bucket = destination;
    reload;
    if (source !== "bucket" || !bucket) { busy = false; return; }
    const controller = new AbortController();
    busy = true;
    issue = "";
    uploaded = [];
    void collectMediaPages((cursor,signal) => mediaApi.list(cursor,signal,bucket), files => uploaded = files, controller.signal)
      .catch(error => { if (!controller.signal.aborted) issue = error.message || ui.writing.error; })
      .finally(() => { if (!controller.signal.aborted) busy = false; });
    return () => controller.abort();
  });
  function insert(urls: string[]) {
    if (!urls.length) return;
    oninsert(urls);
    onclose();
  }
  function toggle(url: string) {
    if (chosen.includes(url)) chosen = chosen.filter(v => v !== url);
    else if (single) chosen = [url];
    else if (chosen.length < 8) chosen = [...chosen, url];
  }
  function add() {
    const url = imageAddress(address);
    if (!url) { issue = tr.invalid; return; }
    if (!chosen.includes(url)) toggle(url);
    issue = "";
    address = "";
  }
</script>

<dialog use:showModalDialog out:dialogExit aria-labelledby="library-heading" oncancel={e => { e.preventDefault(); onclose(); }}>
  <header>
    <div><h2 id="library-heading">{tr.title}</h2><p>{tr.urlHint}</p></div>
    <button type="button" class="m3-state-layer" data-dialog-close aria-label={ui.writing.close} onclick={onclose}>
      <Icon icon="material-symbols:close-rounded" width="21"/>
    </button>
  </header>
  <div class="tabs">
    {#each ["bucket", "presets", "url"] as tab}
      <button class="m3-state-layer" type="button" aria-pressed={source === tab}
        onclick={() => { source = tab as typeof source; issue = ""; limit = 36; search = ""; }}>{tr[tab as typeof source]}</button>
    {/each}
  </div>
  {#if source !== "url"}
    <div class="filters">
      {#if source === "bucket"}
        <StoragePicker label={tr.bucket} bind:value={destination} onchange={() => { limit = 36; }}/>
      {/if}
      <input type="search" aria-label={tr.search} placeholder={tr.placeholder} bind:value={search} oninput={() => limit = 36}/>
      <select bind:value={order} aria-label={tr.order}>
        <option value="recent">{tr.recent}</option><option value="oldest">{tr.oldest}</option>
        <option value="largest">{tr.largest}</option><option value="name">{tr.name}</option>
      </select>
    </div>
    <section>
      {#if busy}<p role="status">{tr.loading}</p>{/if}
      {#if issue}
        <p role="alert">{issue} <button type="button" onclick={() => reload++}>{ui.writing.retry}</button></p>
      {/if}
      <div class="grid">
        {#each matches.slice(0,limit) as file (file.key)}
          {@const path = editorMediaPath(file.url)}
          {@const index = chosen.indexOf(path)}
          <button type="button" class="m3-state-layer tile" aria-pressed={index >= 0} title={name(file)}
            disabled={!single && chosen.length >= 8 && index < 0} onclick={() => toggle(path)}>
            <img src={file.url} alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"/>
            <span>{name(file)}</span>{#if index >= 0}<b>{index + 1}</b>{/if}
          </button>
        {/each}
      </div>
      {#if matches.length > limit}<button class="more m3-state-layer" type="button" onclick={() => limit += 36}>{tr.more} · {matches.length - limit}</button>
      {:else if !busy && !matches.length && !issue}<p class="empty">{tr.empty}</p>{/if}
    </section>
  {:else}
    <form onsubmit={e => { e.preventDefault(); add(); }}>
      <input type="text" inputmode="url" maxlength="2048" aria-label={tr.url} placeholder="https://…" bind:value={address} />
      <button type="submit" disabled={!address.trim() || (!single && chosen.length >= 8)}>{tr.add}</button>
    </form>
    {#if issue}<p role="alert">{issue}</p>{/if}
  {/if}
  <footer>
    <div class="chosen">
      <small>{tr.selected} {chosen.length}/{single ? 1 : 8}</small>
      {#each chosen as url, i}
        <button type="button" class="m3-state-layer" title={url} aria-label={ui.composer.remove + " " + (i+1)} onclick={() => toggle(url)}>
          {i + 1}<Icon icon="material-symbols:close-rounded" width="15"/>
        </button>
      {/each}
    </div>
    <button type="button" class="primary m3-state-layer" disabled={!chosen.length || (source === "url" && !!address.trim())}
      onclick={() => insert([...chosen])}>{tr.insert}</button>
  </footer>
</dialog>

<style>
  dialog { margin: auto; width: min(830px, 96vw); max-height: 92dvh; padding: clamp(.9rem,3vw,1.6rem); border-radius: 24px; color: var(--on-surface); background: var(--surface-container-low); font-size: .9rem; }
  dialog[open] { display: flex; flex-direction: column; gap: .9rem; }
  dialog::backdrop { background: rgb(0 0 0 / .4); }
  header, .filters, .tabs, footer, .chosen, form, button { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem; }
  header, footer { justify-content: space-between; }
  header div { flex: 1; }
  header p, small, .empty { color: var(--on-surface-variant); font-size: .82rem; }
  h2 { font-size: 1.25rem; font-weight: 700; }
  button, input, select { background: var(--surface-container); padding: .5rem .75rem; border-radius: 14px; min-height: 42px; }
  button { justify-content: center; font-weight: 550; }
  button[aria-pressed="true"] { background: var(--primary-container); color: var(--on-primary-container); }
  button.primary { color: var(--on-primary); background: var(--primary); border-radius: 24px; padding-inline: 1.25rem; margin-left: auto; }
  button:disabled { opacity: .45; cursor: default; }
  .chosen button { padding: .25rem .4rem; gap: .2rem; }
  input { flex: 1 1 12rem; min-width: 0; }
  section { overflow: auto; min-height: 9rem; overscroll-behavior: contain; padding: .25rem; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill,minmax(125px,1fr)); gap: .65rem; }
  .tile { position: relative; flex-direction: column; min-width: 0; overflow: hidden; padding: 0; }
  .tile[aria-pressed="true"] { outline: 2px solid var(--primary); }
  .tile img { width: 100%; aspect-ratio: 4/3; object-fit: cover; background: var(--surface-container-highest); }
  .tile span { display: block; font-size: .78rem; width: 100%; padding: 0 .45rem .45rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .tile b { position: absolute; top: .35rem; right: .35rem; border-radius: 50%; background: var(--primary); color: var(--on-primary); width: 24px; line-height: 24px; }
  .empty, .more { margin: 1rem auto; text-align: center; }
  [role="alert"] { color: var(--error); }
  @media (max-width: 550px) {
    dialog[open] { gap: .65rem; max-height: 97dvh; }
    input, select { font-size: 16px; min-height: 44px; }
    .filters input { flex-basis: 8rem; }
    .tabs button { padding-inline: .6rem; min-height: 44px; }
    .grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .chosen { gap: .35rem; }
  }
</style>
