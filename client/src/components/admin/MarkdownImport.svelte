<script lang="ts">
  import { onDestroy } from "svelte";
  import { getAdminText } from "@i18n/adminI18n";
  import { workspace } from "./workspace-context";
  import { showModalDialog, dialogExit } from "@utils/modal-dialog";
  import { documentChoices, inspectMarkdown, transferMarkdown, type MarkdownPlan, type ArticleFields, type MarkdownDraft } from "@utils/markdown-import";
  import { ImportFailure, filePath } from "@utils/import-media";
  import StoragePicker from "./StoragePicker.svelte";

  let { lang, storage=$bindable(""), changeStorage, upload, open, close, busy=$bindable(false) }:{
    lang:string;storage:string;changeStorage:()=>void;
    upload:(file:File,destination:string)=>Promise<{success:boolean;url?:string;error?:string}>;
    open:(id:number)=>void;close:()=>void;busy:boolean;
  }=$props();
  const { writing: api } = workspace();
  const ui=$derived(getAdminText(lang)), t=$derived(ui.composer);
  let files=$state.raw<File[]>([]), choices=$state.raw<File[]>([]);
  let doc=$state.raw<File>(), plan=$state.raw<MarkdownPlan>();
  let fields=$state<ArticleFields>({title:"",description:"",category:"",tags:""});
  let remote=$state(false), loading=$state(false), canUpload=$state(false);
  let reading=0;
  let work=$state<AbortController>();
  let failure=$state(""), warnings=$state.raw<ImportFailure[]>([]);
  let completed=$state(0), saved=$state(0);
  let stats=$state({index:0,total:0,name:""});
  let received=new Map<MarkdownPlan["assets"][number],string>();
  let slug="";
  const local=$derived(plan ? plan.assets.length-plan.external : 0);
  const needsStorage=$derived(local>0 || (remote && !!plan?.external));
  const valid=$derived(!!plan && !plan.missing.length && !!fields.title.trim() && (!needsStorage || canUpload));
  const describe=(err:ImportFailure)=>t[err.reason]+(err.item?" · "+err.item:"");

  function resetTransfer() {
    received.clear();
    completed=0;
    failure="";
    warnings=[];
  }
  function switchBucket() {
    resetTransfer();
    changeStorage();
  }
  function select(input:HTMLInputElement) {
    files=Array.from(input.files ?? []);
    input.value="";
    choices=documentChoices(files);
    void read(choices.length===1 ? choices[0] : undefined);
  }
  async function read(source?:File) {
    const id=++reading;
    doc=source;
    loading=false;
    plan=undefined;
    remote=false;
    resetTransfer();
    slug="";
    if (!choices.length) { failure=t.mdNone; return; }
    if (!source) return;
    loading=true;
    try {
      const result=await inspectMarkdown(source,files);
      if (id!==reading) return;
      plan=result;
      fields={...result.fields};
    } catch (error) {
      if (id===reading) failure=error instanceof ImportFailure ? describe(error) : t.mdEncoding;
    } finally { if (id===reading) loading=false; }
  }

  async function create(draft:MarkdownDraft) {
    // One unpredictable slug per selection makes an uncertain network retry
    // idempotent. Never open a different draft on a collision.
    const base=draft.title.toLowerCase().slice(0,64).replace(/[^\w\u4e00-\u9fa5]+/g,"-").replace(/^-|-$/g,"");
    slug ||= (base || "import")+"-"+crypto.randomUUID().replaceAll("-","").slice(0,16);
    const res=await api.save("posts",0,{...draft,slug,commentPolicy:"public"});
    const row=res.data;
    if (res.success && row?.id) return row.id;
    const previous=await api.imported(slug);
    const existing=previous.data ?? previous.post;
    if (previous.success && existing?.draft && existing.slug===slug && existing.title===draft.title &&
        existing.content===draft.content && existing.description===draft.description.trim() &&
        existing.image===draft.image.trim() && existing.category===draft.category.trim() &&
        JSON.stringify(existing.tags)===JSON.stringify(draft.tags)) return existing.id;
    throw new ImportFailure("mdFailed",res.error || "");
  }
  async function submit() {
    if (!valid || !plan || busy || saved) return;
    busy=true;
    const controller=work=new AbortController();
    failure="";
    stats={index:0,total:0,name:""};
    try {
      const result=await transferMarkdown(plan,{...fields},{
        storage,remote,upload,done:received,signal:controller.signal,
        progress:(index,total,name)=>{stats={index,total,name};},
      });
      controller.signal.throwIfAborted();
      work=undefined;
      warnings=result.warnings;
      saved=await create(result.draft);
      if (!warnings.length) open(saved);
    } catch (error) {
      failure=controller.signal.aborted ? t.mdStopped : error instanceof ImportFailure ? describe(error) : t.mdFailed;
    } finally { busy=false; completed=received.size; work=undefined; }
  }
  function dismiss() {
    if (busy) return;
    if (saved) open(saved);
    else close();
  }
  onDestroy(()=>{reading++;work?.abort();});
</script>

<dialog use:showModalDialog out:dialogExit aria-labelledby="import-title" oncancel={e=>{e.preventDefault();dismiss();}} data-md-import>
  <header>
    <span class="badge" aria-hidden="true">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
        <path d="M5 16v3a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3M12 3v12m-5-5 5 5 5-5"/>
      </svg>
    </span>
    <h2 id="import-title">{t.importMarkdown}</h2>
    <button class="m3-state-layer close" aria-label={ui.writing.close} type="button" data-dialog-close disabled={busy} onclick={dismiss}>×</button>
  </header>
  <form onsubmit={e=>{e.preventDefault();void submit();}} aria-busy={busy}>
    <div class="scroll">
      {#if saved}
        <strong>{t.mdSaved}</strong>
        <ul>{#each warnings as issue}<li>{describe(issue)}</li>{/each}</ul>
      {:else}
        <fieldset disabled={busy}>
          <div class="source">
            <p>{t.mdExplain}</p>
            <div class="pickers">
              <label class="pick m3-state-layer">
                {t.mdFile}
                <input type="file" aria-label={t.mdFile} accept=".md,.markdown,image/png,image/jpeg,image/gif,image/webp,image/avif" multiple onchange={e=>select(e.currentTarget)}/>
              </label>
              <label class="pick m3-state-layer">
                {t.mdFolder}
                <input type="file" aria-label={t.mdFolder} webkitdirectory multiple onchange={e=>select(e.currentTarget)}/>
              </label>
            </div>
            {#if choices.length>1}
              <label>{t.mdSelect}
                <select value={doc?choices.indexOf(doc):-1} onchange={e=>read(choices[Number(e.currentTarget.value)])}>
                  <option value="-1" disabled>{t.mdSelect}</option>
                  {#each choices as file,i}<option value={i}>{filePath(file)}</option>{/each}
                </select>
              </label>
            {:else if doc}<small>{filePath(doc)}</small>{/if}
          </div>
          {#if loading}<p role="status">{t.mdReading}</p>{/if}
          {#if plan}
            <label>{t.title}<input type="text" required bind:value={fields.title}/></label>
            <div class="columns">
              <label>{t.category}<input type="text" bind:value={fields.category}/></label>
              <label>{t.tags}<input type="text" bind:value={fields.tags}/></label>
            </div>
            <label>{t.description}<textarea rows="2" bind:value={fields.description}></textarea></label>
            {#if plan.missing.length}
              <ul role="alert" class="problem">{#each plan.missing as issue}<li>{describe(issue)}</li>{/each}</ul>
            {/if}
            {#if plan.assets.length}
              <details>
                <summary>{t.mdReview} · {t.mdLocal} {local} · {t.mdExternal} {plan.external}</summary>
                <ul>
                  {#each plan.assets as asset}
                    <li>{asset.name} {asset.type==="remote"&&!remote?" · "+t.mdKeep:""}</li>
                  {/each}
                </ul>
              </details>
            {/if}
            {#if plan.external}
              <label class="check"><input type="checkbox" bind:checked={remote}/>{t.mdCopy}</label>
              <small>{t.mdPrivacy}</small>
            {/if}
            {#if needsStorage}
              <StoragePicker {lang} bind:value={storage} bind:canUpload onchange={switchBucket} label={t.mdDestination} uploadOnly/>
            {/if}
          {/if}
        </fieldset>
        {#if !busy && completed}<small>{t.mdReuse.replace("{n}",String(completed))}</small>{/if}
      {/if}
    </div>
    <footer>
      {#if failure}<div class="problem" role="alert">{failure}</div>{/if}
      {#if busy}
        <p role="status">{work && stats.total ? stats.index+" / "+stats.total+" · "+stats.name : ui.writing.saving}</p>
        {#if work && stats.total}<progress max={stats.total} value={stats.index-1}></progress>{/if}
      {:else if !saved}<small>{t.mdSafe}</small>{/if}
      <div class="actions">
        {#if saved}
          <button type="button" class="primary m3-state-layer" onclick={dismiss}>{t.mdEdit}</button>
        {:else}
          {#if busy && work}<button class="m3-state-layer" type="button" onclick={()=>work?.abort()}>{t.mdStop}</button>
          {:else}<button class="m3-state-layer" type="button" disabled={busy} onclick={dismiss}>{ui.cancel}</button>{/if}
          <button class="primary m3-state-layer" disabled={!valid || loading || busy} type="submit" aria-busy={busy}>{t.mdDraft}</button>
        {/if}
      </div>
    </footer>
  </form>
</dialog>

<style>
  dialog { display:flex; flex-direction:column; margin:auto; padding:0; border:0; border-radius:1.55rem; overflow:hidden;
    width:min(94vw,37rem); max-height:92dvh; background:var(--surface); color:var(--on-surface); font-size:.9rem;
    box-shadow:var(--m3e-elevation-3); overflow-wrap:anywhere; }
  dialog::backdrop { background:color-mix(in srgb,var(--scrim,#000) 40%,transparent); }
  header,.actions,.pickers,.pick,.check { display:flex; gap:.65rem; align-items:center; }
  header { padding:1.1rem 1.25rem .8rem; }
  h2 { font-size:1.17rem; font-weight:680; }
  .badge,.close { display:grid; place-items:center; border-radius:1rem; width:2.75rem; height:2.75rem; flex:none; }
  .badge { color:var(--primary); background:var(--primary-container); }
  .close { margin-left:auto; font-size:1.42rem; padding:0; }
  form { display:flex; flex-direction:column; min-height:0; }
  .scroll { min-height:0; padding:.5rem 1.3rem 1rem; overflow:auto; overscroll-behavior:contain; }
  fieldset,.source,footer { display:grid; grid-template-columns:minmax(0,1fr); gap:.9rem; min-width:0; border:none; padding:0; margin:0; }
  .source { padding:1rem; border-radius:1.15rem; background:var(--surface-container-low); }
  .columns { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:.9rem; }
  label:not(.check,.pick) { display:grid; gap:.35rem; min-width:0; font-weight:550; }
  input[type=text],textarea,select { width:100%; min-width:0; color:inherit; font-weight:400; font:inherit; font-size:1rem; padding:.55rem .8rem;
    border:1px solid var(--outline-variant); border-radius:.9rem; background:var(--surface-container-lowest); min-height:2.75rem; }
  textarea { resize:vertical; }
  input[type=checkbox],progress { accent-color:var(--primary); }
  .check input { min-width:1.1rem; min-height:1.1rem; }
  progress { width:100%; height:.35rem; }
  small { display:block; color:var(--on-surface-variant); font-size:.8rem; line-height:1.55; }
  ul { list-style:disc; padding-left:1.1rem; line-height:1.75; }
  .problem { color:var(--error); max-height:6.5rem; overflow:auto; }
  .pickers,.actions { flex-wrap:wrap; }
  .pick,button { border:0; color:var(--primary); font-weight:620; padding:.65rem 1rem; min-height:2.75rem; border-radius:2rem; cursor:pointer; }
  .pick { justify-content:center; position:relative; overflow:hidden; border:1px solid var(--outline-variant); }
  .pick input { position:absolute; inset:0; opacity:0; width:100%; cursor:pointer; }
  .pick:focus-within { outline:2px solid var(--primary); outline-offset:2px; }
  .primary { background:var(--primary); color:var(--on-primary); }
  button:disabled, fieldset:disabled .pick { opacity:.48; cursor:default; }
  footer { border-top:1px solid var(--outline-variant); padding:.8rem 1.3rem 1.15rem; }
  .actions { justify-content:flex-end; }
  @media(max-width:31rem) {
    .columns { grid-template-columns:minmax(0,1fr); }
    .scroll,header,footer { padding-inline:1rem; }
    button,.pick { padding-inline:.75rem; }
    .actions { gap:.3rem; }
  }
</style>
