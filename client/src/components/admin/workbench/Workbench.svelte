<script lang="ts">
  import { onMount, tick } from "svelte";
  import { workText } from "@i18n/workbench";
  import { workspaceText } from "@i18n/workspace";
  import { watchGlass } from "@utils/glass";
  import { panelChange } from "@utils/motion";
  import { workbench, type Command } from "@utils/workbench";
  import type { WorkInput,WorkDetail,WorkPolicy,WorkStats } from "../../../../../shared/workbench";
  import Activity from "./Activity.svelte";
  import Compose from "./Compose.svelte";
  import Details from "./Details.svelte";
  import Rules from "./Rules.svelte";
  import Mark from "./Mark.svelte";
  import "./workbench.css";
  let {lang}:{lang:string}=$props();
  const t=$derived(workText(lang));
  const title=$derived(workspaceText(lang).ai);
  let stats=$state<WorkStats>(), info=$state<WorkDetail>();
  let revision=$state(0),actionRunning=$state(false), saving=$state(false), running=$state(false), loading=$state(true);
  let error=$state(""), status=$state<"saved"|"stopped"|"">("");
  let settings=$state(false);
  const active=$derived(!!(stats?.policy.enabled && stats.matched && stats.configured));
  let pane=$state<HTMLDivElement>();
  let scroller:HTMLElement;
  let loadId=0,detailId=0;
  let retryKey="",signature="";
  const display=$derived(settings ? "rules" : info ? "detail-"+info.job.id : active ? "create" : "intro");

  function notice(err:unknown) {
    const key=err instanceof Error?err.message:"";
    error=key==="WORKSPACE_FORBIDDEN" ? t.forbidden : Object.hasOwn(t,key) ? t[key as keyof typeof t] : t.unavailable;
    void tick().then(()=>scroller?.querySelector<HTMLElement>(".wb-error")?.focus());
  }

  async function reload(clear=true) {
    const id=++loadId;
    if (clear) {error="";status="";}
    loading=true;
    try {
      const current=await workbench.status();
      if (id!==loadId) return;
      stats=current;
      revision++;
      if (info && !actionRunning) void open(info.job.id,false);
    } catch(err) {if (id===loadId) notice(err);}
    finally {if (id===loadId) loading=false;}
  }

  function moveFocus() {
    void tick().then(()=>{
      if (!pane?.isConnected) return;
      pane.focus({preventScroll:true});
      const distance=pane.getBoundingClientRect().top-scroller.getBoundingClientRect().top;
      if (distance<0 || distance>scroller.clientHeight*.55) scroller.scrollBy({top:distance-14,behavior:"instant"});
    });
  }
  function showRules(show:boolean) {
    detailId++;
    error="";status="";
    info=undefined;
    settings=show;
    moveFocus();
  }
  async function save(fields:WorkPolicy) {
    if (!stats || saving) return;
    saving=true;
    status=""; error="";
    try {
      const updated=await workbench.save(fields,stats);
      loadId++;detailId++;
      loading=false;
      stats=updated;
      settings=false;
      info=undefined;
      status=fields.enabled?"saved":"stopped";
      revision++;
      moveFocus();
    } catch(err) {
      notice(err);
      void reload(false);
    } finally {saving=false;}
  }

  async function open(id:number,focus=true) {
    if (actionRunning || saving) return;
    if (focus) {status="";error="";}
    const version=++detailId;
    try {
      const selected=await workbench.job(id);
      if (version!==detailId) return;
      info=selected;
      settings=false;
      if(focus) moveFocus();
    } catch(err){if(version===detailId)notice(err);}
  }

  async function submit(input:WorkInput,direct:boolean) {
    if (!stats || running || actionRunning || saving || !active) return false;
    status="";error="";
    running=true;
    const version=++detailId;
    const key=JSON.stringify([input,direct,stats.policy.version]);
    if (!retryKey || signature!==key) retryKey=crypto.randomUUID();
    signature=key;
    try {
      const result=await workbench.run(input,stats.policy.version,direct,retryKey);
      retryKey=signature="";
      if (version===detailId) {info=result;moveFocus();}
      return result.job.state!=="failed" && result.job.reason!=="conflict" && result.job.reason!=="declined";
    } catch(err) {
      notice(err);
      return false;
    } finally {
      running=false;
      void reload(false);
    }
  }
  async function decide(command:Command) {
    if (actionRunning || !info || saving) return;
    status="";error="";
    actionRunning=true;
    const id=info.job.id;
    const version=++detailId;
    try {
      const updated=await workbench.decide(id,command);
      if(version===detailId) {info=updated;moveFocus();}
    } catch(err){notice(err);}
    finally {actionRunning=false; void reload(false);}
  }
  onMount(()=>{
    void reload();
    return watchGlass();
  });
</script>

<main data-ai-workspace data-admin-scroll bind:this={scroller}>
  <div class="wb-wrap">
    <div class="wb-line wb-top">
      <a data-no-swup class="wb-link m3-state-layer" href={`/admin/?lang=${lang}`}><Mark name="home" size={16}/>{t.home}</a>
      <span class="wb-hint"><Mark name="shield" size={16}/>{t.adminOnly}</span>
    </div>
    <div class="wb-row wb-heading">
      <h1>{title}</h1>
      <div class="wb-line">
        {#if stats}
          {#if stats.policy.enabled}
            <button type="button" class="m3-state-layer wb-soft" disabled={saving}
              onclick={()=>stats && save({...stats.policy,enabled:false})}><Mark name="pause" size={16}/>{t.pause}</button>
          {/if}
          <button type="button" aria-expanded={settings} class="m3-state-layer wb-soft" disabled={saving || actionRunning}
            onclick={()=>showRules(!settings)}><Mark name="controls"/>{t.runbook}</button>
        {/if}
        <button type="button" class="m3-state-layer wb-icon" aria-label={t.refresh} disabled={loading || saving}
          aria-busy={loading} onclick={()=>reload()}><Mark name="refresh"/></button>
      </div>
    </div>
    {#if error}
      <div class="wb-row wb-warning wb-error" role="alert" tabindex="-1">
        <span>{error}</span><button class="m3-state-layer wb-link" type="button" onclick={()=>reload()}>{t.refresh}</button>
      </div>
    {:else if status}
      <p class="wb-notice" role="status"><Mark name="confirm"/>{t[status]}</p>
    {/if}
    {#if stats}
      <section class="wb-summary" aria-label={t.model} data-glass-panel>
        <div class="wb-current">
          <span class="wb-badge"><Mark name="model" size={24}/></span>
          <div>
            <b>{stats.model}</b>
            <small><i class:enabled={active}></i>{active?t[stats.policy.mode]:t.off} · {stats.origin}</small>
          </div>
        </div>
        <dl>
          <div><dt>{t.today}</dt><dd>{stats.used} <span>/ {stats.policy.dailyLimit}</span></dd></div>
          <div><dt>{t.pending}</dt><dd>{stats.pending}</dd></div>
          <div><dt>{t.completed}</dt><dd>{stats.completed}</dd></div>
          <div><dt>{t.issues}</dt><dd>{stats.failed}</dd></div>
        </dl>
      </section>
      <div class="wb-columns">
        <div class="wb-pane" bind:this={pane} tabindex="-1" data-glass-panel use:panelChange={display}>
          {#if active}
            <div hidden={display!=="create"} inert={display!=="create"}>
              <Compose {stats} {lang} {running} {submit}/>
            </div>
          {/if}
          {#if settings}
            {#key stats.policy.version}
              <Rules {stats} {lang} {save} {saving} close={()=>showRules(false)}/>
            {/key}
          {:else if info}
            <Details {info} {lang} {active} {decide} running={actionRunning} close={()=>showRules(false)}/>
          {:else if !active}
            <div class="wb-start wb-stack">
              <span class="wb-badge"><Mark name="controls" size={28}/></span>
              <h2>{t.startTitle}</h2>
              <p>{!stats.configured?t.configure:stats.policy.enabled?t.rebind:t.disclosure}</p>
              <div class="wb-line">
                {#if stats.configured}
                  <button type="button" class="m3-state-layer wb-primary" onclick={()=>showRules(true)}>{t.on}<Mark name="next"/></button>
                {/if}
                <a class="wb-link m3-state-layer" data-no-swup href={`/admin/?lang=${lang}#ai-service`}>{t.setup}<Mark name="arrow" size={15}/></a>
              </div>
            </div>
          {/if}
        </div>
        <aside data-glass-panel aria-label={t.feed}>
          <Activity {revision} {lang} selection={info?.job.id} {open}/>
        </aside>
      </div>
    {:else if loading}
      <div class="workspace-progress" role="progressbar" aria-label={t.loading}></div>
      <p class="wb-skeleton" role="status">{t.loading}</p>
    {/if}
  </div>
</main>
