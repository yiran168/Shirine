<script lang="ts">
  import { untrack } from "svelte";
  import { editableRules, keepRuleEdits } from "@utils/workbench-draft";
  import { workText } from "@i18n/workbench";
  import { modePolicy, workModes, type WorkMode, type WorkPolicy, type WorkStats } from "../../../../../shared/workbench";
  import Mark from "./Mark.svelte";
  let { lang,stats,saving,save,close }:{lang:string;stats:WorkStats;saving:boolean;save:(fields:WorkPolicy)=>void;close:()=>void}=$props();
  const t=$derived(workText(lang));
  let baseline=$state.raw(untrack(()=>editableRules(stats.policy)));
  let fields=$state(untrack(()=>({...baseline})));
  let consent=$state(false), conflict=$state(false);
  export function hasChanges() {
    return conflict || consent || JSON.stringify(fields)!==JSON.stringify(baseline);
  }
  // Preserve the original for a three-way merge until the user chooses.
  export function receive(latest:WorkPolicy) {
    if (hasChanges()) {
      consent=false;
      conflict=true;
    } else reset(latest,false);
  }
  function reset(latest:WorkPolicy,keep:boolean) {
    const next=editableRules(latest);
    fields=keep ? keepRuleEdits(baseline,fields,latest) : {...next};
    baseline=next;
    conflict=consent=false;
  }
  function summary(policy:WorkPolicy) {
    const allowed=[policy.comments && t.comment,policy.articles && t.article,policy.articles && t.moment,policy.members && t.member].filter(Boolean);
    return [policy.enabled?t[policy.mode]:t.off,t.limit+" "+policy.dailyLimit,...allowed,policy.comments && policy.threshold+"%"].filter(Boolean).join(" · ");
  }
  const notes=$derived({confirm:t.confirmHint,review:t.reviewModeHint,full:t.fullHint});
  function choose(mode:WorkMode) {
    Object.assign(fields,modePolicy(mode));
    consent=false;
  }
  const options=$derived([
    ["comments",t.autoComment,t.autoCommentNote],["articles",t.autoArticle,t.autoArticleNote],["members",t.autoMember,t.autoMemberNote]
  ] as const);
</script>
<form class="wb-rules wb-stack" onsubmit={e=>{e.preventDefault();if(!saving && !conflict && consent && stats.configured && fields.version===stats.policy.version) save({...fields});}}>
  <div class="wb-row">
    <h2><Mark name="controls"/>{t.runbook}</h2>
    <button type="button" class="m3-state-layer wb-icon" onclick={close} aria-label={t.close} disabled={saving}><Mark name="close"/></button>
  </div>
  <div class="wb-model">
    <Mark name="model" size={25}/>
    <div><b>{stats.model}</b><small>{stats.origin}</small></div>
    <a class="wb-link" data-no-swup href={`/admin/?lang=${lang}#ai-service`}>{t.setup}<Mark name="arrow" size={15}/></a>
  </div>
  {#if !stats.configured}
    <p class="wb-warning">{t.configure}</p>
  {:else if stats.policy.enabled && !stats.matched}
    <p class="wb-warning">{t.rebind}</p>
  {/if}
  {#if conflict}
    <div class="wb-rule-conflict" role="alert">
      <strong>{t.ruleChanged}</strong>
      <small>{t.latest} · {summary(stats.policy)}</small>
      <small>{t.proposed} · {summary(keepRuleEdits(baseline,fields,stats.policy))}</small>
      <div class="wb-line">
        <button type="button" class="m3-state-layer wb-soft" disabled={saving} onclick={()=>reset(stats.policy,false)}>{t.useLatest}</button>
        <button type="button" class="m3-state-layer wb-soft" disabled={saving} onclick={()=>reset(stats.policy,true)}>{t.keepEdits}</button>
      </div>
    </div>
  {/if}
  <p class="wb-caption">{t.disclosure}</p>
  <fieldset disabled={!stats.configured || saving || conflict} class="wb-stack" onchange={() => consent=false}>
    <label class="wb-field" for="wb-limit">{t.limit}</label>
    <div class="wb-quantity">
      <input type="number" required id="wb-limit" min="1" max="500" step="1" bind:value={fields.dailyLimit}/>
      <small>{t.limitNote}</small>
    </div>
    <h3 id="wb-mode">{t.mode}</h3>
    <div class="wb-modes" role="radiogroup" aria-labelledby="wb-mode">
      {#each workModes as mode}
        <label class="m3-state-layer" class:wb-picked={fields.mode===mode}>
          <input type="radio" name="mode" value={mode} aria-label={t[mode]} checked={fields.mode===mode} onchange={()=>choose(mode)}/>
          <span><b>{t[mode]}</b><small>{notes[mode]}</small></span>
        </label>
      {/each}
    </div>
    {#if fields.mode!=="confirm"}
    {#if fields.mode==="full"}<h3>{t.automatic}</h3>{/if}
    <div class="wb-group">
      {#each options as item (item[0])}
        {#if fields.mode==="full" || item[0]==="comments"}
        <div>
          <label class="wb-switch">
            <span><b>{item[1]}</b><small>{item[2]}</small></span>
            <input type="checkbox" disabled={fields.mode==="review"} role="switch" bind:checked={fields[item[0]]} aria-label={item[1]}/>
          </label>
          {#if item[0]==="comments" && fields.comments}
            <label class="wb-threshold">
              <span>{t.threshold} <b>{fields.threshold}%</b></span>
              <input type="range" min="80" max="100" step="1" bind:value={fields.threshold}/>
            </label>
          {/if}
        </div>
        {/if}
      {/each}
    </div>
    {/if}
  </fieldset>
  {#if stats.configured}
    {#if stats.policy.version}<small>{t.policyNote}</small>{/if}
    <label class="wb-check"><input type="checkbox" required bind:checked={consent} disabled={saving || conflict}/>{t.confirmRules}</label>
    <div class="wb-end">
      <button type="submit" class="wb-primary m3-state-layer" disabled={conflict || !consent || saving} aria-busy={saving}>
        <Mark name="confirm"/>{stats.policy.enabled ? t.apply : t.enable}
      </button>
    </div>
  {/if}
</form>
