<script lang="ts">
  import { undoText } from "@i18n/adminUndo";
  import { workText } from "@i18n/workbench";
  import { localTime, type Command } from "@utils/workbench";
  import { readerPath, writingPath } from "@utils/writing-page";
  import { isWriting, recoveryTime, workLifetime, type WorkDetail } from "../../../../../shared/workbench";
  import Mark from "./Mark.svelte";
  let { lang,info,running,active,decide,close }:{
    lang:string;info:WorkDetail;running:boolean;active:boolean;decide:(command:Command)=>void;close:()=>void;
  }=$props();
  const u=$derived(undoText(lang));
  let reviewing=$state<number|null>(null);
  const t=$derived(workText(lang));
  const job=$derived(info.job);
  const page=$derived(isWriting(job.kind) && job.targetId && (job.slug || job.title) ?
    {kind:job.kind==="article"?"post" as const:"moment" as const,id:job.targetId}:null);
  const reader=$derived(page && job.published && job.action==="publish" ? readerPath(page,job.slug,lang):null);
</script>

<section class="wb-stack wb-detail" aria-label={t.detail} data-detail={job.id} aria-busy={running}>
  <div class="wb-row">
    <h2>{t.detail} <span>#{job.id}</span></h2>
    <button type="button" class="m3-state-layer wb-icon" onclick={close} disabled={running} aria-label={t.close}><Mark name="close"/></button>
  </div>
  <div class="wb-row">
    <h3>{t[job.kind]} · {t[job.action]}{#if job.amount} {job.amount>0 && job.action==="points"?"+":""}{job.amount}{job.action==="mute"?t.days:""}{/if}</h3>
    <span class="wb-state" data-state={job.stale?"expired":job.state}>{job.auto?t.auto+" · ":""}{job.stale?t.expired:info.reversal?u.undone:t[job.state]}</span>
  </div>
  <ol class="wb-steps" aria-label={u.stages}>
    <li><b>{u.created}</b><small>{localTime(job.createdAt,lang)} · {job.author || "—"}</small></li>
    <li><b>{job.stale?t.expired:info.reversal?t.done:t[job.state]}</b>
      {#if job.finishedAt}<small>{localTime(job.finishedAt,lang)}{#if job.operator} · {job.operator}{/if}</small>{/if}
    </li>
    {#if info.reversal}
      <li><b>{u.undone}</b><small>{localTime(info.reversal.createdAt,lang)} · {info.reversal.operator || "—"}</small></li>
    {/if}
  </ol>
  {#if info.article}
    <div class="wb-article">
      <h3>{info.article.title}</h3>
      <small>{info.article.category} · {info.article.tags.map(tag=>"#"+tag).join(" ")}</small>
      <p>{info.article.description}</p>
      <div>{info.article.content}</div>
    </div>
  {:else if info.moment}
    <div class="wb-article">
      <h3>{info.moment.mood} {info.moment.category}</h3>
      <small>{info.moment.tags.map(tag=>"#"+tag).join(" ")}</small>
      <div>{info.moment.content}</div>
    </div>
  {:else if page}
    <h3>{job.title}</h3>
    {#if info.taxonomy}
      <small>{[info.taxonomy.category,...info.taxonomy.tags.map(s=>"#"+s),job.published?t.publish:t.draft].filter(Boolean).join(" · ")}</small>
    {/if}
    <div class="wb-line">
      <a class="m3-state-layer wb-soft" href={writingPath(page,"?lang="+lang)} data-no-swup>
        {t.edit}<Mark name="arrow" size={15}/></a>
      {#if reader}<a class="m3-state-layer wb-primary" href={reader} data-no-swup>{job.kind==="moment"?t.readMoment:t.read}<Mark name="arrow" size={15}/></a>{/if}
    </div>
  {:else if info.comment}
    <div class="wb-selected">
      <b>{info.comment.name || t.visitor} · #{info.comment.id}</b>
      <small>{info.comment.source}</small>
      <p class="wb-quote">{info.comment.content}</p>
    </div>
  {:else if info.member}
    <div class="wb-selected">
      <b>{info.member.name} · #{info.member.id}</b>
      <small>{info.member.status==="banned"?t.banned:t.active} · {t.balance} {info.member.points}
        {#if job.state==="ready" && job.action==="points" && !job.stale} → {info.member.points+job.amount}{/if}
      </small>
      {#if info.member.mutedUntil}<small>{t.muted} {localTime(info.member.mutedUntil,lang)}</small>{/if}
    </div>
  {/if}
  {#if job.reason!=="none"}
    <p class:wb-warning={job.state==="failed"}>{t[job.reason]} {job.confidence!=null?job.confidence+"%":""}</p>
  {/if}
  {#if job.state==="ready"}
    {#if job.stale || !active}
      <p role="alert" class="wb-warning">{job.stale ? t.stale : t.paused}</p>
    {:else}
      <small>{t.validUntil} {localTime(job.createdAt+workLifetime,lang)}</small>
    {/if}
  {/if}
  {#if job.recoverable && job.finishedAt}
    <small>{t.recovery} {localTime(job.finishedAt+recoveryTime,lang)}</small>
  {/if}
  {#if job.undoUntil && job.state==="done"}
    <div class="wb-selected wb-stack" aria-live="polite">
      <b>{u.until} {localTime(job.undoUntil,lang)}</b>
      {#if reviewing===job.id}
        {#if isWriting(job.kind)}<p>{u.writing}</p>
        {:else if info.member}
          {#if job.action==="points"}
            <p>{u.points} · {t.balance} {info.member.points} → {info.member.points-job.amount}</p>
          {:else if job.action==="mute"}<p>{u.mute}</p>
          {:else if job.action==="unmute" && info.previousMuteUntil}<p>{u.unmute} {localTime(info.previousMuteUntil,lang)}</p>
          {:else}<p>{job.action==="ban"?t.banned:t.active} → {job.action==="ban"?t.active:t.banned} · {u.session}</p>{/if}
        {/if}
      {/if}
      <small>{u.later}</small>
    </div>
  {/if}
  <div class="wb-end">
    {#if job.state==="running" || job.state==="ready"}
      <button type="button" class="wb-soft m3-state-layer" disabled={running} onclick={()=>decide("cancel")}>{t.cancel}</button>
      {#if job.state==="ready" && !job.stale && active}
        {#if job.action==="publish"}
          <button type="button" class="wb-soft m3-state-layer" disabled={running} onclick={()=>decide("draft")}>{t.draft}</button>
        {/if}
        <button type="button" class="wb-primary m3-state-layer" disabled={running} aria-busy={running} onclick={()=>decide("approve")}>
          <Mark name="confirm"/>{job.action==="publish"?t.publish:t.approve}
        </button>
      {/if}
    {:else if job.undoUntil && job.state==="done"}
      {#if reviewing===job.id}
        <button type="button" class="wb-soft m3-state-layer" disabled={running} onclick={()=>reviewing=null}>{u.back}</button>
        <button type="button" class="wb-primary m3-state-layer" disabled={running} aria-busy={running} onclick={()=>decide("undo")}>
          <Mark name="confirm"/>{u.confirm}
        </button>
      {:else}
        <button type="button" class="wb-soft m3-state-layer" disabled={running} onclick={()=>reviewing=job.id}>{u.review}</button>
      {/if}
    {:else if job.recoverable}
      <button type="button" class="wb-primary m3-state-layer" disabled={running} aria-busy={running} onclick={()=>decide("restore")}>
        {job.kind==="queue"?t.restoreQueue:t.restore}
      </button>
    {:else}
      <button type="button" class="m3-state-layer wb-soft" disabled={running} onclick={close}>{t.newTask}</button>
    {/if}
  </div>
</section>
