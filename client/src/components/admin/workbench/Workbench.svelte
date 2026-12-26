<script lang="ts">
  import { onMount, tick } from "svelte";
  import { workText } from "@i18n/workbench";
  import { getAdminEntryText } from "@i18n/admin-entry";
  import { workspaceText } from "@i18n/workspace";
  import { authStore } from "../../../stores/auth";
  import { cursorSettings } from "@utils/cursor-settings.svelte";
  import { watchGlass } from "@utils/glass";
  import { panelChange } from "@utils/motion";
  import { sameWorkAuthorization } from "@utils/workbench-draft";
  import { workbench, type Command } from "@utils/workbench";
  import type { WorkInput,WorkDetail,WorkPolicy,WorkStats } from "../../../../../shared/workbench";
  import Activity from "./Activity.svelte";
  import AdminProgress from "../AdminProgress.svelte";
  import Compose from "./Compose.svelte";
  import Details from "./Details.svelte";
  import Rules from "./Rules.svelte";
  import Mark from "./Mark.svelte";
  import "./workbench.css";
  let {lang,navigate,signingOut}:{lang:string;navigate:(event:MouseEvent)=>void;signingOut:boolean}=$props();
  let composer=$state<Compose>(), rules=$state<Rules>();
  cursorSettings("admin");
  const lifetime=new AbortController();
  export function leaveState() {
    if (saving || running || actionRunning) return "busy";
    return composer?.hasChanges() || rules?.hasChanges() ? "dirty" : "clean";
  }
  $effect(()=>{
    if (signingOut || leaveState()==="clean") return;
    const warn=(event:BeforeUnloadEvent)=>{
      if (authStore.reauthorizing) return;
      event.preventDefault();
      event.returnValue=true;
    };
    window.addEventListener("beforeunload",warn);
    return ()=>window.removeEventListener("beforeunload",warn);
  });
  const t=$derived(workText(lang));
  const title=$derived(workspaceText(lang).ai);
  let stats=$state<WorkStats>(), info=$state<WorkDetail>();
  let slow=$state(false);
  let reading=$state<number>();
  let detailRequest:AbortController|undefined;
  let statusRequest:AbortController|undefined;
  let revision=$state(0),actionRunning=$state(false), saving=$state(false), running=$state(false), loading=$state(true);
  let error=$state(""), status=$state<"saved"|"stopped"|"">("");
  let settings=$state(false);
  const active=$derived(!!(stats?.policy.enabled && stats.matched && stats.configured));
  let pane=$state<HTMLDivElement>();
  let scroller:HTMLElement;
  let loadId=0,detailId=0;
  let retryKey="",signature="";
  const hideComposer=$derived(settings || !!info || (!active && !composer?.hasChanges()));
  const display=$derived(settings ? "rules" : info ? "detail-"+info.job.id : active ? "create" : "intro");

  function notice(err:unknown) {
    const key=err instanceof Error?err.message:"";
    error=key==="WORKSPACE_FORBIDDEN" ? t.forbidden : Object.hasOwn(t,key) ? t[key as keyof typeof t] : t.unavailable;
    void tick().then(()=>scroller?.querySelector<HTMLElement>(".wb-error")?.focus());
  }

  function updateStats(next:WorkStats) {
    if (stats && !sameWorkAuthorization(stats,next)) {
      composer?.reviewAuthorization();
      rules?.receive(next.policy);
    }
    stats=next;
  }

  async function reload(clear=true) {
    if (lifetime.signal.aborted) return;
    const id=++loadId;
    statusRequest?.abort();
    const controller=statusRequest=new AbortController();
    slow=false;
    const timer=setTimeout(()=>{if (id===loadId) slow=true;},4000);
    if (clear) {error="";status="";}
    loading=true;
    try {
      const current=await workbench.status(controller.signal);
      if (id!==loadId) return;
      if (stats) revision++;
      updateStats(current);
      if (info && !actionRunning && !reading) void open(info.job.id,false);
    } catch(err) {if (id===loadId) notice(err);}
    finally {
      clearTimeout(timer);
      if (id===loadId) loading=slow=false;
    }
  }

  function moveFocus() {
    void tick().then(()=>{
      if (!pane?.isConnected) return;
      pane.focus({preventScroll:true});
      const distance=pane.getBoundingClientRect().top-scroller.getBoundingClientRect().top;
      if (distance<0 || distance>scroller.clientHeight*.55) scroller.scrollBy({top:distance-14,behavior:"instant"});
    });
  }
  function stopReading() {
    detailId++;
    detailRequest?.abort();
    reading=undefined;
  }
  function leaveRules() {
    return !rules?.hasChanges() || window.confirm(getAdminEntryText(lang).discardEdits);
  }
  function showRules(show:boolean) {
    if (!show && !leaveRules()) return;
    stopReading();
    error="";status="";
    info=undefined;
    settings=show;
    moveFocus();
  }
  async function save(fields:WorkPolicy) {
    if (!stats || saving || fields.version!==stats.policy.version) return;
    const retainRules=!fields.enabled && !!rules?.hasChanges();
    saving=true;
    status=""; error="";
    try {
      const updated=await workbench.save(fields,stats);
      loadId++;
      statusRequest?.abort();
      stopReading();
      loading=slow=false;
      updateStats(updated);
      settings=retainRules;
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
    if (actionRunning || saving || (focus && !leaveRules())) return;
    if (focus) {status="";error="";}
    stopReading();
    const version=detailId;
    const request=detailRequest=new AbortController();
    if (focus) reading=id;
    try {
      const selected=await workbench.job(id,request.signal);
      if (version!==detailId) return;
      info=selected;
      settings=false;
      if(focus) moveFocus();
    } catch(err){if(version===detailId)notice(err);}
    finally {if (version===detailId) reading=undefined;}
  }

  async function submit(input:WorkInput,direct:boolean) {
    if (!stats || running || actionRunning || saving || loading || reading || !active) return false;
    status="";error="";
    running=true;
    stopReading();
    const version=detailId;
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
    if (actionRunning || !info || saving || reading) return;
    status="";error="";
    actionRunning=true;
    const id=info.job.id;
    stopReading();
    const version=detailId;
    try {
      const updated=await workbench.decide(id,command);
      if(version===detailId) {info=updated;moveFocus();}
    } catch(err){notice(err);}
    finally {actionRunning=false; void reload(false);}
  }
  onMount(()=>{
    void reload();
    const stopGlass=watchGlass();
    return ()=>{loadId++;stopReading();statusRequest?.abort();lifetime.abort();stopGlass();};
  });
</script>

<main data-ai-workspace data-admin-scroll tabindex="-1" bind:this={scroller}>
  <div class="wb-wrap">
    <div class="wb-line wb-top">
      <a data-no-swup onclick={navigate} class="wb-link m3-state-layer" href={`/admin/?lang=${lang}`}><Mark name="home" size={16}/>{t.home}</a>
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
          <button type="button" aria-expanded={settings} class="m3-state-layer wb-soft" disabled={saving || actionRunning || running}
            onclick={()=>showRules(!settings)}><Mark name="controls"/>{t.runbook}</button>
        {:else if loading}
          <span class="wb-placeholder wb-policy-placeholder" aria-hidden="true"></span>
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
    {#if !stats && loading}
      <div class="wb-summary wb-pending" data-glass-panel>
        <AdminProgress kind="workbench" label={t.loading} />
        <dl aria-hidden="true">
          {#each [t.today,t.pending,t.completed,t.issues] as name}
            <div><dt>{name}</dt><dd><span class="wb-placeholder"></span></dd></div>
          {/each}
        </dl>
      </div>
      {#if slow}
        <p class="wb-notice wb-row" role="status">
          {t.slow}
          <button type="button" class="wb-link m3-state-layer" onclick={()=>reload()}>{t.retry}</button>
        </p>
      {/if}
    {:else if stats}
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
    {/if}
    {#if stats || loading}
      <div class="wb-columns">
        {#if stats}
        <div class="wb-pane" bind:this={pane} tabindex="-1" data-glass-panel use:panelChange={display}>
          {#if settings}
            <Rules bind:this={rules} {stats} {lang} {save} saving={saving || !!reading || loading} close={()=>showRules(false)}/>
          {:else if info}
            <Details {info} {lang} {active} {decide} running={actionRunning || !!reading} close={()=>showRules(false)}/>
          {:else if !active}
            <div class="wb-start wb-stack" class:wb-retained={composer?.hasChanges()}>
              <span class="wb-badge"><Mark name="controls" size={28}/></span>
              <h2>{t.startTitle}</h2>
              <p>{!stats.configured?t.configure:stats.policy.enabled?t.rebind:t.disclosure}</p>
              {#if composer?.hasChanges()}<small>{t.draftKept}</small>{/if}
              <div class="wb-line">
                {#if stats.configured}
                  <button type="button" class="m3-state-layer wb-primary" disabled={saving || running} onclick={()=>showRules(true)}>{t.on}<Mark name="next"/></button>
                {/if}
                <a class="wb-link m3-state-layer" data-no-swup href={`/admin/?lang=${lang}#ai-service`}>{t.setup}<Mark name="arrow" size={15}/></a>
              </div>
            </div>
          {/if}
          <div hidden={hideComposer} inert={hideComposer}>
            <Compose bind:this={composer} {stats} {lang} {running} {active} {submit} blocked={loading || saving || !!reading || actionRunning}/>
          </div>
        </div>
        {:else}
          <div class="wb-pane wb-sheets wb-stack" data-glass-panel aria-hidden="true">
            <span class="wb-placeholder"></span>
            <div class="wb-tabs">{#each [1,2,3,4] as _}<span class="wb-placeholder"></span>{/each}</div>
            <span class="wb-placeholder"></span>
            <div class="wb-paper">
              <span class="wb-placeholder"></span>
              <span class="wb-placeholder"></span>
              <span class="wb-placeholder"></span>
            </div>
          </div>
        {/if}
        <aside data-glass-panel aria-label={t.feed}>
          <Activity {revision} {lang} {reading} selection={info?.job.id} disabled={!stats || actionRunning || saving || running} {open}/>
        </aside>
      </div>
    {/if}
  </div>
</main>
