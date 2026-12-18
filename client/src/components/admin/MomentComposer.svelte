<script module lang="ts">
  export function emptyMoment() {
    return { id: 0, content: "", mood: "✨", location: "", photos: [] as { src: string; alt: string }[], tags: "", pinned: false, draft: false, imageUrl: "" };
  }
  export type MomentForm = ReturnType<typeof emptyMoment>;
</script>

<script lang="ts">
  import { getAdminText } from "@i18n/adminI18n";
  import Icon from "@components/atoms/display/Icon.svelte";
  import DraftShelf, { type WorkDoc } from "./DraftShelf.svelte";
  import WritingEditor from "./WritingEditor.svelte";
  import { imageAddress } from "@utils/media-library";
  import DiscussionPolicy from "./DiscussionPolicy.svelte";
  import InitialCommentPolicy from "./InitialCommentPolicy.svelte";
  let {
    lang, resume = false, form = $bindable(), policy = $bindable("public"), storage = $bindable(),
    changeStorage, upload, busy, saving, avatar, name, onsave, onclose, active = true, onbackground,
  }: {
    lang: string; resume?: boolean; form: MomentForm; policy?: string; storage: string;
    changeStorage: () => void; upload: (files: File[], destination: string) => Promise<string[]>;
    busy: boolean; saving: boolean; name: string; avatar: string;
    onsave: () => void; onclose?: () => void;
    active?: boolean; onbackground?: (error: string) => void;
  } = $props();
  const ui = $derived(getAdminText(lang));
  const tr = $derived(ui.composer);
  const work = $derived({
    content: form.content, mood: form.mood, location: form.location, tags: form.tags,
    photos: form.photos.map(photo => photo.src), captions: form.photos.map(photo => photo.alt),
  });
  let dragging = $state(-1);
  let shelf: DraftShelf;
  let invalid = $state(false);
  let folded = $state(true);
  let picking = $state(false);
  let error = $state("");
  let root = $state<HTMLElement>();

  function attach(urls: string[]) {
    form.photos = [...form.photos, ...urls.map(src => ({ src, alt: "" }))];
    invalid = false;
  }
  function addUrl() {
    const url = imageAddress(form.imageUrl);
    if (!url) { invalid = true; return; }
    attach([url]);
    form.imageUrl = "";
  }
  function move(from: number, to: number) {
    if (from < 0 || from >= form.photos.length || to < 0 || to >= form.photos.length || from === to) return;
    const next = [...form.photos];
    next.splice(to, 0, next.splice(from, 1)[0]);
    form.photos = next;
  }
  function restore(doc: WorkDoc) {
    form.content = doc.content;
    form.mood = doc.mood ?? "";
    form.location = doc.location ?? "";
    form.tags = doc.tags ?? "";
    form.photos = (doc.photos || []).map((src, index) => ({ src, alt: doc.captions?.[index] ?? "" }));
  }
  function shareLink(url: string) {
    void navigator.clipboard.writeText(url).then(() => error = ui.assistant.copied, () => error = url);
  }
  function hotkey(e: KeyboardEvent) {
    if (!active || e.defaultPrevented || e.isComposing || !(e.target instanceof Node) || !root?.contains(e.target)) return;
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "s") {
      e.preventDefault();
      void shelf.save();
    }
  }
  export function keepOpen() { return shelf.keepOpen(); }
  export function complete() { return shelf.complete(); }
</script>

<svelte:window onkeydown={hotkey}/>
<section class="composer" class:editing={!!form.id} aria-label={tr.newMoment} bind:this={root}>
  <header>
    <div class="owner">
      <img width="42" height="42" src={avatar || "/assets/avatars/frieren.webp"} alt=""/>
      <div><strong>{name}</strong><small>{form.id ? tr.editMoment : tr.newMoment}</small></div>
    </div>
    <div class="status">
      <button type="button" class="m3-state-layer" aria-pressed={form.pinned} title={tr.pin} onclick={() => form.pinned = !form.pinned}>
        <Icon icon="material-symbols:keep-rounded" width="18" />{tr.pin}
      </button>
      <select aria-label={tr.status} value={form.draft ? "draft" : "publish"} onchange={e => form.draft = e.currentTarget.value === "draft"}>
        <option value="publish">{ui.publish}</option>
        <option value="draft">{ui.draft}</option>
      </select>
    </div>
  </header>
  <WritingEditor {lang} id={form.id ? "edit-moment-body" : "moment-body"} surface="moment"
    bind:content={form.content} bind:mediaStorage={storage} changeMediaStorage={changeStorage} {upload}
    onattach={attach} oncommit={active ? onsave : undefined} privatePost={form.draft} {busy} />
  {#if form.photos.length}
    <ul class="photos" aria-label={tr.attach} title={tr.drag}>
      {#each form.photos as photo, index (photo)}
        <li class:dragged={dragging === index}
          ondragover={e => { if (dragging >= 0) e.preventDefault(); }}
          ondrop={e => { e.preventDefault(); move(dragging, index); dragging = -1; }}>
          <img src={photo.src} alt={photo.alt || tr.attach + " " + (index+1)} draggable="true" referrerpolicy="no-referrer"
          ondragstart={e => { dragging = index; e.dataTransfer?.setData("text/plain", String(index)); }}
          ondragend={() => dragging = -1} />
          <button type="button" class="remove" aria-label={tr.remove + " " + (index+1)}
            onclick={() => form.photos = form.photos.filter((_,i) => i !== index)}><Icon icon="material-symbols:close-rounded" width="18"/></button>
          <input class="caption" aria-label={ui.momentPhoto.description + " " + (index + 1)}
            placeholder={ui.momentPhoto.hint} bind:value={photo.alt} />
          <div class="nav">
            <button type="button" aria-label={tr.before} disabled={!index} onclick={() => move(index,index-1)}>←</button>
            <button type="button" aria-label={ui.assistant.copy} title={ui.assistant.copy} onclick={() => shareLink(photo.src)}>
              <Icon icon="material-symbols:add-link-rounded" width="17"/>
            </button>
            <button type="button" aria-label={tr.after} disabled={index === form.photos.length - 1} onclick={() => move(index,index+1)}>→</button>
          </div>
        </li>
      {/each}
    </ul>
  {/if}
  {#if error}<p role="status">{error}</p>{/if}
  <div class="tools">
    <button type="button" class="m3-state-layer" aria-expanded={picking} onclick={() => picking = !picking}>
      <Icon icon="material-symbols:add-link-rounded" width="18"/>{tr.paste}
    </button>
    <button type="button" class="m3-state-layer" aria-expanded={!folded} onclick={() => folded = !folded}>
      {form.mood || tr.mood} · {form.location || tr.location} · {tr.tags}
      <Icon icon="material-symbols:expand-more-rounded" width="18"/>
    </button>
  </div>
  {#if picking || form.imageUrl}
    <form class="url" onsubmit={e => { e.preventDefault(); addUrl(); }}>
      <input type="text" aria-label={tr.paste} placeholder="https://…" bind:value={form.imageUrl} oninput={() => invalid = false} />
      <button type="submit">{tr.add}</button>
    </form>
    {#if invalid}<p role="alert">{tr.invalidLink}</p>{/if}
  {/if}
  {#if !folded}
    <div class="extras">
      <label>{tr.mood}<input list="moods-{form.id}" type="text" bind:value={form.mood} placeholder="✨"/></label>
      <datalist id="moods-{form.id}">
        {#each ["✨","🌸","😊","🎧","☕","🌙","🎮","🌧️","📷","😴"] as emoji}<option value={emoji}></option>{/each}
      </datalist>
      <label>{tr.location}<input type="text" bind:value={form.location} /></label>
      <label>{tr.tags}<input type="text" bind:value={form.tags} placeholder="Shirine, Anime"/></label>
    </div>
  {/if}
  <div class="bottom">
    {#if form.id}<DiscussionPolicy {lang} target={`moment:${form.id}`}/>{:else}<InitialCommentPolicy {lang} bind:value={policy}/>{/if}
    <div class="submit">
      {#if onclose}<button type="button" class="m3-state-layer" disabled={busy} onclick={onclose}>{ui.cancel}</button>{/if}
      <button type="button" class="submit-btn m3-state-layer" disabled={busy || !form.content.trim()} aria-busy={saving}
        title="Ctrl / ⌘ + Enter" onclick={onsave}>
        {busy ? saving ? ui.writing.saving : tr.inserting : form.draft ? tr.draftAction : form.id ? tr.update : tr.publishMoment}
      </button>
    </div>
  </div>
  <DraftShelf {resume} {active} {onbackground} bind:this={shelf} {lang} slot={"moment-" + (form.id || "new")} doc={work} {restore} disabled={busy} moment />
</section>

<style>
  .composer { padding: clamp(1rem, 2.6vw, 1.75rem); margin-bottom: 1.5rem; background: var(--surface); border-radius: 1.65rem; border: 1px solid var(--outline-variant); font-size: .86rem; min-width: 0; }
  .editing { border: 0; margin-bottom: 0; padding: .5rem; }
  header, .owner, .status, .bottom, .tools, .url, button, .submit, .nav { display: flex; align-items: center; flex-wrap: wrap; gap: .45rem; }
  header, .bottom { justify-content: space-between; margin-block: .25rem .75rem; }
  .owner { gap: .75rem; }
  .owner img { width: 42px; height: 42px; border-radius: 50%; object-fit: cover; }
  strong, small { display: block; }
  small { color: var(--on-surface-variant); }
  button, select, input { color: var(--on-surface); padding: .6rem .85rem; border-radius: 1.2rem; min-height: 40px; }
  button { justify-content: center; overflow-wrap: anywhere; }
  button:not(:disabled) { cursor: pointer; }
  :is(select, input) { max-width: 100%; min-width: 0; background: var(--surface-container-low); border: 1px solid var(--outline-variant); }
  .url { margin-block: .5rem; }
  .url input { flex: 1; }
  .extras { display: grid; grid-template-columns: 1fr 2fr 3fr; gap: .6rem; margin-block: .65rem; }
  .extras input { width: 100%; display: block; margin-top: .25rem; }
  .submit { margin-left: auto; }
  .bottom { border-block: 1px solid var(--outline-variant); padding-block: .75rem; margin-top: .65rem; }
  .submit-btn { background: var(--primary); color: var(--on-primary); padding: .6rem 1.5rem; font-weight: 650; }
  button:disabled { opacity: .48; }
  .tools button, button[aria-pressed="true"] { background: var(--surface-container-low); color: var(--primary); }
  button[aria-pressed="true"] { background: var(--primary-container); color: var(--on-primary-container); }
  .photos { display: grid; gap: .7rem; grid-template-columns: repeat(auto-fill, minmax(min(8rem,100%),1fr)); margin-block: .5rem 1rem; }
  li { position: relative; background: var(--surface-container); border-radius: 1rem; list-style: none; }
  input.caption { width: 100%; padding-inline: .7rem; border-radius: 0; border: 0; border-bottom: 1px solid var(--outline-variant); }
  li.dragged { opacity: .45; }
  li img { display: block; aspect-ratio: 1; object-fit: cover; border-radius: 1rem 1rem 0 0; width: 100%; cursor: grab; }
  li button { padding: .3rem; min-height: 38px; min-width: 32px; }
  .nav { justify-content: space-evenly; gap: 0; }
  .remove { background: var(--surface); position: absolute; right: .3rem; top: .3rem; min-height: 34px; min-width: 34px; }
  p { overflow-wrap: anywhere; font-size: .8rem; }
  [role="alert"] { color: var(--error); }
  :focus-visible { outline: 2px solid var(--primary); outline-offset: 1px; }
  @media (max-width: 600px) {
    .composer { padding: .7rem; }
    .editing { padding: .2rem; }
    button, .nav button, .remove { min-height: 42px; }
    .remove { min-width: 42px; }
    input, select { font-size: 16px; }
    .photos { grid-template-columns: repeat(2,minmax(0,1fr)); }
    .extras { grid-template-columns: 1fr 2fr; }
    .extras label:last-child { grid-column: 1 / -1; }
    .owner { min-width: 0; }
    .owner img { width: 32px; height: 32px; }
    .owner strong { font-size: .82rem; }
    .owner small { display: none; }
    .status { margin-left: auto; }
    .submit { margin-inline: 0 auto; }
    .bottom { justify-content: flex-start; }
    .tools button { font-size: .8rem; }
  }
</style>
