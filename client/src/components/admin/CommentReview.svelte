<script lang="ts">
  import { onMount } from "svelte";
  import Icon from "@components/atoms/display/Icon.svelte";
  import { getAdminText } from "@i18n/adminI18n";
  import { workText } from "@i18n/workbench";
  import { workspaceText } from "@i18n/workspace";
  import { workbench } from "@utils/workbench";
  import type { WorkStats } from "../../../../shared/workbench";

  let { lang, target = "", waiting, eligible, through, busy, running = $bindable(false), onfinish, navigate }: {
    lang: string; target?: string; waiting: number; eligible: number; through: number; busy: boolean; running?: boolean;
    onfinish: (hasAdvice:boolean) => Promise<void>; navigate: (event: MouseEvent) => void;
  } = $props();

  const tr = $derived(getAdminText(lang).inbox);
  const t = $derived(workText(lang));
  let stats = $state.raw<WorkStats>();
  let error = $state("");
  let result = $state("");
  let checking = $state(false);
  let reviewing = $state(false);
  let stopping = $state(false);
  let completed = $state(0);
  let total = $state(0);
  let present = true;
  let statusRequest = 0;
  let lastTarget: string | undefined;
  $effect(() => {
    if (target !== lastTarget) {
      lastTarget = target;
      result = "";
      completed = 0;
      if (stats) error = "";
    }
  });
  const active = $derived(stats?.configured && stats.matched && stats.policy.enabled);
  const auto = $derived(active && stats?.policy.comments);
  const disabled = $derived(busy || checking || running);
  const remaining = $derived(stats ? Math.max(stats.policy.dailyLimit - stats.used, 0) : 0);

  function explain(err: unknown) {
    const code = err instanceof Error ? err.message : "";
    return Object.hasOwn(t,code) ? t[code as keyof typeof t] : t.unavailable;
  }
  export async function refresh(clear = true) {
    const id = ++statusRequest;
    checking = true;
    if (clear) {
      result = error = "";
      completed = 0;
    }
    try {
      const current = await workbench.status();
      if (id === statusRequest) stats = current;
    } catch (err) {
      if (id === statusRequest) { error = explain(err); stats = undefined; }
    } finally { if (id === statusRequest) checking = false; }
  }
  onMount(() => {
    void refresh();
    return () => { present = false; };
  });

  async function change(automatic: boolean) {
    if (disabled || !stats?.configured) return;
    const { policy } = stats;
    // A paused automation with writing/account grants must be reauthorized
    // from its own settings. Never revive unrelated grants from this page.
    if (!active && (policy.articles || policy.members)) return;
    const action = automatic ? tr.changeAuto : active ? tr.autoOff : tr.manualOn;
    const scope = automatic ? t.autoCommentNote + " " + t.threshold + " " + policy.threshold + "%" : "";
    if (!confirm([action, stats.model + " · " + stats.origin, scope, t.policyNote, t.confirmRules].filter(Boolean).join("\n\n"))) return;
    result = error = "";
    completed = 0;
    running = true;
    try {
      stats = await workbench.save({...policy, enabled:true, comments:automatic,
        mode:active && policy.mode === "full" ? "full" : automatic ? "review" : "confirm"}, stats);
      result = t.saved;
      if (present) await onfinish(false);
    } catch (err) {
      error = explain(err);
      await refresh(false);
    } finally { running = false; }
  }

  async function run() {
    if (disabled || !active || !stats || !eligible || !through || !remaining) return;
    total = eligible;
    const snapshot = { version:stats.policy.version, through, target, remaining };
    reviewing = running = true;
    stopping = false;
    error = result = "";
    completed = 0;
    let before = 0;
    try {
      while (present && !stopping) {
        const step = await workbench.reviewPending(snapshot.version, snapshot.through, before, snapshot.target);
        if (!step.targetId) break;
        if (step.state === "failed") throw new Error(step.reason);
        if (step.state === "ready" || step.state === "skipped") completed++;
        if (!step.more) break;
        if (completed >= snapshot.remaining) throw new Error("quota");
        if (before && step.targetId >= before) throw new Error("changed");
        before = step.targetId;
      }
      result = stopping ? tr.auditStopped : completed ? tr.auditDone : tr.auditEmpty;
    } catch (err) { error = explain(err); }
    finally {
      if (present) await Promise.all([refresh(false),onfinish(completed > 0)]);
      running = reviewing = false;
    }
  }
</script>

<section class="ai-review" aria-label={t.comment}>
  <div class="bar info">
    <span class="title"><Icon icon="material-symbols:auto-awesome-rounded" width="19"/>AI · {t.comment}</span>
    {#if stats && active}
      <small>{stats.model} · {t.today} {stats.used}/{stats.policy.dailyLimit}</small>
    {/if}
    <a data-no-swup href={`/admin/ai/?lang=${lang}`} onclick={navigate}>
      {workspaceText(lang).ai}<Icon icon="material-symbols:open-in-new-rounded" width="15"/>
    </a>
  </div>
  {#if !stats}
    {#if !checking}<button type="button" class="m3-state-layer" disabled={disabled} onclick={() => refresh()}>{tr.auditAgain}</button>{/if}
  {:else if !stats.configured}
    <small>{t.configure}</small>
  {:else if !active && (stats.policy.articles || stats.policy.members)}
    <small>{stats.policy.enabled ? t.rebind : t.off} · {t.confirmRules}</small>
  {:else}
    <div class="bar">
      <button type="button" class="switch m3-state-layer" role="switch" aria-checked={!!auto}
        disabled={disabled} onclick={() => change(!auto)}>
        <span class="track"></span>{t.autoComment}{auto ? " · " + stats.policy.threshold + "%" : ""}
      </button>
      {#if !active}
        <button type="button" class="primary m3-state-layer" disabled={disabled} onclick={() => change(false)}>{tr.manualOn}</button>
      {:else if reviewing}
        <button type="button" class="primary m3-state-layer" disabled={stopping} onclick={() => stopping = true}>
          {stopping ? tr.loading : tr.stopReview}
        </button>
      {:else}
        <button type="button" class="primary audit m3-state-layer" disabled={disabled || !eligible || !remaining || !through}
          onclick={run}>{target ? tr.auditGroup : tr.audit} · {eligible}</button>
      {/if}
    </div>
    {#if !active}<small>{stats.model} · {stats.origin} · {stats.policy.enabled ? t.rebind : t.off}</small>{/if}
    {#if auto}<small>{t.autoCommentNote} {tr.auditNotice}</small>{/if}
    {#if active && waiting && !eligible && !reviewing && !error && !result}
      <small>{tr.auditEmpty}</small>
    {:else}
      <small>{tr.auditHelp}</small>
    {/if}
    {#if active && !remaining && !error}<small>{t.quota}</small>{/if}
  {/if}
  {#if reviewing || result || (error && completed)}
    <p role="status">{reviewing || completed ? tr.reviewed + " " + completed + (reviewing ? "/" + Math.max(completed,total) : "") + " · " : ""}{reviewing ? tr.loading : result}</p>
    {#if reviewing}<progress aria-label={tr.reviewed} max={Math.max(completed,total)} value={completed}></progress>{/if}
  {/if}
  {#if error}<p role="alert">{error}</p>{/if}
</section>

<style>
  .ai-review { display: grid; gap: .5rem; padding: .9rem 1rem; border-radius: 18px; margin-top: 1rem;
    background: var(--surface-container-low); border: 1px solid var(--outline-variant); }
  .bar, .title, a, button { display: flex; align-items: center; gap: .45rem; }
  .bar { flex-wrap: wrap; column-gap: .9rem; }
  .title { font-weight: 650; }
  a, [role="status"] { color: var(--primary); }
  a { margin-inline-start: auto; min-height: 34px; font-size: .85rem; }
  small { color: var(--on-surface-variant); font-size: .8rem; line-height: 1.55; }
  button { justify-content: center; min-height: 42px; padding-inline: .85rem; border-radius: 22px; background: var(--surface-container); }
  button:disabled { opacity: .56; }
  button.primary { background: var(--primary); color: var(--on-primary); }
  progress { width: 100%; height: .4rem; accent-color: var(--primary); }
  .track { display: grid; padding: 3px; border-radius: 20px; width: 34px; background: var(--outline); }
  .track::before { content: ""; border-radius: 50%; width: 14px; height: 14px; background: var(--surface); }
  [aria-checked="true"] .track { background: var(--primary); }
  [aria-checked="true"] .track::before { justify-self: end; background: var(--on-primary); }
  [role="alert"] { color: var(--error); }
  @container (max-width: 590px) {
    .ai-review { padding: .45rem .75rem .7rem; margin-top: .7rem; gap: .4rem; }
    .info { display: grid; grid-template-columns: minmax(0,1fr) auto; row-gap: 0; }
    .info small { grid-column: 1/-1; grid-row: 2; }
    .info a { grid-column: 2; grid-row: 1; }
    button { min-height: 44px; width: 100%; padding: .5rem; }
    a { min-height: 44px; }
  }
</style>
