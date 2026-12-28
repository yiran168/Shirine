<script lang="ts">
  import { selectionMotion } from "@utils/selection-motion";
  import { onDestroy, untrack } from "svelte";
  import Icon from "./workspace-icons";
  import { workspace } from "./workspace-context";
  import { getAdminText } from "@i18n/adminI18n";
  import { dialogExit, showModalDialog } from "@utils/modal-dialog";
  import { collectMediaPages, editorMediaPath, fileName, imageAddress, matchesMedia, mediaName, namedPresets, orderMedia,
    type MediaOrder, type MediaFile } from "@utils/media-library";
  import { audioLabel, audioSource, type AudioClip } from "@utils/audio-embed";
  import UrlTransfer from "./UrlTransfer.svelte";
  import StoragePicker from "./StoragePicker.svelte";
  const { mediaApi } = workspace();

  let { lang, storage, single = false, oninsert, onaudio, onclose, oninserted }: {
    oninserted?: () => void;
    onaudio?: (clips: AudioClip[]) => void;
    lang: string; storage: string; single?: boolean; oninsert: (urls: string[]) => void; onclose: () => void;
  } = $props();
  const ui = $derived(getAdminText(lang));
  const tr = $derived(ui.library);
  let presetLabels = $state.raw<Record<string, string>>({});
  const presets = $derived(namedPresets(__SHIRINE_PRESET_MEDIA__, presetLabels));
  let destination = $state(untrack(() => storage));
  let source = $state<"bucket" | "presets" | "url">(untrack(() => storage ? "bucket" : "presets"));
  let busy = $state(false);
  let issue = $state("");
  let uploaded = $state.raw<MediaFile[]>([]);
  let audio = $state(false);
  // Keep names when selections span storage providers or search filters.
  let titles = new Map<string, string>();
  let chosen = $state<string[]>([]);
  let search = $state("");
  let transfer=$state<UrlTransfer>();
  let transferring=$state(false);
  let order = $state<MediaOrder>("recent");
  let limit = $state(36);
  let reload = $state(0);
  const filePath = (file: MediaFile) => editorMediaPath(file.url);
  let presetError = $state(false);
  const matches = $derived.by(() => {
    const files = source === "presets" ? presets : uploaded;
    const q = search.trim().toLowerCase();
    return orderMedia(files.filter(f => {
      const type = f.httpMetadata?.contentType || "";
      if (audio) return !!audioSource(filePath(f)) &&
        (/^audio\//i.test(type) || /\.(?:mp3|flac|m4a|ogg|wav|aac|opus|webm)$/i.test(f.key));
      return /^image\/(?:webp|png|jpeg|gif|avif|svg\+xml)$/i.test(type) || /\.(?:png|jpe?g|webp|gif|avif|svg)$/i.test(f.key);
    })
      .filter(f => !q || matchesMedia(f, q)), order);
  });
  $effect(() => {
    const bucket = destination;
    reload;
    if (source === "presets") {
      const request = new AbortController();
      busy = false;
      issue = "";
      presetError = false;
      void mediaApi.presetNames(request.signal).then(result => {
        if (request.signal.aborted) return;
        if (result.success) presetLabels = result.names;
        else presetError = true;
      });
      return () => request.abort();
    }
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
  function changeType(next: boolean) {
    if (audio === next) return;
    audio = next;
    if (source === "url") source = destination ? "bucket" : "presets";
    chosen = [];
    titles.clear();
    limit = 36;
    issue = "";
    search = "";
  }
  // The native dialog returns focus to its opener when the outro finishes.
  // After a successful insertion, let the author continue typing instead.
  let inserted = false;
  onDestroy(() => {
    if (inserted && oninserted) queueMicrotask(oninserted);
  });
  function insert(urls: string[]) {
    if (!urls.length) return;
    inserted = true;
    if (audio) onaudio?.(urls.map(src => ({ src, title: titles.get(src) || "Audio" })));
    else oninsert(urls);
    onclose();
  }
  function toggle(url: string, title?: string) {
    if (chosen.includes(url)) {
      chosen = chosen.filter(v => v !== url);
      titles.delete(url);
    }
    else if (single) chosen = [url];
    else if (chosen.length < 8) {
      if (title) titles.set(url, audioLabel(title));
      chosen = [...chosen, url];
    }
  }
  function add(address:string) {
    const url = imageAddress(address);
    if (!url || (!single && chosen.length>=8)) return false;
    if (!chosen.includes(url)) toggle(url);
    issue = "";
    return true;
  }
</script>

<dialog use:showModalDialog out:dialogExit aria-labelledby="library-heading" oncancel={e => { e.preventDefault(); if (!transferring) onclose(); }}>
  <header>
    <div><h2 id="library-heading">{tr.title}</h2><p>{audio ? tr.audioHint : tr.urlHint}</p></div>
    <button type="button" class="m3-state-layer" data-dialog-close disabled={transferring} aria-label={ui.writing.close} onclick={onclose}>
      <Icon icon="material-symbols:close-rounded" width="21"/>
    </button>
  </header>
  <div class="tabs" use:selectionMotion={source}>
    {#if onaudio && !single}
      <div class="media-kind" use:selectionMotion={audio}>
        <button type="button" class="m3-state-layer" aria-pressed={!audio} onclick={() => changeType(false)}>{tr.images}</button>
        <button type="button" class="m3-state-layer" disabled={transferring} aria-pressed={audio} onclick={() => changeType(true)}>{tr.audio}</button>
      </div>
    {/if}
    {#each (audio ? ["bucket", "presets"] : ["bucket", "presets", "url"]) as tab}
      <button class="m3-state-layer" type="button" disabled={transferring} aria-pressed={source === tab}
        onclick={() => { source = tab as typeof source; issue = ""; limit = 36; search = ""; }}>{tr[tab as typeof source]}</button>
    {/each}
  </div>
  {#if source !== "url"}
    <div class="filters">
      {#if source === "bucket"}
        <StoragePicker {lang} label={tr.bucket} bind:value={destination} onchange={() => { limit = 36; }}/>
      {/if}
      <input type="search" aria-label={audio ? tr.findAudio : tr.search} placeholder={audio ? tr.audioPlaceholder : tr.placeholder} bind:value={search} oninput={() => limit = 36}/>
      <select bind:value={order} aria-label={tr.order}>
        <option value="recent">{tr.recent}</option><option value="oldest">{tr.oldest}</option>
        <option value="largest">{tr.largest}</option><option value="name">{tr.name}</option>
      </select>
    </div>
    <section>
      {#if source === "presets" && presetError}<p role="alert">{tr.nameUnavailable} <button type="button" onclick={() => reload++}>{ui.writing.retry}</button></p>{/if}
      {#if busy}<p role="status">{audio ? tr.loadingAudio : tr.loading}</p>{/if}
      {#if issue}
        <p role="alert">{issue} <button type="button" onclick={() => reload++}>{ui.writing.retry}</button></p>
      {/if}
      <div class={audio ? "tracks" : "grid"}>
        {#each matches.slice(0,limit) as file (file.key)}
          {@const path = filePath(file)}
          {@const index = chosen.indexOf(path)}
          {@const label = mediaName(file)}
          {#if audio}
            <div class="track" class:selected={index >= 0}>
              <button type="button" class="m3-state-layer" aria-pressed={index >= 0} title={label}
                disabled={chosen.length >= 8 && index < 0} onclick={() => toggle(path, fileName(file))}>
                <b>{index >= 0 ? index + 1 : ""}</b>
                <span>{label}</span>
              </button>
              {#key file.url}
                <audio controls preload="none" src={file.url} aria-label={label}></audio>
              {/key}
            </div>
          {:else}
            <button type="button" class="m3-state-layer tile" aria-pressed={index >= 0} title={label}
              disabled={!single && chosen.length >= 8 && index < 0} onclick={() => toggle(path)}>
              <img src={file.thumbnail || file.url} alt="" onerror={event => {
                if (file.thumbnail && event.currentTarget.getAttribute("src") === file.thumbnail) event.currentTarget.setAttribute("src", file.url);
              }} loading="lazy" decoding="async" referrerpolicy="no-referrer"/>
              <span>{label}</span>{#if index >= 0}<b>{index + 1}</b>{/if}
            </button>
          {/if}
        {/each}
      </div>
      {#if matches.length > limit}<button class="more m3-state-layer" type="button" onclick={() => limit += 36}>{tr.more} · {matches.length - limit}</button>
      {:else if !busy && !matches.length && !issue}<p class="empty">{audio ? tr.emptyAudio : tr.empty}</p>{/if}
    </section>
  {:else}
    <UrlTransfer {lang} bind:this={transfer} bind:storage={destination} bind:busy={transferring}
      disabled={!single && chosen.length>=8} original={add} onstored={add}/>
  {/if}
  <footer>
    <div class="chosen">
      <small>{tr.selected} {chosen.length}/{single ? 1 : 8}</small>
      {#each chosen as url, i}
        <button type="button" class="m3-state-layer" title={audio ? titles.get(url) : url} aria-label={ui.composer.remove + " " + (i+1)} onclick={() => toggle(url)}>
          {i + 1}<Icon icon="material-symbols:close-rounded" width="15"/>
        </button>
      {/each}
    </div>
    <button type="button" class="primary m3-state-layer" disabled={!chosen.length || transferring || (source === "url" && !!transfer?.hasAddress())}
      onclick={() => insert([...chosen])}>{audio ? tr.insertAudio : tr.insert}</button>
  </footer>
</dialog>

<style>
  dialog { margin: auto; width: min(830px, 96vw); max-height: 92dvh; padding: clamp(.9rem,3vw,1.6rem); border-radius: 24px; color: var(--on-surface); background: var(--surface-container-low); font-size: .9rem; }
  dialog[open] { display: flex; flex-direction: column; gap: .9rem; }
  dialog::backdrop { background: rgb(0 0 0 / .4); }
  header, .filters, .tabs, footer, .chosen, button { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem; }
  header, footer { justify-content: space-between; }
  header div { flex: 1; }
  .media-kind, .tabs { position: relative; }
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
  .media-kind { display: flex; gap: 2px; background: var(--surface-container-highest); border-radius: 16px; padding: 3px; margin-inline-end: auto; }
  .media-kind button:not([aria-pressed="true"]) { background: transparent; }
  .media-kind button[aria-pressed="true"] { background: var(--primary); color: var(--on-primary); }
  .tracks { display: grid; gap: .5rem; }
  .track { display: flex; flex-wrap: wrap; align-items: center; padding: .4rem; gap: .4rem; background: var(--surface-container); border-radius: 18px; min-width: 0; }
  .track.selected { outline: 2px solid var(--primary); }
  .track button { flex: 1 1 13rem; flex-wrap: nowrap; justify-content: start; min-width: 0; }
  .track b { flex: 0 0 22px; height: 22px; font-size: .78rem; line-height: 20px; border-radius: 50%; border: 1px solid var(--outline); }
  .selected b { background: var(--primary); color: var(--on-primary); border-color: transparent; }
  .track span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .track audio { flex: 1 1 18rem; width: 100%; min-width: 0; height: 42px; }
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
    .media-kind { flex: 1 0 100%; }
    .media-kind button, .tabs > button { flex: 1; }
    .tabs button { padding-inline: .4rem; min-height: 44px; }
    .grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .chosen { gap: .35rem; }
  }
</style>
