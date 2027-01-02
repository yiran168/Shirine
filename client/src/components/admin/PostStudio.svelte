<script lang="ts">
  import Icon from "./workspace-icons";
  import { getAdminText } from "@i18n/adminI18n";
  import { inputTags } from "../../../../shared/content-tags";
  import { documentFields } from "@utils/editor-tools";
  import type { TopicFields } from "@utils/writing-assistant";
  import { onMount, tick } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { sidePanel } from "@utils/motion";
  import { growText } from "@utils/writing-position";
  import WritingEditor from "./WritingEditor.svelte";
  import ImageLibrary from "./ImageLibrary.svelte";
  import DraftShelf, { type WorkDoc } from "./DraftShelf.svelte";
  import ContentAccessFields from "./ContentAccessFields.svelte";
  import StoragePicker from "./StoragePicker.svelte";
  import InitialCommentPolicy from "./InitialCommentPolicy.svelte";
  import DiscussionPolicy from "./DiscussionPolicy.svelte";

  import { postFormFrom, type PostForm } from "@utils/post-review";
  import type { PostDocument } from "../../../../shared/writing";
  import SharedReview from "./SharedReview.svelte";
  import CoverFocus from "./CoverFocus.svelte";
  import PublishReview from "./PublishReview.svelte";
  let reviewing = $state(false);
  let sharing = $state(false);
  function publish() {
    if (liveToken) reviewing = true;
    else onsave();
  }
  let { lang, liveToken, resume = false, openReview = false, form = $bindable(), policy = $bindable(), storage = $bindable(), changeStorage, upload,
    busy, saving, savedPassword, categories, tags, onclose, onsave, error, message, live, manager, onreview, onapprove, onreviewbusy }: {
    live: PostDocument | null; manager:boolean;
    onreview:(status?:"pending"|"returned",saved?:boolean)=>void;
    onapprove:()=>void; onreviewbusy:(value:boolean)=>void;
    lang: string; liveToken: string; resume?: boolean; openReview?: boolean; form: PostForm; policy: string; storage: string; changeStorage: () => void;
    upload: (files: File[], destination: string) => Promise<string[]>;
    busy: boolean; saving: boolean; savedPassword: boolean; categories: string[]; tags: {name: string}[];
    onclose: () => void; onsave: () => void; error: string; message: string;
  } = $props();
  const ui = $derived(getAdminText(lang));
  const tr = $derived(ui.composer);
  const work = $derived(documentFields(form));
  const tagList = $derived(inputTags(form.tags));
  const key = $derived(JSON.stringify([form.title, form.tags, form.description, form.category]));
  let editor: WritingEditor;
  let shelf: DraftShelf;
  let settings = $state(typeof window !== "undefined" && window.innerWidth >= 1080);
  let focus = $state(false);
  const overlay = new MediaQuery("(max-width: 960px)");
  const panelOpen = $derived(settings && !focus);
  let settingsButton: HTMLButtonElement;
  let closeSettings = $state<HTMLButtonElement>();
  let previous: TopicFields | undefined;
  let coverError = $state("");
  let chooseCover = $state(false);
  let visibleError = $derived(error || coverError);
  function metadata(fields: Partial<TopicFields>) {
    previous = { title: form.title, tags: form.tags, description: form.description, category: form.category };
    for (const name of ["title", "tags", "description", "category"] as const) {
      if (fields[name]?.trim()) form[name] = fields[name]!;
    }
  }
  function toggleTag(tag: string) {
    form.tags = (tagList.includes(tag) ? tagList.filter(item => item !== tag) : [...tagList, tag]).join(", ");
  }
  function restore(doc: WorkDoc) {
    for (const name of ["content", "title", "tags", "category", "image", "description"] as const) {
      if (typeof doc[name] === "string") form[name] = doc[name]!;
    }
    if (doc.image !== undefined) form.coverFocus = doc.coverFocus || "";
  }
  let root: HTMLElement;
  function titleKey(event: KeyboardEvent) {
    if (event.key !== "Enter" || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    editor.focusBody();
  }
  function layout(panel: boolean, focused = false) {
    editor.rememberPosition();
    const wasOpen = panelOpen;
    settings = panel;
    focus = focused;
    if (panelOpen !== wasOpen) {
      void tick().then(() => {
        if (!panelOpen) settingsButton?.focus({ preventScroll: true });
        else if (overlay.current) closeSettings?.focus({ preventScroll: true });
      });
    }
  }
  onMount(() => {
    root.focus({ preventScroll: true });
    if (openReview && live) sharing = true;
  });
  function hotkey(e: KeyboardEvent) {
    if (sharing || e.defaultPrevented || e.isComposing || !(e.target instanceof Node) || !root?.contains(e.target)) return;
    if (e.key === "Escape") {
      if (focus) layout(settings);
      else if (settings && (overlay.current || (e.target instanceof Element && e.target.closest("#post-settings")))) layout(false);
      else onclose();
    }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "s") {
      e.preventDefault();
      if (!busy) void shelf.save();
    }
  }
  async function cover(file?: File) {
    if (!file || busy) return;
    const original = form.image;
    coverError = "";
    try {
      const uploaded = await upload([file], storage);
      if (form.image === original && uploaded[0]) { form.image = uploaded[0]; form.coverFocus = ""; }
    } catch (e) { coverError = e instanceof Error ? e.message : ui.writing.error; }
  }
  export function complete() { return shelf.complete(); }
  export function pendingDraft() { return shelf?.pendingDraft(); }
</script>

<svelte:window onkeydown={hotkey}/>
<div class="studio" class:focus inert={saving} aria-labelledby="post-editor-title" data-content-editor="post" bind:this={root} tabindex="-1">
    <header>
      <div class="left">
        <button type="button" data-dialog-close class="m3-state-layer" aria-label={ui.cancel} disabled={busy} onclick={onclose}>
          <Icon icon="material-symbols:arrow-back-rounded" width="22" />
        </button>
        <h2 id="post-editor-title">{form.id ? tr.editPost : tr.post}</h2>
        <span class="status">{form.draft ? ui.draft : ui.publish}</span>
      </div>
      <div class="commands">
        <button type="button" class="settings m3-state-layer" bind:this={settingsButton}
          aria-controls={panelOpen ? "post-settings" : undefined} aria-expanded={panelOpen}
          onclick={() => layout(focus || !settings)}>
          <Icon icon="material-symbols:settings-outline-rounded" width="19"/>{tr.settings}
        </button>
        <button type="button" class="publish m3-state-layer" disabled={busy} aria-busy={saving} onclick={publish}>
          {busy ? saving ? ui.writing.saving : tr.inserting : liveToken && form.draft ? tr.unpublish : form.draft ? tr.draftAction : tr.action}
        </button>
      </div>
    </header>
    {#if visibleError}<div class="notice" role="alert">{visibleError}</div>
    {:else if message}<div class="notice" role="status">{message}</div>{/if}
    <div class="workspace" class:withSettings={panelOpen}>
      <section data-admin-scroll data-writing-scroll aria-labelledby="post-editor-title" inert={panelOpen && overlay.current}>
        <div class="sheet">
          {#if !focus}
            {#if form.image}
              <figure>
                <img src={form.image} style:object-position={form.coverFocus || "center"} alt="" referrerpolicy="no-referrer" />
                <div>
                  <button type="button" onclick={() => layout(true)}>{tr.replace}</button>
                  <button type="button" onclick={() => { form.image = form.coverFocus = ""; }}>{tr.remove}</button>
                </div>
              </figure>
            {/if}
            <textarea id="post-title" class="title" rows="1" bind:value={form.title} use:growText={form.title}
              onkeydown={titleKey} oninput={e => {
                if (/[\r\n]/.test(e.currentTarget.value)) e.currentTarget.value = e.currentTarget.value.replace(/[\r\n]+/g, " ");
              }} aria-label={tr.title} placeholder={tr.title}></textarea>
            <div class="summary">
              {#if live && (liveToken || live.reviewState)}
                <button type="button" class="m3-state-layer handoff" data-open-review disabled={busy} onclick={()=>sharing=true}>
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
                    <path d="M14 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-8M9 15l1-4 9-9 3 3-9 9-4 1Z"/>
                  </svg>
                  {live.reviewState ? ui.overviewPanel.reviewStatus[live.reviewState] : ui.overviewPanel.reviewTitle}
                </button>
              {/if}
              {#if !form.image}
                <label class="m3-state-layer">
                  <Icon icon="material-symbols:add-photo-alternate-outline-rounded" width="18" />{tr.cover}
                  <input type="file" class="sr-only" disabled={busy} accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
                    onchange={e => { void cover(e.currentTarget.files?.[0]); e.currentTarget.value = ""; }}/>
                </label>
              {/if}
              <button type="button" class="m3-state-layer" onclick={() => layout(true)}>{form.category || tr.category}</button>
              {#each tagList.slice(0, 4) as tag}
                <button type="button" class="m3-state-layer" onclick={() => layout(true)}>#{tag}</button>
              {/each}
              <button type="button" class="m3-state-layer" onclick={() => editor.openAI("summary")}>
                <Icon icon="material-symbols:auto-awesome-rounded" width="16"/>{ui.assistant.summary}
              </button>
            </div>
          {/if}
          <WritingEditor bind:this={editor} {lang} id="post-body" surface="post" postId={form.id}
            bind:content={form.content} title={form.title} metadataKey={key} onmetadata={metadata}
            undoMetadata={() => { if (previous) Object.assign(form, previous); }}
            privatePost={form.draft || form.encrypted || form.permissionType !== "public"}
            bind:mediaStorage={storage} changeMediaStorage={changeStorage} {upload} {busy}
            focusMode={focus} onfocusmode={() => focus = !focus} />
        </div>
      </section>
      {#if panelOpen}
        <aside id="post-settings" aria-label={tr.settings} transition:sidePanel>
          <div class="caption">
            <h3>{tr.settings}</h3>
            <button type="button" bind:this={closeSettings} class="m3-state-layer" aria-label={ui.writing.close} onclick={() => layout(false)}>
              <Icon icon="material-symbols:close-rounded" width="21"/>
            </button>
          </div>
          <div class="fields">
            <div class="states" aria-label={tr.status}>
              <button type="button" aria-pressed={!form.draft} onclick={() => form.draft = false}>{ui.publish}</button>
              <button type="button" aria-pressed={form.draft} onclick={() => form.draft = true}>{ui.draft}</button>
            </div>
            <label class="tick"><input type="checkbox" bind:checked={form.pinned}/>{tr.pin}</label>
            <label for="post-slug">{tr.slug}<input id="post-slug" type="text" bind:value={form.slug} placeholder="hello-shirine"/></label>
            <div>
              <div class="caption">
                <label for="post-description">{tr.description}</label>
                <button type="button" class="ai" onclick={() => editor.openAI("summary")}>
                  <Icon icon="material-symbols:auto-awesome-rounded" width="15"/>{ui.assistant.summary}
                </button>
              </div>
              <textarea id="post-description" rows="3" bind:value={form.description}></textarea>
            </div>
            <label>{tr.category}
              <input list="post-category-options" type="text" bind:value={form.category}/>
              <datalist id="post-category-options">
                {#each categories as name}<option value={name}></option>{/each}
              </datalist>
            </label>
            <div>
              <div class="caption">
                <label for="post-tags">{tr.tags}</label>
                <button type="button" class="ai" onclick={() => editor.openAI("tags")}>
                  <Icon icon="material-symbols:auto-awesome-rounded" width="15"/>{ui.assistant.tags}
                </button>
              </div>
              <input id="post-tags" type="text" bind:value={form.tags} placeholder="Shirine, Anime, Tech"/>
              <div class="tags">
                {#each tags.slice(0, 12) as item}
                  <button type="button" class="m3-state-layer" aria-pressed={tagList.includes(item.name)} onclick={() => toggleTag(item.name)}>#{item.name}</button>
                {/each}
              </div>
            </div>
            <div>
              <div class="caption">
                <label for="cover-url">{tr.cover}</label>
                <button type="button" class="ai m3-state-layer" disabled={busy} onclick={() => chooseCover = true}>{ui.library.pick}</button>
                <label class="ai">{tr.replace}
                  <input type="file" disabled={busy} class="sr-only" accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
                    onchange={e => { void cover(e.currentTarget.files?.[0]); e.currentTarget.value = ""; }}/>
                </label>
              </div>
              <input id="cover-url" type="text" bind:value={form.image} oninput={() => form.coverFocus = ""} placeholder="https://..."/>
              <CoverFocus {lang} kind="post" source={form.image} bind:value={form.coverFocus} />
              <StoragePicker {lang} bind:value={storage} onchange={changeStorage} label={ui.writing.destination} uploadOnly />
            </div>
            <hr/>
            <h3>{tr.settingsDesc}</h3>
            <ContentAccessFields kind="post" {lang} {savedPassword} bind:mode={form.permissionType} bind:points={form.requiredPoints}
              bind:extraPassword={form.encrypted} bind:password={form.password} bind:hint={form.passwordHint} />
            <label class="tick"><input type="checkbox" bind:checked={form.hideHomeContent}/>{tr.visibility}</label>
            {#if form.id}<DiscussionPolicy {lang} target={`post:${form.id}`} />{:else}<InitialCommentPolicy {lang} bind:value={policy}/>{/if}
          </div>
        </aside>
      {/if}
    </div>
    <footer>
      <DraftShelf {resume} bind:this={shelf} {lang} slot={form.id ? String(form.id) : "new"} doc={work} {restore} onimport={file => editor.importText(file)} disabled={busy}/>
      <span>Ctrl / ⌘ + S · {ui.writing.save}</span>
    </footer>
</div>

{#if sharing && live}
  <SharedReview {lang} {form} live={postFormFrom(live)} token={liveToken} {manager}
    onload={restore} onclose={()=>sharing=false} onstatus={onreview} onpublish={onapprove} onbusy={onreviewbusy}/>
{/if}
{#if reviewing}
  <PublishReview {lang} {form} token={liveToken} onclose={() => reviewing = false}
    onpublish={() => { reviewing = false; onsave(); }} />
{/if}

{#if chooseCover}
  <ImageLibrary {lang} {storage} single oninsert={urls => { form.image = urls[0]; form.coverFocus = coverError = ""; }} onclose={() => chooseCover = false}/>
{/if}

<style>
  header, footer, .left, .commands, .caption, .summary, .tags, .tick, figure div, button, .summary label { display: flex; align-items: center; gap: .5rem; }
  header, footer, .caption { justify-content: space-between; }
  button, .summary label { font-size: .86rem; font-weight: 550; padding: .55rem .8rem; min-height: 38px; border-radius: 1.3rem; justify-content: center; cursor: pointer; }
  button:disabled { opacity: .5; }
  h2 { font-size: 1.08rem; font-weight: 650; }
  h3 { font-size: .95rem; font-weight: 650; }
  .summary button.handoff { color:var(--on-primary-container); background:var(--primary-container); }
  .status, .settings { background: var(--surface-container); color: var(--on-surface-variant); }
  .status { font-size: .75rem; padding: .25rem .7rem; border-radius: 1rem; }
  .publish { background: var(--primary); color: var(--on-primary); padding-inline: 1.5rem; }
  .workspace { flex: 1; min-height: 0; display: flex; position: relative; overflow: clip; --settings-width: clamp(19rem, 26vw, 23rem); }
  /* Reflow once, before the editor restores the visible paragraph. The
     departing panel can finish fading without moving the document again. */
  .workspace.withSettings > section { margin-inline-end: var(--settings-width); }
  figure { position: relative; margin-bottom: 1rem; }
  figure img { display: block; width: 100%; height: clamp(7rem, 18dvh, 16rem); object-fit: cover; border-radius: 1.4rem; }
  figure div { position: absolute; bottom: .65rem; right: .65rem; }
  figure button { background: var(--surface); font-size: .8rem; }
  .title { width: 100%; font-size: clamp(1.6rem, 2.65vw, 2.75rem); font-weight: 720; line-height: 1.4; letter-spacing: -.02em; background: transparent; border: 0; color: inherit; }
  .title { display: block; field-sizing: content; overflow: hidden; overflow-wrap: anywhere; resize: none; }
  .title:focus { outline: none; }
  .summary { margin: .4rem 0 1.15rem; flex-wrap: wrap; color: var(--on-surface-variant); gap: .15rem; }
  .summary :is(label,button) { padding: .3rem .65rem; font-size: .8rem; overflow-wrap: anywhere; }
  aside { position: absolute; inset-inline-end: 0; inset-block: 0; z-index: 5; width: var(--settings-width); background: var(--surface-container-low); border-inline-start: 1px solid var(--outline-variant); overflow-y: auto; padding: 0 1.35rem 1.5rem; overscroll-behavior: contain; }
  aside > .caption { position: sticky; top: 0; z-index: 1; background: var(--surface-container-low); padding-block: .9rem .65rem; }
  .caption button:not(.ai) { padding: .42rem; }
  .fields { display: grid; grid-template-columns: minmax(0,1fr); gap: .9rem; font-size: .83rem; }
  .fields :is(input:not([type="checkbox"],[type="file"]),textarea) { display: block; width: 100%; margin-top: .35rem; background: var(--surface); border: 1px solid var(--outline-variant); border-radius: .85rem; padding: .7rem; color: inherit; font-size: .9rem; }
  .states { display: grid; grid-template-columns: 1fr 1fr; padding: .25rem; background: var(--surface-container); border-radius: 1.4rem; }
  .states [aria-pressed="true"], .tags [aria-pressed="true"] { color: var(--on-primary-container); background: var(--primary-container); }
  .ai { color: var(--primary); min-height: 30px; font-size: .78rem; padding: .3rem; cursor: pointer; }
  hr { border-color: var(--outline-variant); }
  .tags { flex-wrap: wrap; gap: .2rem; margin-top: .3rem; }
  .tags button { min-height: 28px; font-size: .76rem; padding: .2rem .45rem; max-width: 100%; overflow-wrap: anywhere; }
  .notice { font-size: .9rem; padding: .7rem 1rem; text-align: center; background: var(--primary-container); color: var(--on-primary-container); }
  .notice[role="alert"] { background: var(--error-container); color: var(--on-error-container); }
  :focus-visible, label:focus-within:has(input[type="file"]) { outline: 2px solid var(--primary); outline-offset: 2px; }
  @media (max-width: 960px) {
    .workspace.withSettings > section { margin-inline-end: 0; }
    aside { width: min(100%, 25rem); box-shadow: -12px 0 80px rgb(0 0 0 / .17); }
    .fields :is(input:not([type="checkbox"],[type="file"]),textarea) { font-size: 16px; }
  }
  @media (max-width: 660px) {
    .status, h2 { display: none; }
    .commands { flex: 1; justify-content: flex-end; }
    .commands button { min-height: 42px; font-size: .82rem; padding-inline: .85rem; }
    .summary { margin-bottom: .3rem; }
    .summary :is(label,button) { min-height: 38px; }
    .caption button, .ai, .tags button, .states button { min-height: 42px; }
  }
</style>
