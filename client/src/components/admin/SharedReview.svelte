<script lang="ts">
  import { onMount } from "svelte";
  import { request } from "@/services/api";
  import { getAdminText } from "@i18n/adminI18n";
  import { reviewText } from "@i18n/adminReview";
  import { documentFields } from "@utils/editor-tools";
  import { editorDocument } from "@utils/media-library";
  import { dialogExit, showModalDialog } from "@utils/modal-dialog";
  import { reviewDocument, type PostReview, type ReviewDocument } from "../../../../shared/post-review";
  import type { PostForm } from "@utils/post-review";
  import PublishReview from "./PublishReview.svelte";

  let {lang, form, live, token, manager, onclose, onload, onstatus, onpublish, onbusy}: {
    lang: string; form: PostForm; live: PostForm; token: string; manager: boolean;
    onclose: () => void; onload: (doc: ReviewDocument) => void;
    onstatus: (value?:PostReview["state"], saved?:boolean) => void;
    onpublish: () => void; onbusy: (value:boolean) => void;
  } = $props();
  const t = $derived(reviewText(lang));
  const ui = $derived(getAdminText(lang));
  const path = $derived("/admin/editor/reviews/" + form.id);
  let review = $state.raw<PostReview | null>(null);
  let loading = $state(true);
  let sending = $state(false);
  let failed = $state(false);
  let issue = $state("");
  let note = $state("");
  let notice = $state("");
  let comparing = $state(false);
  let reviewing = $state(false);
  const dirty = $derived.by(() => Object.keys(live).some(k=>form[k as keyof PostForm]!==live[k as keyof PostForm]));
  const matches = $derived(!!review && JSON.stringify(reviewDocument(form))===JSON.stringify(review.document)
    && Object.keys(live).every(k => (k in review!.document || form[k as keyof PostForm]===live[k as keyof PostForm])));
  const proposal = $derived(review ? {...live, ...review.document} : live);
  const canReview = $derived(manager && review?.state==="pending" && !review.stale && !!token);
  const canReplace = $derived(!review || review.mine || manager);
  const canSubmit = $derived(!!token && canReplace && !form.draft && (review?.state==="returned" ||
    JSON.stringify(documentFields(form))!==JSON.stringify(documentFields(live))) && (!matches || review?.stale || review?.state==="returned"));
  const abort = new AbortController();
  onMount(() => { void load(); return () => abort.abort(); });
  async function load() {
    loading=true;
    issue="";
    const res=await request(path, {signal:abort.signal});
    if (abort.signal.aborted) return;
    loading=false;
    failed=!res.success;
    if (!res.success) { issue=res.error || ui.writing.error; return; }
    review=res.review ? {...res.review, document:editorDocument(res.review.document)} : null;
    onstatus(review?.state);
  }
  function copy() {
    if (!review || (dirty && !confirm(t.overwrite))) return;
    onload(review.document);
    onclose();
  }
  async function change(action:"submit"|"discard"|"return"|"approve") {
    if (sending || loading || failed) return;
    const version=review?.version || "";
    let url=path, method="POST";
    let body:Record<string,unknown> | undefined = {version};
    if (action==="submit") {
      const doc=reviewDocument(form);
      if (!doc) {issue=t.invalid;return;}
      if (review && !confirm(t.replace)) return;
      method="PUT";
      body={version,editToken:token,document:doc};
    } else if (action==="discard") {
      if (!confirm(t.confirm)) return;
      url+="?version="+encodeURIComponent(version);
      method="DELETE"; body=undefined;
    } else if (action==="approve") {
      if (!canReview || (dirty && !matches)) return;
      url+="/approve";
      body={version,editToken:token,confirmPrivacy:true};
    } else {
      url+="/return";
      body={version,note};
    }
    issue=notice="";
    sending=true;
    onbusy(true);
    try {
      const res=await request(url,{method,body:body ? JSON.stringify(body) : undefined});
      if (abort.signal.aborted) return;
      if (!res.success) {
        failed=res.code==="REVIEW_CHANGED";
        issue=failed?t.reload:res.error || ui.writing.error;
        return;
      }
      if (action==="approve") { onpublish(); return; }
      if (action==="discard") { onstatus(); onclose(); return; }
      if (action==="submit") {onstatus("pending",true);notice=t.saved;}
      else note="";
      await load();
    } finally {sending=false; onbusy(false);}
  }
</script>

<dialog data-shared-review use:showModalDialog out:dialogExit aria-labelledby="shared-review-label"
  oncancel={e=>{e.preventDefault(); if(!sending)onclose();}}>
  <header>
    <h2 id="shared-review-label">{ui.overviewPanel.reviewTitle}</h2>
    <button type="button" class="m3-state-layer" data-dialog-close disabled={sending} onclick={onclose}>{ui.writing.close}</button>
  </header>
  <section aria-busy={loading || sending}>
    <p>{t.scope}</p><p>{t.note}</p>
    {#if issue}<p role="alert">{issue}</p>{/if}
    {#if notice}<p class="message" role="status">{notice}</p>{/if}
    {#if loading}<progress aria-label={ui.overviewPanel.reviewTitle}></progress>
    {:else if failed}<button type="button" onclick={load}>{ui.writing.retry}</button>
    {:else}
      {#if review}
        <article>
          <small>{ui.overviewPanel.reviewStatus[review.state]} · {review.author} · {new Date(review.updatedAt*1000).toLocaleString(lang.replace("_","-"))}</small>
          <h3>{review.document.title}</h3>
          {#if review.document.category || review.document.tags}<p>{[review.document.category,review.document.tags].filter(Boolean).join(" · ")}</p>{/if}
          {#if review.note}<p class="message">{t.answer} · {review.note}</p>{/if}
          {#if review.stale}<p role="alert">{t.stale}</p>{/if}
          <pre>{review.document.content.slice(0,400)}{review.document.content.length>400?"…":""}</pre>
          <div class="actions">
            <button type="button" class="m3-state-layer" disabled={sending || !token} onclick={()=>{ reviewing=false; comparing=true; }}>{t.compare}</button>
            <button type="button" class="m3-state-layer" disabled={sending || matches} onclick={copy}>{t.use}</button>
            {#if canReplace}<button type="button" class="m3-state-layer danger" disabled={sending} onclick={()=>change("discard")}>{t.discard}</button>{/if}
          </div>
        </article>
        {#if manager && review.state==="pending"}
          <label>{t.answer}<textarea rows="2" bind:value={note} maxlength="360"></textarea></label>
          <div class="actions">
            <button type="button" class="m3-state-layer" disabled={sending || !note.trim()} onclick={()=>change("return")}>{t.giveBack}</button>
            {#if canReview}
              <button type="button" class="m3-state-layer primary" disabled={sending || dirty && !matches}
                onclick={()=>{reviewing=true; comparing=true;}}>{t.accept}</button>
            {/if}
          </div>
          {#if dirty && !matches}<p role="alert">{t.noEdit}</p>{/if}
        {/if}
      {/if}
      {#if canReplace && token}
        <button type="button" class="submit m3-state-layer" disabled={!canSubmit || sending} onclick={()=>change("submit")}>
          {review?t.resubmit:t.send}
        </button>
      {/if}
    {/if}
  </section>
</dialog>
{#if comparing && review}
  <PublishReview {lang} form={proposal} {token} compareOnly={!reviewing}
    onclose={()=>comparing=false} onpublish={()=>{comparing=false;void change("approve");}} />
{/if}

<style>
  dialog { position:fixed; margin:auto; padding:0; max-height:88dvh; width:min(34rem,94vw); display:flex; flex-direction:column; border:none; border-radius:var(--shape-corner-xl,1.5rem); background:var(--surface); color:var(--on-surface); overflow:hidden; }
  dialog::backdrop { background:rgb(0 0 0 / .38); }
  header,.actions { display:flex; gap:.55rem; align-items:center; flex-wrap:wrap; justify-content:space-between; }
  header { background:var(--surface-container-low); padding:.7rem 1rem; }
  section { display:grid; gap:.8rem; grid-template-columns:minmax(0,1fr); padding:1rem 1.25rem 1.25rem; font-size:.88rem; line-height:1.65; overflow:auto; overscroll-behavior:contain; overflow-wrap:anywhere; }
  article { display:grid; gap:.5rem; grid-template-columns:minmax(0,1fr); background:var(--surface-container); padding:1rem; border-radius:1.1rem; }
  h2,h3 { font-size:1.05rem; font-weight:650; }
  small,pre { color:var(--on-surface-variant); }
  pre { white-space:pre-wrap; overflow-wrap:anywhere; max-height:11rem; overflow:auto; font:inherit; }
  .actions { justify-content:flex-end; }
  button { padding:.5rem .85rem; min-height:44px; background:var(--surface-container-high); color:var(--on-surface); border-radius:1.5rem; font-size:.84rem; }
  .message,.submit { background:var(--primary-container); color:var(--on-primary-container); }
  .primary { background:var(--primary); color:var(--on-primary); }
  .message,[role=alert] { padding:.65rem .9rem; border-radius:.9rem; }
  .danger,[role=alert] { color:var(--error); }
  button:disabled { opacity:.45; }
  textarea { display:block; font-size:1rem; width:100%; margin-top:.3rem; border:1px solid var(--outline-variant); border-radius:.8rem; padding:.55rem; background:var(--surface-container-low); }
</style>
