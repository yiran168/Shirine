<script lang="ts">
  import { getAdminText } from "@i18n/adminI18n";
  import type { TaxonomyPlan } from "@utils/post-taxonomy";

  let { lang, plan, moment=false, busy, locked, merging, pending, paused, onrun, onretry, onpause, onback }: {
    lang: string; plan: TaxonomyPlan; moment?:boolean; busy: boolean; locked: boolean; merging: boolean;
    pending: boolean; paused: boolean; onrun: () => void; onretry: () => void; onpause: () => void; onback: () => void;
  } = $props();
  const at = $derived(getAdminText(lang));
  const cp = $derived(at.composer);
  const states = $derived({ ready: cp.taxReady, saved: cp.taxSaved, failed: cp.taxFailed, skipped: cp.taxSkipped, conflict: cp.taxConflict });
  const remaining = $derived(plan.rows.filter(row => row.status === "ready"));
  const done = $derived(plan.rows.filter(row => row.status === "saved").length);
  const reviewed = $derived(pending ? plan.rows : remaining);
  const draft = $derived(reviewed.filter(row => row.draft).length);
  const issues = $derived(plan.rows.filter(row => row.status === "conflict" || row.status === "failed"));
  const unfinished = $derived(!!(remaining.length || issues.length));
  const ordered = $derived([...issues,...plan.rows.filter(row => !["failed","conflict"].includes(row.status))]);
</script>

<section data-taxonomy-review>
  <header>
    <small>{plan.kind === "tag" ? cp.tags : cp.category} · {cp.taxReview}</small>
    <h3>{plan.from || (plan.kind==="tag"?cp.untagged:cp.unclassified)} → {plan.to || at.delete}</h3>
    {#if merging}<p>{moment ? cp.momentMerge : cp.taxMerge}</p>{/if}
    <p>{moment ? cp.momentTaxHelp : cp.taxHelp}</p>
    <div role="status">{at.inbox.published} {reviewed.length-draft} · {at.draft} {draft} · {cp.taxSaved} {done}
      {#if issues.length} · <span class="error">{cp.taxFailed} {issues.length}</span>{/if}
    </div>
    {#if busy}<progress max={plan.rows.length || 1} value={plan.rows.length - remaining.length}></progress>{/if}
  </header>
  <ul>
    {#each ordered as row (row.id)}
      <li data-taxonomy-state={row.status}>
        <div><strong>{row.title || "#" + row.id}</strong> · {row.draft ? at.draft : at.inbox.published}
          <small>{row.before.join(" · ") || "—"} → {row.after.join(" · ") || "—"}</small>
        </div>
        <span class:error={row.status === "conflict" || row.status === "failed"}>{states[row.status]}</span>
      </li>
    {/each}
  </ul>
  <footer>
    {#if busy}
      <button type="button" class="m3-state-layer" disabled={paused} onclick={onpause}>{moment ? cp.pauseAfterMoment : cp.taxPause}</button>
    {:else}
      <button type="button" class="m3-state-layer" onclick={onback}>{cp.taxBack}</button>
      {#if pending && unfinished}
        <button type="button" class="m3-state-layer main" disabled={locked} onclick={onretry}>{moment ? cp.retryMoments : cp.taxRetry}</button>
      {:else if !pending && (remaining.length || !plan.rows.length)}
        <button type="button" class="m3-state-layer main" disabled={locked} onclick={onrun}>{cp.taxApply} · {remaining.length}</button>
      {/if}
    {/if}
  </footer>
</section>

<style>
  section { display: flex; flex-direction: column; gap: .7rem; min-height: 0; }
  header { display: grid; gap: .4rem; }
  h3 { font-size: 1.16rem; font-weight: 650; }
  p, small { display: block; color: var(--on-surface-variant); }
  progress { width: 100%; accent-color: var(--primary); }
  [role="status"], li span { color: var(--primary); }
  .error { color: var(--error); }
  ul { min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
  li, footer { display: flex; gap: .6rem; flex-wrap: wrap; align-items: center; justify-content: space-between; padding: .65rem .25rem; }
  li { border-top: 1px solid var(--outline-variant); }
  li div { flex: 1; min-width: min(12rem,100%); }
  footer { justify-content: flex-end; padding-bottom: env(safe-area-inset-bottom); }
  button { border-radius: 2rem; padding: .65rem 1rem; color: var(--primary); min-height: 44px; }
  button.main { background: var(--primary); color: var(--on-primary); }
  button:disabled { opacity: .55; }
  @media (max-height: 530px) { section { display: block; } }
</style>
