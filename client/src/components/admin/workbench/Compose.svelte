<script lang="ts">
  import { tick } from "svelte";
  import { selectionMotion } from "@utils/selection-motion";
  import { reviewDraft, writingDraft } from "@utils/workbench-draft";
  import { undoText } from "@i18n/adminUndo";
  import { workText } from "@i18n/workbench";
  import { getAdminEntryText } from "@i18n/admin-entry";
  import { workbench, type Target } from "@utils/workbench";
  import { isWriting, canRunDirect, memberActions, validAmount, memberApplicable, type WorkInput, type WorkKind,
    type MemberAction, type WorkProgress, type WorkStats } from "../../../../../shared/workbench";
  import Mark from "./Mark.svelte";
  let { lang,stats,running,active,blocked,submit,inFlight,canceling,cancelPending }:{
    inFlight:WorkProgress["task"];canceling:boolean;cancelPending:()=>void;
    lang:string;stats:WorkStats;running:boolean;active:boolean;blocked:boolean;submit:(task:WorkInput,direct:boolean)=>Promise<boolean>;
  }=$props();
  const t=$derived(workText(lang));
  const u=$derived(undoText(lang));
  const sections=["article","moment","comment","member"] as const;
  let kind=$state<WorkKind>("article");
  const briefs=$state({article:writingDraft(),moment:writingDraft()});
  let instruction=$state(""), targetPreview=$state(false);
  const writing=$derived(kind==="moment"?"moment":"article");
  const draft=$derived(briefs[writing]);
  const previewOnly=$derived(isWriting(kind) ? draft.previewOnly : targetPreview);
  function setPreview(value:boolean) {
    if (isWriting(kind)) draft.previewOnly=value;
    else targetPreview=value;
  }
  export function reviewAuthorization() {
    reviewDraft(briefs.article);
    reviewDraft(briefs.moment);
    if (selected) targetPreview=true;
  }
  let action=$state<MemberAction|"suggest">("suggest");
  let points=$state(10), days=$state(1);
  let search=$state(""), term=$state(""), revision=$state(0);
  let targets=$state<Target[]>([]),selected=$state<Target>();
  let working=$state(false),failed=$state(false),more=$state(false);
  let controller:AbortController|undefined;
  let field=$state<HTMLTextAreaElement>();
  let searchField=$state<HTMLInputElement>();
  const amount=$derived(action==="points"?points:action==="mute"?days:0);
  const rules=$derived(stats.policy);
  const auto=$derived(active && canRunDirect(kind,rules) && (kind!=="member" || action!=="suggest"));
  const direct=$derived(auto && !previewOnly);
  const available=$derived(stats.used<rules.dailyLimit);
  const account=$derived(kind==="member" && selected && "points" in selected ? selected : null);
  const possible=$derived(!account || action==="suggest" || (validAmount(action,amount) && memberApplicable(account,action,amount)));
  const ready=$derived(active && !blocked && available && !running && (isWriting(kind) ? !!draft.text.trim() :
    account ? !!instruction.trim() && possible : kind!=="member" && !!selected));

  async function list(type:WorkKind,q:string,tail?:number) {
    controller?.abort();
    const request=controller=new AbortController();
    failed=false;
    working=true;
    try {
      const page=await workbench.targets(type,q,tail,request.signal);
      if (request.signal.aborted) return;
      targets=tail ? [...targets,...page.items] : page.items;
      more=page.more;
    } catch {
      if (!request.signal.aborted) failed=true;
    } finally {
      if (!request.signal.aborted) working=false;
    }
  }
  $effect(()=>{
    const type=kind;
    void revision;
    targets=[]; more=false;
    if (active && !isWriting(type)) void list(type,term);
    else working=false;
    return ()=>controller?.abort();
  });

  function discardInstruction() {
    if (instruction.trim() && !window.confirm(getAdminEntryText(lang).discardEdits)) return false;
    instruction="";
    return true;
  }
  function select(type:WorkKind) {
    if (type===kind || !discardInstruction()) return;
    selected=undefined;
    term=search="";
    targetPreview=false;
    kind=type;
  }
  function choose(target?:Target) {
    if (!discardInstruction()) return;
    selected=target;
    targetPreview=false;
    action="suggest";
    points=10;
    days=1;
    if (!target || kind==="member") void tick().then(()=> (target?field:searchField)?.focus({preventScroll:true}));
  }
  export function hasChanges() {
    return !!(briefs.article.text.trim() || briefs.moment.text.trim() || instruction.trim());
  }
  async function send() {
    if (!ready) return;
    let input:WorkInput;
    if (kind==="article" || kind==="moment") input={kind,prompt:draft.text.trim(),publish:draft.publish};
    else if (!selected) return;
    else if (kind==="member") input={kind,targetId:selected.id,action,amount,prompt:instruction.trim()};
    else input={kind,targetId:selected.id};
    const sent=await submit(input,direct);
    if (sent) {
      if (isWriting(input.kind)) briefs[input.kind]=writingDraft();
      else { instruction=""; choose(); revision++; }
    }
  }
</script>
<section class="wb-compose wb-stack" aria-label={t.tools}>
  <div class="wb-row"><h2>{t.tools}</h2><span class="wb-hint"><Mark name="shield" size={16}/>{!active ? t.off : direct ? t.directRun : t.reviewFirst}</span></div>
  <div class="wb-tabs relative" use:selectionMotion={kind} role="group" aria-label={t.tools}>
    {#each sections as type}
      <button type="button" class="m3-state-layer" aria-pressed={kind===type || (type==="comment" && kind==="queue")}
        disabled={running} onclick={()=>select(type)}><Mark name={type} size={19}/>{t[type]}</button>
    {/each}
  </div>
  {#if !isWriting(kind)}
    {#if kind!=="member"}
      <div role="group" class="wb-filter relative" use:selectionMotion={kind} aria-label={t.comment}>
        {#each ["comment","queue"] as tab}
          <button type="button" class="m3-state-layer" disabled={running} aria-pressed={tab===kind}
            onclick={()=>select(tab==="queue"?"queue":"comment")}>{tab==="queue"?t.queue:t.live}</button>
        {/each}
      </div>
    {/if}
    {#if selected}
      <div class="wb-selected">
        <div class="wb-row">
          <strong>{selected.name||t.visitor} <span>#{selected.id}</span></strong>
          <button type="button" class="wb-link m3-state-layer" onclick={()=>choose()} disabled={running}>{t.change}</button>
        </div>
        {#if "content" in selected}
          <small>{selected.source}</small>
          <p class="wb-quote">{selected.content}</p>
        {:else}
          <small>{selected.status==="banned"?t.banned:t.active} · {t.balance} {selected.points}</small>
        {/if}
      </div>
    {:else if active}
      <form class="wb-search" onsubmit={e=>{e.preventDefault();term=search.trim();revision++;}}>
        <input type="search" bind:this={searchField} maxlength="80" bind:value={search} aria-label={t.search}
          placeholder={kind==="member" ? t.findMember : t.findComment}/>
        <button class="m3-state-layer wb-soft" type="submit" aria-busy={working} disabled={working}>{t.search}</button>
      </form>
      <div class="wb-targets" aria-label={t.target} role="group" aria-busy={working}>
        {#each targets as candidate (candidate.id)}
          <button type="button" class="m3-state-layer wb-target" onclick={()=>choose(candidate)}>
            <span><b>{candidate.name||t.visitor} · #{candidate.id}</b>
            {#if "content" in candidate}<small>{candidate.content}</small><small>{candidate.source}</small>
            {:else}<small>{candidate.status==="banned"?t.banned:t.active} · {t.balance} {candidate.points}</small>{/if}</span>
            <Mark name="go" size={16}/>
          </button>
        {/each}
        {#if working}<small role="status">{t.loading}</small>
        {:else if failed}<button class="wb-link m3-state-layer" type="button" onclick={()=>revision++}>{t.retry}</button>
        {:else if !targets.length}<p>{kind==="member" || term?t.noTarget:t.noCandidates}</p>
        {:else if more}<button type="button" class="wb-link m3-state-layer" onclick={()=>list(kind,term,targets.at(-1)?.id)}>{t.more}</button>{/if}
      </div>
    {/if}
    {#if kind!=="member"}<small>{t.reviewHint}</small>{/if}
  {/if}
  <form class="wb-stack" onsubmit={e=>{e.preventDefault();void send();}}>
    <fieldset disabled={running} class="wb-stack">
      {#if isWriting(kind)}
        <label class="wb-field">{t.brief}
          <textarea maxlength="4000" rows="7" bind:value={draft.text} required placeholder={kind==="moment"?t.whatMoment:t.what}></textarea>
          <small class="wb-count">{draft.text.length} / 4000</small>
        </label>
        <small class="wb-writing-hint"><Mark name="model" size={15}/>{kind==="moment"?t.momentHint:t.articleHint}</small>
        <div class="wb-row">
          <b>{t.destination}</b>
          <select aria-label={t.destination} bind:value={draft.publish}>
            <option value={false}>{t.draft}</option><option value={true}>{t.publish}</option>
          </select>
        </div>
      {:else if account}
        <label class="wb-field">{t.instruction}
          <textarea bind:this={field} rows="3" maxlength="600" required bind:value={instruction} placeholder={t.how}></textarea>
        </label>
        <label class="wb-field">{t.action}
          <select bind:value={action}>
            <option value="suggest">{t.suggest}</option>
            {#each memberActions as op}
              <option value={op} disabled={op!=="points" && !memberApplicable(account,op,1)}>{t[op]}</option>
            {/each}
          </select>
        </label>
        {#if action==="points"}
          <label class="wb-field">{t.amount}
            <input type="number" min="-1000" max="1000" step="1" bind:value={points} required/>
          </label>
          {#if possible}<strong>{t.balance} {account.points} → {account.points+points}</strong>{/if}
        {:else if action==="mute"}
          <label class="wb-field">{t.duration}
            <select bind:value={days}>{#each [1,7,30] as n}<option value={n}>{n} {t.days}</option>{/each}</select>
          </label>
        {/if}
        {#if !possible}<p role="alert" class="wb-warning">{t.invalid}</p>{/if}
      {/if}
      {#if auto && (isWriting(kind) || selected)}
        <label class="wb-check"><input type="checkbox" checked={direct} onchange={e=>setPreview(!e.currentTarget.checked)}/><span>{t.direct}<small>{t.directNote}</small></span></label>
      {/if}
    </fieldset>
    {#if active && !available}<p role="status" class="wb-warning">{t.quota}</p>{/if}
    {#if running}
      <div class="wb-selected wb-row wb-watch" data-work-progress>
        <div role="status">
          <b>{#if inFlight}#{inFlight.id} · {/if}{canceling ? u.cancelWait : !inFlight ? u.preparing :
            inFlight.state==="running" ? u.working : inFlight.state==="ready" && inFlight.auto ? u.deciding : t[inFlight.state]}</b>
          <small>{u.waitingResult}</small>
        </div>
        {#if inFlight?.state==="running"}
          <button type="button" class="wb-soft m3-state-layer" disabled={canceling || blocked} onclick={cancelPending}>{t.cancel}</button>
        {/if}
        <progress aria-label={u.stages}></progress>
      </div>
    {/if}
    <div class="wb-end">
      <button type="submit" class="wb-primary m3-state-layer" disabled={!ready} aria-busy={running}>
        {running?t.inProgress:direct?isWriting(kind)?(draft.publish?t.runPublish:t.runDraft):t.directRun:isWriting(kind)?t.preview:t.decide}
        <Mark name="next"/>
      </button>
    </div>
  </form>
</section>
