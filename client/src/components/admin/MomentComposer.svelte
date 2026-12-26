<script lang="ts">
  import { onMount, tick } from "svelte";
  import ImageLibrary from "./ImageLibrary.svelte";
  import { inputTags } from "../../../../shared/content-tags";
  import { momentVideo, suggestedVideo, maxMomentVideos } from "../../../../shared/moment-video";
  import { orderedMedia,splitMedia,type MediaVideo,type MomentForm } from "@utils/moment-form";
  import { getAdminText } from "@i18n/adminI18n";
  import Icon from "@components/atoms/display/Icon.svelte";
  import DraftShelf, { type WorkDoc } from "./DraftShelf.svelte";
  import WritingEditor from "./WritingEditor.svelte";
  import { imageAddress } from "@utils/media-library";
  import DiscussionPolicy from "./DiscussionPolicy.svelte";
  import InitialCommentPolicy from "./InitialCommentPolicy.svelte";
  let {
    lang, resume = false, form = $bindable(), policy = $bindable("public"), storage = $bindable(),
    changeStorage, upload, busy, saving, avatar, name, onsave, onclose, message, categories = [], tags = [],
  }: {
    categories?: string[]; tags?: string[];
    lang: string; resume?: boolean; form: MomentForm; policy?: string; storage: string;
    changeStorage: () => void; upload: (files: File[], destination: string) => Promise<string[]>;
    busy: boolean; saving: boolean; name: string; avatar: string;
    onsave: () => void; onclose: () => void; message: string;
  } = $props();
  const ui = $derived(getAdminText(lang));
  const tr = $derived(ui.composer);
  let selected=$state<MediaVideo>();
  let library=$state(false);
  const media=$derived(splitMedia(form.media));
  const count=$derived(form.media.filter(item=>item.kind==="video").length);
  const suggested=$derived(form.content.length>120000?"":suggestedVideo(form.content));
  const link=$derived(count<maxMomentVideos && !media.videos.some(v=>v.url===suggested)?suggested:"");
  function addVideo(url="") {
    if (count>=maxMomentVideos || busy) return;
    const value={kind:"video" as const,url:momentVideo({url})?.url??"",title:"",cover:""};
    const blank=form.media.find(item=>item.kind==="video" && !item.url && !item.title && !item.cover);
    if (blank?.kind==="video"){blank.url=value.url;selected=blank;}
    else {form.media.push(value);selected=form.media.at(-1) as MediaVideo;}
    void tick().then(()=>root?.querySelector<HTMLInputElement>(url?"[data-video-title]":"[data-video-url]")?.focus());
  }
  function remove(index:number) {
    if(index<0)return;
    if(selected===form.media[index])selected=undefined;
    form.media.splice(index,1);
  }
  const work = $derived({
    ...(media.videos.length?{videos:media.videos}:{}),
    content:form.content,category:form.category,mood:form.mood,location:form.location,tags:form.tags,
    photos:media.photos.map(photo=>photo.src),captions:media.photos.map(photo=>photo.alt),
  });
  let dragging = $state(-1);
  let shelf: DraftShelf;
  let invalid = $state(false);
  let folded = $state(true);
  let priorFields: Pick<MomentForm,"mood"|"tags"|"category"> | undefined;
  function applyFields(fields: Partial<import("@utils/writing-assistant").TopicFields>) {
    priorFields = { mood: form.mood, tags: form.tags, category: form.category };
    for (const key of ["mood","category","tags"] as const) {
      if (fields[key]?.trim()) form[key] = fields[key]!;
    }
    folded = false;
  }
  let picking = $state(false);
  let error = $state("");
  let root: HTMLElement;
  let editor: WritingEditor;
  let focus = $state(false);
  onMount(() => { root.focus({ preventScroll: true }); });

  function attach(urls: string[]) {
    form.media.push(...urls.map(src=>({kind:"photo" as const,src,alt:""})));
    invalid = false;
  }
  function addUrl() {
    const url = imageAddress(form.imageUrl);
    if (!url) { invalid = true; return; }
    attach([url]);
    form.imageUrl = "";
  }
  function move(from: number, to: number) {
    if (from<0 || from>=form.media.length || to<0 || to>=form.media.length || from===to)return;
    form.media.splice(to,0,form.media.splice(from,1)[0]);
  }
  function restore(doc: WorkDoc) {
    selected=undefined;
    form.media=orderedMedia((doc.photos||[]).map((src,i)=>({src,alt:doc.captions?.[i]||""})),doc.videos,
      {url:doc.videoUrl,title:doc.videoTitle,cover:doc.videoCover});
    form.content = doc.content;
    form.mood = doc.mood ?? "";
    form.location = doc.location ?? "";
    form.category = doc.category ?? "";
    form.tags = doc.tags ?? "";
  }
  function shareLink(url: string) {
    void navigator.clipboard.writeText(url).then(() => error = ui.assistant.copied, () => error = url);
  }
  function hotkey(e: KeyboardEvent) {
    if (e.defaultPrevented || e.isComposing || !(e.target instanceof Node) || !root?.contains(e.target)) return;
    if (e.key === "Escape") {
      if (focus) { editor.rememberPosition(); focus = false; }
      else if (picking) picking = false;
      else if (selected) selected = undefined;
      else onclose();
    }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "s") {
      e.preventDefault();
      if (!busy) void shelf.save();
    }
  }
  export function complete() { return shelf.complete(); }
  export function pendingDraft() { return shelf?.pendingDraft(); }
</script>

<svelte:window onkeydown={hotkey}/>
<section class="composer" data-content-editor="moment" class:focus aria-label={form.id ? tr.editMoment : tr.newMoment}
  bind:this={root} tabindex="-1" inert={saving}>
  <header>
    <div class="owner">
      <button type="button" data-dialog-close class="back m3-state-layer" aria-label={ui.cancel} disabled={busy} onclick={onclose}>
        <Icon icon="material-symbols:arrow-back-rounded" width="22" />
      </button>
      <h2>{form.id ? tr.editMoment : tr.newMoment}</h2>
    </div>
    <div class="status">
      <select aria-label={tr.status} value={form.draft ? "draft" : "publish"} onchange={e => form.draft = e.currentTarget.value === "draft"}>
        <option value="publish">{ui.publish}</option>
        <option value="draft">{ui.draft}</option>
      </select>
      <button type="button" class="submit-btn m3-state-layer" disabled={busy || !form.content.trim()} aria-busy={saving}
        title="Ctrl / ⌘ + Enter" onclick={onsave}>
        {busy ? saving ? ui.writing.saving : tr.inserting : form.draft ? tr.draftAction : form.id ? tr.update : tr.publishMoment}
      </button>
    </div>
  </header>
  {#if message}<div class="notice" role="alert">{message}</div>{/if}
  <div class="scroll" data-admin-scroll data-writing-scroll>
    <div class="sheet">
      {#if !focus}
        <div class="byline">
          <img width="42" height="42" src={avatar || "/assets/avatars/frieren.webp"} alt=""/>
          <div><strong>{name}</strong><small>{form.id ? tr.editMoment : tr.newMoment}</small></div>
          <button type="button" class="m3-state-layer" aria-pressed={form.pinned} title={tr.pin} onclick={() => form.pinned = !form.pinned}>
            <Icon icon="material-symbols:keep-rounded" width="18" />{tr.pin}
          </button>
        </div>
      {/if}
  <WritingEditor bind:this={editor} {lang} id={form.id ? "edit-moment-body" : "moment-body"} surface="moment"
    metadataKey={JSON.stringify([form.mood, form.category, form.tags])} onmetadata={applyFields}
    undoMetadata={() => { if (priorFields) Object.assign(form, priorFields); }}
    bind:content={form.content} bind:mediaStorage={storage} changeMediaStorage={changeStorage} {upload}
    onattach={attach} onvideo={count>=maxMomentVideos ? undefined : addVideo} oncommit={onsave} privatePost={form.draft} {busy} focusMode={focus} onfocusmode={() => focus = !focus} />
  {#if form.media.length}
    <ul class="photos" aria-label={tr.attach} title={tr.drag}>
      {#each form.media as item, index (item)}
        <li class:dragged={dragging===index} class:selected={item===selected} data-kind={item.kind}
          ondragover={e=>{if(dragging>=0)e.preventDefault();}}
          ondrop={e=>{e.preventDefault();move(dragging,index);dragging=-1;}}>
          {#if item.kind==="video"}
            {@const parsed=momentVideo(item)}
            <button type="button" class="clip m3-state-layer" draggable="true"
              ondragstart={e=>{dragging=index;e.dataTransfer?.setData("text/plain",String(index));}}
              ondragend={()=>dragging=-1} aria-pressed={selected===item}
              onclick={()=>selected=selected===item?undefined:item}>
              {#if parsed?.cover}<img src={parsed.cover} alt="" draggable="false" referrerpolicy="no-referrer"/>{/if}
              <span>▷ {parsed?.provider==="bilibili"?"Bilibili":parsed?"YouTube":tr.videoCard}</span>
            </button>
            <button type="button" class="clip-title" onclick={()=>{selected=item;}}>{item.title || parsed?.id || tr.videoTitle}</button>
          {:else}
            <img src={item.src} alt={item.alt || tr.attach+" "+(index+1)} draggable="true" referrerpolicy="no-referrer"
              ondragstart={e=>{dragging=index;e.dataTransfer?.setData("text/plain",String(index));}} ondragend={()=>dragging=-1}/>
            <input class="caption" aria-label={ui.momentPhoto.description+" "+(index+1)}
              placeholder={ui.momentPhoto.hint} bind:value={item.alt}/>
          {/if}
          <button type="button" class="remove" aria-label={tr.remove+" "+(index+1)}
            onclick={()=>remove(index)}><Icon icon="material-symbols:close-rounded" width="18"/></button>
          <div class="nav">
            <button type="button" aria-label={tr.before} disabled={!index} onclick={()=>move(index,index-1)}>←</button>
            <button type="button" aria-label={ui.assistant.copy} title={ui.assistant.copy} disabled={item.kind==="video" && !item.url}
              onclick={()=>shareLink(item.kind==="photo"?item.src:item.url)}>
              <Icon icon="material-symbols:add-link-rounded" width="17"/>
            </button>
            <button type="button" aria-label={tr.after} disabled={index===form.media.length-1} onclick={()=>move(index,index+1)}>→</button>
          </div>
        </li>
      {/each}
    </ul>
  {/if}
  {#if !media.valid}<p role="alert">{ui.writing.badVideo}</p>{/if}

  <div class="tools">
    <button type="button" class="m3-state-layer" aria-expanded={picking} onclick={() => picking = !picking}>
      <Icon icon="material-symbols:add-link-rounded" width="18"/>{tr.paste}
    </button>
    <button type="button" class="m3-state-layer" data-video-toggle disabled={count>=maxMomentVideos} onclick={()=>addVideo()}>
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <rect x="2" y="4" width="20" height="16" rx="5" stroke="currentColor" fill="none" stroke-width="1.8"/>
        <path d="m10 8 6 4-6 4Z" fill="currentColor"/>
      </svg>
      ＋ {tr.videoCard} · {count}/{maxMomentVideos}
    </button>
    {#if link}
      <button type="button" data-use-video class="m3-state-layer" onclick={() => addVideo(link)}>{tr.useVideo}</button>
    {/if}
    <button type="button" class="m3-state-layer" aria-expanded={!folded} onclick={() => folded = !folded}>
      {form.mood || tr.mood} · {form.location || tr.location} · {form.category || tr.category} · {tr.tags}
      <Icon icon="material-symbols:expand-more-rounded" width="18"/>
    </button>
  </div>
  {#if selected}
    <div class="video-form" data-video-fields>
      <input type="text" data-video-url aria-label={ui.writing.videoUrl} placeholder={ui.writing.videoUrl} maxlength="2048" bind:value={selected.url} />
      <input type="text" data-video-title aria-label={tr.videoTitle} placeholder={tr.videoTitle} maxlength="120" bind:value={selected.title} />
      <div class="tools">
        {#if selected.cover}
          <img class="poster" loading="lazy" referrerpolicy="no-referrer" src={selected.cover} alt=""/>
        {/if}
        <button class="m3-state-layer" type="button" disabled={busy} onclick={() => library = true}>{tr.videoCover}</button>
        {#if selected.cover}
          <button type="button" class="m3-state-layer" onclick={() => {if(selected)selected.cover = "";}}>{tr.remove}</button>
        {/if}
        <button class="m3-state-layer" type="button" onclick={()=>{if(selected)remove(form.media.indexOf(selected));}}>{tr.videoRemove}</button>
      </div>
      <small>{tr.videoCardHint}</small>
    </div>
  {/if}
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
      <label>{tr.category}<input list="moment-categories" type="text" maxlength="64" bind:value={form.category}/></label>
      <datalist id="moment-categories">{#each categories as category}<option value={category}></option>{/each}</datalist>
      <label>{tr.tags}<input type="text" bind:value={form.tags} placeholder="Shirine, Anime"/></label>
    </div>
    {#if tags.length}
      <div class="suggested-tags">
        {#each tags.slice(0,12) as tag (tag)}
          {@const chosen = inputTags(form.tags)}
          <button type="button" class="m3-state-layer" aria-pressed={chosen.includes(tag)}
            onclick={() => form.tags = (chosen.includes(tag) ? chosen.filter(value=>value!==tag) : [...chosen,tag]).join(", ")}>#{tag}</button>
        {/each}
      </div>
    {/if}
  {/if}
  <div class="bottom">
    {#if form.id}<DiscussionPolicy {lang} target={`moment:${form.id}`}/>{:else}<InitialCommentPolicy {lang} bind:value={policy}/>{/if}
  </div>
    </div>
  </div>
  <footer>
    <DraftShelf {resume} bind:this={shelf} {lang} slot={"moment-" + (form.id || "new")} doc={work} {restore} disabled={busy || !media.valid} moment />
    <span>Ctrl / ⌘ + S · {ui.writing.save}</span>
  </footer>
</section>

{#if library && selected}
  <ImageLibrary {lang} {storage} single oninsert={urls => {if(selected)selected.cover = urls[0] || "";}} onclose={() => library = false}/>
{/if}

<style>
  .video-form { display:grid; gap:.65rem; padding:1rem; margin-top:.65rem; background:var(--surface-container-low); border-radius:1.3rem; }
  .video-form .tools button { background:var(--surface); }
  .video-form .poster { width:7rem; aspect-ratio:16/9; object-fit:cover; border-radius:.85rem; }
  .composer { font-size: .875rem; }
  header, footer, .owner, .status, .bottom, .tools, .url, button, .byline, .nav { display: flex; align-items: center; gap: .5rem; }
  .bottom, .tools, .url, .nav { flex-wrap: wrap; }
  header, footer, .bottom { justify-content: space-between; }
  h2 { font-size: 1.08rem; font-weight: 650; }
  .byline { gap: .75rem; margin-bottom: 1rem; }
  .byline div { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  .byline img { width: 42px; height: 42px; border-radius: 50%; object-fit: cover; }
  .notice { padding: .75rem; text-align: center; color: var(--on-error-container); background: var(--error-container); }
  strong, small { display: block; }
  small { color: var(--on-surface-variant); }
  button, select, input { color: var(--on-surface); padding: .6rem .85rem; border-radius: 1.2rem; min-height: 40px; }
  button { justify-content: center; overflow-wrap: anywhere; }
  button:not(:disabled) { cursor: pointer; }
  :is(select, input) { max-width: 100%; min-width: 0; background: var(--surface-container-low); border: 1px solid var(--outline-variant); }
  .url { margin-block: .5rem; }
  .url input { flex: 1; }
  .extras { display: grid; grid-template-columns: minmax(0,1fr) minmax(0,1.5fr) minmax(0,1.5fr) minmax(0,2.5fr); gap: .6rem; margin-block: .65rem; }
  .suggested-tags { display:flex; flex-wrap:wrap; gap:.4rem; margin-bottom:.65rem; }
  .suggested-tags button { min-height:2rem; padding:0 .8rem; border-radius:2rem; background:var(--surface-container); color:var(--primary); }
  .suggested-tags button[aria-pressed=true] { color:var(--on-primary-container); background:var(--primary-container); }
  .extras input { width: 100%; display: block; margin-top: .25rem; }
  .bottom { border-block: 1px solid var(--outline-variant); padding-block: .75rem; margin-top: .65rem; }
  .submit-btn { background: var(--primary); color: var(--on-primary); padding: .6rem 1.5rem; font-weight: 650; }
  button:disabled { opacity: .48; }
  .tools button, button[aria-pressed="true"] { background: var(--surface-container-low); color: var(--primary); }
  button[aria-pressed="true"] { background: var(--primary-container); color: var(--on-primary-container); }
  .photos { display: grid; gap: .7rem; grid-template-columns: repeat(auto-fill, minmax(min(8rem,100%),1fr)); margin-block: .5rem 1rem; }
  li { position: relative; background: var(--surface-container); border-radius: 1rem; list-style: none; }
  input.caption { width: 100%; padding-inline: .7rem; border-radius: 0; border: 0; border-bottom: 1px solid var(--outline-variant); }
  .clip { position:relative; aspect-ratio:1; width:100%; cursor:grab; border-radius:1rem 1rem 0 0; background:var(--surface-container-highest); overflow:hidden; }
  .clip img { position:absolute; inset:0; height:100%; }
  .clip span { position:relative; background:var(--surface); color:var(--primary); border-radius:1rem; padding:.3rem .5rem; font-size:.77rem; }
  .clip-title { max-width:100%; display:block; text-overflow:ellipsis; white-space:nowrap; overflow:hidden; }
  li.selected { outline:2px solid var(--primary); }
  .photos li { min-width:0; }
  li.dragged { opacity: .45; }
  li img { display: block; aspect-ratio: 1; object-fit: cover; border-radius: 1rem 1rem 0 0; width: 100%; cursor: grab; }
  li button { padding: .3rem; min-height: 38px; min-width: 32px; }
  .nav { justify-content: space-evenly; gap: 0; }
  .remove { background: var(--surface); position: absolute; right: .3rem; top: .3rem; min-height: 34px; min-width: 34px; }
  p { overflow-wrap: anywhere; font-size: .8rem; }
  [role="alert"] { color: var(--error); }
  :focus-visible { outline: 2px solid var(--primary); outline-offset: 1px; }
  @media (max-width: 600px) {
    .status { flex: 1; justify-content: flex-end; }
    .status button, .status select { padding-inline: .8rem; }
    .status select { flex-shrink: 1; }
    .back { padding: .5rem; min-width: 44px; }
    h2 { display: none; }
    button, .nav button, .remove { min-height: 42px; }
    .remove { min-width: 42px; }
    input, select { font-size: 16px; }
    .photos { grid-template-columns: repeat(2,minmax(0,1fr)); }
    .extras { grid-template-columns: 1fr 2fr; }
    .extras > label { min-width: 0; }
    .owner { min-width: 0; }
    .byline img { width: 36px; height: 36px; }
    .byline strong { font-size: .875rem; }
    .bottom { justify-content: flex-start; }
    .tools button { font-size: .8rem; }
  }
</style>
