<script module lang="ts">
  export type WorkDoc = { content: string; title?: string; description?: string; tags?: string; category?: string;
    videos?: import("../../../../shared/moment-video").PlacedVideo[];
    image?: string; coverFocus?: string; videoUrl?: string; videoTitle?: string; videoCover?: string; mood?: string; location?: string; photos?: string[]; captions?: string[] };
</script>
<script lang="ts">
  import { onMount, untrack } from "svelte";
  import Icon from "./workspace-icons";
  import { workspace } from "./workspace-context";
  import { getAdminText } from "@i18n/adminI18n";
  import { changedLines } from "@utils/editor-tools";
  import { orderedMedia } from "@utils/moment-form";
  import { editorDocument } from "@utils/media-library";
  import { writingBarResize } from "@utils/mascot-position";
  import { dialogExit, showModalDialog } from "@utils/modal-dialog";

  let { lang, slot, doc, restore, disabled, moment = false, onimport, resume = false }: {
    lang: string; slot: string; doc: WorkDoc; restore: (doc: WorkDoc) => void; disabled: boolean; moment?: boolean; resume?: boolean; onimport?: (file: File) => void;
  } = $props();
  type Saved = { version: string; document: WorkDoc; updatedAt: number };
  type Revision = { id: number; title: string; size: number; createdAt: number };
  const ui = $derived(getAdminText(lang));
  const tr = $derived(ui.writing);
  const draftHint = $derived(moment ? ui.revisionInfo.moment : tr.scope);
  const { request } = workspace();
  const path = $derived("/admin/editor/draft/" + slot);
  const serialized = $derived(JSON.stringify(doc));
  let savedText = $state(untrack(() => serialized));
  let pending = $state.raw<Saved | null>(null);
  let version = $state("");
  let stamp = $state(0);
  let ready = $state(false);
  let saving = $state(false);
  let busy = $state(false);
  let auto = $state(true);
  let stopped = $state(false);
  let issue = $state("");
  let modalIssue = $state("");
  let prior = $state.raw<{ before: WorkDoc; after: string } | null>(null);
  let modal = $state<"draft" | "history" | null>(null);
  let revisions = $state.raw<Revision[]>([]);
  let target = $state.raw<WorkDoc>();
  let selected = $state(0);
  let lastRequest = 0;
  let write: Promise<void> | undefined;
  const diff = $derived(target ? changedLines(doc.content, target.content) : null);
  const changed = $derived(savedText !== serialized);
  const locked = $derived(disabled || saving || busy || !ready || stopped);
  const date = (seconds: number) => new Date(seconds * 1000).toLocaleString(lang.replace("_", "-"), { dateStyle: "short", timeStyle: "short" });

  async function retrieve() {
    ready = false;
    issue = "";
    const res = await request(path);
    if (stopped) return;
    if (!res.success) {
      issue = res.error || tr.error;
      return;
    }
    pending = res.draft ? { ...res.draft, document: editorDocument(res.draft.document) } : null;
    version = pending?.version || "";
    if (pending && Object.keys(doc).length === Object.keys(pending.document).length &&
        (Object.keys(doc) as (keyof WorkDoc)[]).every(k => JSON.stringify(pending?.document[k]) === JSON.stringify(doc[k]))) {
      stamp = pending.updatedAt;
      savedText = serialized;
      pending = null;
    }
    ready = true;
    if (pending && resume) { modal = "draft"; target = pending.document; }
  }
  let shelf: HTMLDivElement;
  onMount(() => {
    void retrieve();
    const notify = () => window.dispatchEvent(new Event(writingBarResize));
    const observer = new ResizeObserver(notify);
    observer.observe(shelf.closest("footer") ?? shelf);
    return () => {
      stopped = true;
      lastRequest++;
      observer.disconnect();
      notify();
    };
  });

  export function save() {
    if (locked || pending) return;
    const value = serialized;
    if (!changed && version) return;
    issue = "";
    saving = true;
    const endpoint = path;
    write = request(endpoint, { method: "PUT", body: JSON.stringify({ document: doc, version }) })
      .then(res => {
        if (res.success) {
          version = res.version;
          savedText = value;
          stamp = Math.floor(Date.now() / 1000);
        } else {
          issue = res.error || tr.error;
          auto = false;
        }
      }).finally(() => saving = false);
    return write;
  }
  $effect(() => {
    if (!auto || !changed || locked || pending || issue) return;
    serialized;
    const timeout = setTimeout(save, 3200);
    return () => clearTimeout(timeout);
  });
  export function pendingDraft() { return write; }
  export async function complete() {
    stopped = true;
    await write;
    if (pending || !version) return true;
    const res = await request(path + "?version=" + encodeURIComponent(version), { method: "DELETE" });
    return !!res.success;
  }
  async function discard() {
    if (!version || locked || !confirm(tr.confirm)) return;
    busy = true;
    const res = await request(path + "?version=" + encodeURIComponent(version), { method: "DELETE" });
    busy = false;
    if (!res.success) { issue = res.error || tr.error; return; }
    pending = null;
    version = ""; stamp = 0; issue = "";
    savedText = serialized;
    close();
  }
  async function history() {
    modal = "history";
    modalIssue = "";
    busy = true;
    const seq = ++lastRequest;
    const res = await request("/admin/editor/history/" + slot);
    if (lastRequest !== seq) return;
    busy = false;
    if (!res.success) { modalIssue = res.error || tr.error; return; }
    revisions = res.versions;
    if (revisions.length) await compare(revisions[0].id);
  }
  async function compare(id: number) {
    selected = id;
    busy = true;
    modalIssue = "";
    const seq = ++lastRequest;
    const res = await request("/admin/editor/history/" + slot + "/" + id);
    if (lastRequest !== seq) return;
    busy = false;
    if (res.success) target = editorDocument(res.document);
    else { target = undefined; modalIssue = res.error || tr.error; }
  }
  function close() {
    lastRequest++;
    busy = false;
    modal = null;
    target = undefined;
    revisions = [];
  }
  function apply() {
    if (!target || disabled || busy) return;
    const before = JSON.parse(serialized);
    const fromPrivate = modal === "draft";
    restore(target);
    if (fromPrivate) {
      pending = null;
      savedText = serialized;
      stamp = Math.floor(Date.now() / 1000);
    }
    prior = { before, after: serialized };
    close();
  }
  function attachments(doc:WorkDoc) {
    return orderedMedia((doc.photos||[]).map((src,i)=>({src,alt:doc.captions?.[i]||""})),doc.videos,
      {url:doc.videoUrl,title:doc.videoTitle,cover:doc.videoCover});
  }
  function download() {
    const download = document.createElement("a");
    const text = [doc.content,...attachments(doc).map(item=>item.kind==="video"?
      [item.title,item.url,item.cover].filter(Boolean).join("\n\n"):
      "!["+item.alt.replaceAll("]","\\]")+"]("+item.src+")")].join("\n\n");
    const url = URL.createObjectURL(new Blob([text], { type: "text/markdown;charset=utf-8" }));
    download.href = url;
    download.download = (doc.title || "Shirine-" + slot).replace(/[\\/:*?"<>|]/g, "_").slice(0, 110) + ".md";
    download.click();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
  }
</script>

<div class="shelf" bind:this={shelf}>
  <label title={draftHint}><input type="checkbox" bind:checked={auto} disabled={!ready || !!pending} />{tr.autosave}</label>
  {#if pending}
    <button type="button" class="restore" disabled={disabled} onclick={() => { modal = "draft"; target = pending?.document; modalIssue = ""; }}>
      {tr.pending} · {tr.compare}
    </button>
  {:else}
    <button type="button" class="m3-state-layer" disabled={locked} onclick={save} title={stamp ? date(stamp) : draftHint}>
      <Icon icon="material-symbols:cloud-done-outline-rounded" width="18"/>
      {saving ? tr.saving : !changed && stamp ? tr.saved : tr.save}
    </button>
  {/if}
  {#if !moment && slot !== "new"}
    <button type="button" class="m3-state-layer" disabled={busy || disabled} onclick={history}>
      <Icon icon="material-symbols:history-rounded" width="18"/>{tr.history}
    </button>
  {/if}
  {#if onimport}
    <label class="m3-state-layer file" title={ui.library.import}>
      <Icon icon="material-symbols:upload-rounded" width="18" />
      <input class="sr-only" type="file" accept=".md,.markdown,.txt" aria-label={ui.library.import} disabled={locked}
        onchange={e => { const f = e.currentTarget.files?.[0]; e.currentTarget.value = ""; if (f) onimport?.(f); }}/>
    </label>
  {/if}
  <button type="button" class="m3-state-layer" disabled={!doc.content} title={tr.download} aria-label={tr.download} onclick={download}>
    <Icon icon="material-symbols:download-rounded" width="18" />
  </button>
  {#if prior && prior.after === serialized}
    <button type="button" class="restore" onclick={() => { if (prior) restore(prior.before); prior = null; }}>{tr.restoreUndo}</button>
  {/if}
  {#if version && !pending && !auto}
    <button type="button" class="m3-state-layer" disabled={locked} onclick={discard}>{tr.discard}</button>
  {/if}
  {#if issue}
    <span role="alert">{issue}</span>
    <button type="button" class="restore" onclick={retrieve}>{tr.retry}</button>
  {/if}
</div>

{#if modal}
  <dialog use:showModalDialog out:dialogExit oncancel={e => { e.preventDefault(); close(); }} aria-label={tr.compare}>
    <header>
      <h2>{modal === "draft" ? tr.pending : tr.history}</h2>
      <button type="button" data-dialog-close onclick={close} aria-label={tr.close}><Icon icon="material-symbols:close-rounded" width="21"/></button>
    </header>
    <section>
      {#if modal === "draft" && pending}
        <p>{date(pending.updatedAt)}</p>
      {:else if revisions.length}
        <div class="versions">
          {#each revisions as entry}
            <button type="button" class="m3-state-layer" class:restore={entry.id === selected} title={entry.title}
              aria-pressed={entry.id === selected} onclick={() => compare(entry.id)}>
              {ui.revisionInfo.version} #{entry.id} · {date(entry.createdAt)}
            </button>
          {/each}
        </div>
      {:else if !busy && !modalIssue}
        <p>{tr.noHistory}</p>
      {/if}
      {#if modalIssue}<p role="alert">{modalIssue}</p>{/if}
      {#if busy}<p role="status">…</p>
      {:else if target && diff}
        <p>{modal === "history" ? ui.revisionInfo.history : draftHint}</p>
        <div class="compare">
          {#each [doc, target] as item, index}
            <article>
              <strong>{index ? tr.old : tr.current}</strong>
              {#if item.title}<h3>{item.title}</h3>{/if}
              {#if item.image}<img src={item.image} alt="" referrerpolicy="no-referrer" />{/if}
              <p>{[item.category,item.tags,item.mood,item.location].filter(Boolean).join(" · ")}</p>
              {#if item.description}<p>{item.description}</p>{/if}
              {#if item.videoUrl || item.videos?.length || item.photos?.length}
                <div class="photos">
                  {#each attachments(item) as media}
                    <figure>
                      {#if media.kind==="video"}
                        {#if media.cover}<img src={media.cover} alt="" referrerpolicy="no-referrer"/>{/if}
                        <figcaption>{media.title} · {media.url}</figcaption>
                      {:else}
                        <img src={media.src} alt="" referrerpolicy="no-referrer" />
                        {#if media.alt}<figcaption>{media.alt}</figcaption>{/if}
                      {/if}
                    </figure>
                  {/each}
                </div>
              {/if}
              {#if !diff.length}<p>{tr.same}</p>{/if}
            </article>
          {/each}
          {#each diff as change}
            {#each [change.removed, change.added] as lines, index}
              <pre class:new={index === 1} class:empty={!lines.length}><small>{index ? tr.old : tr.current} · ¶ {index ? change.right : change.left}</small>{"\n" + (lines.length ? lines.join("\n") || "↵" : "—")}</pre>
            {/each}
          {/each}
        </div>
      {/if}
    </section>
    <footer>
      {#if modal === "draft"}<button type="button" class="m3-state-layer" disabled={locked} onclick={discard}>{tr.discard}</button>{/if}
      <button type="button" class="m3-state-layer" onclick={close}>{tr.close}</button>
      <button type="button" class="apply" disabled={!target || busy || disabled} onclick={apply}>{tr.apply}</button>
    </footer>
  </dialog>
{/if}

<style>
  .shelf, button, label, .versions, header, footer, .photos { display: flex; flex-wrap: wrap; align-items: center; gap: .35rem; }
  .file:focus-within { outline: 2px solid var(--primary); }
  .shelf { color: var(--on-surface-variant); font-size: .8rem; }
  button, label { padding: .45rem .65rem; border-radius: 1.1rem; cursor: pointer; min-height: 36px; }
  button:disabled { opacity: .52; cursor: default; }
  .restore { color: var(--on-primary-container); background: var(--primary-container); }
  .apply { color: var(--on-primary); background: var(--primary); padding: .65rem 1.2rem; }
  [role="alert"] { color: var(--error); }
  dialog { position: fixed; margin: auto; width: min(92vw, 58rem); max-height: 90dvh; border: 0; display: flex; flex-direction: column; background: var(--surface); color: var(--on-surface); border-radius: 1.5rem; font-size: .9rem; overflow: hidden; }
  dialog::backdrop { background: rgb(0 0 0 / .4); }
  header, footer, section { padding: 1rem 1.35rem; }
  header, footer { background: var(--surface-container-low); justify-content: space-between; }
  section { overflow-y: auto; overscroll-behavior: contain; }
  footer { justify-content: flex-end; }
  h2, h3 { font-size: 1.1rem; font-weight: 650; }
  p { margin-block: .55rem; font-size: .82rem; color: var(--on-surface-variant); }
  .versions { font-size: .8rem; }
  .compare { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .75rem; margin-block: 1rem; }
  article { padding: .85rem; background: var(--surface-container-low); min-width: 0; border-radius: 1rem; overflow-wrap: anywhere; }
  img { max-height: 6rem; object-fit: cover; border-radius: .65rem; }
  figure { max-width: 100%; margin: 0; font-size: .8rem; }
  pre { white-space: pre-wrap; overflow-wrap: anywhere; min-width: 0; margin: 0; line-height: 1.65; background: color-mix(in srgb, var(--error) 9%, transparent); padding: .8rem; border-radius: .65rem; }
  pre.new { background: color-mix(in srgb, var(--primary) 9%, transparent); }
  pre.empty { color: var(--on-surface-variant); background: var(--surface-container-low); }
  pre small { color: var(--on-surface-variant); font-family: inherit; }
  @media (max-width: 680px) { .compare { grid-template-columns: 1fr; } button, label { min-height: 42px; } .shelf { gap: .15rem; } }
</style>
