<script lang="ts">
  import { publicationCheck } from "./editions/preflight";
  import {toPostCheck} from "../../../../shared/publication-check";
  const check=publicationCheck();
  import { onMount } from "svelte";
  import { workspace } from "./workspace-context";
  import { getAdminText } from "@i18n/adminI18n";
  import { reviewText } from "@i18n/adminReview";
  import { editorDocument } from "@utils/media-library";
  import { dialogExit, showModalDialog } from "@utils/modal-dialog";
  import { reviewDocument, type PostReview, type Reviewer, type ReviewDocument } from "../../../../shared/post-review";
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
  const { request } = workspace();
  const path = $derived("/admin/editor/reviews/" + form.id);
  let review = $state.raw<PostReview | null>(null);
  let reviewers = $state.raw<Reviewer[]>([]);
  let selected = $state(0);
  const unavailable = $derived(!!selected && !reviewers.some(p=>p.id===selected));
  const reassigned = $derived(!!review && selected!==(review.reviewerId ?? 0));
  const canAssign = $derived(!review || review.canAssign);
  function reviewerName(person:Reviewer) {
    const key = "#" + person.id;
    return (person.name===key ? key : person.name+" · "+key) + (person.owner ? " · "+t.owner : "");
  }
  let loading = $state(true);
  let sending = $state(false);
  let failed = $state(false);
  let issue = $state("");
  let note = $state("");
  let notice = $state("");
  let comparing = $state(false);
  let reviewing = $state(false);
  const dirty = $derived.by(() => Object.keys(live).some(k=>form[k as keyof PostForm]!==live[k as keyof PostForm]));
  const draftText = $derived(reviewDocument(form));
  const written = $derived(JSON.stringify(draftText));
  const changed = $derived(!!draftText && written!==JSON.stringify(reviewDocument(live)));
  const sameText = $derived(!!review && written===JSON.stringify(review.document));
  const matches = $derived(sameText && Object.keys(live).every(k => k in review!.document || form[k as keyof PostForm]===live[k as keyof PostForm]));
  const proposal = $derived(review ? {...live, ...review.document} : live);
  const canDecide = $derived(manager && review?.state==="pending" && (review.canDecide ?? true));
  const canReview = $derived(canDecide && !review?.stale && !!token && !reassigned && !unavailable);
  const canReplace = $derived(!review || (review.canReplace ?? (review.mine || manager)));
  const canSubmit = $derived(!!token && canReplace && !form.draft && changed && !unavailable && (!sameText || review?.stale));
  const abort = new AbortController();
  onMount(() => { void load(); return () => abort.abort(); });
  async function load() {
    loading=true;
    issue="";
    const res=await request(path, {signal:abort.signal});
    if (abort.signal.aborted) return;
    loading=false;
    failed=!res.success;
    if (!res.success) {
      issue=res.code==="REVIEW_ASSIGNED" ? t.forbidden : res.error || ui.writing.error;
      if (res.code==="REVIEW_ASSIGNED") onstatus();
      return;
    }
    reviewers=res.reviewers ?? [];
    selected=res.review?.reviewerId ?? 0;
    review=res.review ? {...res.review, document:editorDocument(res.review.document)} : null;
    onstatus(review?.state);
  }
  function copy() {
    if (!review || (dirty && !confirm(t.overwrite))) return;
    onload(review.document);
    onclose();
  }
  async function change(action:"submit"|"discard"|"return"|"approve"|"assign") {
    if (sending || loading || failed) return;
    const version=review?.version || "";
    let url=path, method="POST";
    let body:Record<string,unknown> | undefined = {version};
    if (action==="submit") {
      if (!draftText) {issue=t.invalid;return;}
      if (!canSubmit) return;
      if (review && !confirm(t.replace)) return;
      method="PUT";
      body={version,editToken:token,document:draftText,reviewerId:selected || null};
    } else if (action==="assign") {
      if (!canAssign || !reassigned || unavailable || !confirm(t.confirmAssign)) return;
      url+="/assign";
      body={version,reviewerId:selected || null};
    } else if (action==="discard") {
      if (!confirm(t.confirm)) return;
      url+="?version="+encodeURIComponent(version);
      method="DELETE"; body=undefined;
    } else if (action==="approve") {
      if (!canReview || (dirty && !matches)) return;
      url+="/approve";
      body={version,editToken:token,confirmPrivacy:true};
    } else {
      if (!canDecide || reassigned || unavailable || !note.trim()) return;
      url+="/return";
      body={version,note};
    }
    issue=notice="";
    sending=true;
    onbusy(true);
    try {
      if (action==="approve" && !await check(toPostCheck(proposal)))return;
      const res=await request(url,{method,body:body ? JSON.stringify(body) : undefined});
      if (abort.signal.aborted) return;
      if (!res.success) {
        failed=["REVIEW_CHANGED","REVIEW_ASSIGNED","REVIEWER_UNAVAILABLE"].includes(res.code);
        issue=res.code==="REVIEW_ASSIGNED" ? t.forbidden : res.code==="REVIEWER_UNAVAILABLE" ? t.unavailable
          : failed ? t.reload : res.error || ui.writing.error;
        return;
      }
      if (action==="approve") { onpublish(); return; }
      if (action==="discard") { onstatus(); onclose(); return; }
      if (action==="submit") {onstatus("pending",true);notice=t.saved;}
      else if (action==="assign") notice=t.assigned;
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
    {#if issue}<p role="alert">{issue}</p>{/if}
    {#if notice}<p class="message" role="status">{notice}</p>{/if}
    {#if loading}<progress aria-label={ui.overviewPanel.reviewTitle}></progress>
    {:else if failed}<button type="button" onclick={load}>{ui.writing.retry}</button>
    {:else}
      <div class="assignment">
        <label>
          <strong>{t.reviewer}</strong>
          <select data-reviewer bind:value={selected} disabled={sending || !canAssign}>
            <option value={0}>{t.open}</option>
            {#if review?.reviewerId && !reviewers.some(p=>p.id===review?.reviewerId)}
              <option value={review.reviewerId} disabled>{t.missing} · #{review.reviewerId}</option>
            {/if}
            {#each reviewers as person (person.id)}
              <option value={person.id}>{reviewerName(person)}</option>
            {/each}
          </select>
        </label>
        <p>{selected ? t.limited : t.scope}</p>
        {#if unavailable && canAssign}<p role="alert">{t.unavailable}</p>{/if}
        {#if reassigned && canAssign}
          <button class="m3-state-layer primary" type="button" disabled={sending || unavailable} onclick={()=>change("assign")}>{t.assign}</button>
        {/if}
      </div>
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
        {#if canDecide && !reassigned && !unavailable}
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
        <p class="help">{t.note}</p>
        {#if review?.state==="returned" && !canSubmit && !unavailable}<p class="message">{t.returnedHelp}</p>{/if}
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
  .assignment { display:grid; gap:.45rem; grid-template-columns:minmax(0,1fr); }
  .assignment label { display:flex; flex-wrap:wrap; gap:.65rem; align-items:center; }
  select { min-height:44px; padding:.5rem .8rem; border-radius:.9rem; min-width:0; flex:1 0 10rem; max-width:100%; font-size:1rem; color:var(--on-surface); background:var(--surface-container-low); border:1px solid var(--outline-variant); }
  .assignment p,.help { color:var(--on-surface-variant); font-size:.82rem; }
  .assignment button { justify-self:end; }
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
