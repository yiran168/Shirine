<script lang="ts">
  import { request } from "@/services/api";
  import { getAdminText } from "@i18n/adminI18n";
  import { performanceText } from "@i18n/performance";

  const columns = ["comments","likes","unanswered","reads"] as const;
  type Metric = typeof columns[number];
  type Entry = { target: string; title: string; comments: number; likes: number; unanswered: number; reads: number | null };
  type Snapshot = { active: boolean; rows: Entry[]; order: Metric };
  let { lang, range, revision, manager, openComments }: {
    lang: string; range: number; revision: number; manager: boolean;
    openComments: (target: string, title: string, unanswered?: boolean) => void;
  } = $props();
  const ui = $derived(getAdminText(lang));
  const tr = $derived(performanceText(lang));
  const labels = $derived({ comments: ui.overviewPanel.comments, likes: ui.overviewPanel.likes, unanswered: ui.inbox.unanswered, reads: tr.reads });
  const format = $derived(new Intl.NumberFormat(lang.replace("_","-")));
  let busy = $state(false), saving = $state(false), failed = $state(false);
  let order = $state<Metric>("comments");
  let snapshot = $state.raw<Snapshot>();
  let retry = $state(0);
  const endpoint = "/admin/performance";
  $effect(() => {
    void revision;
    void retry;
    const controller = new AbortController();
    const signal = controller.signal;
    busy = true;
    failed = false;
    void request<Snapshot>(endpoint + "?range=" + range + "&order=" + order, {signal}).then(result => {
      if (signal.aborted) return;
      busy = false;
      if (!result.success || !result.data) { failed = true; return; }
      snapshot = result.data;
      if (order !== result.data.order) order = result.data.order;
    });
    return () => controller.abort();
  });

  async function changeCounting(enabled: boolean) {
    if (saving || busy || !manager || (!enabled && !confirm(tr.clear))) return;
    saving = true;
    const result = await request(endpoint, { method: "PUT", body: JSON.stringify({ enabled }) });
    saving = false;
    if (!result.success) { failed = true; return; }
    if (!enabled && order === "reads") order = "comments";
    retry++;
  }
</script>
<div class="inner" aria-busy={busy || saving}>
  {#if failed}
    <p role="alert">{tr.failed} <button type="button" class="action m3-state-layer" onclick={() => retry++}>{tr.retry}</button></p>
  {:else if busy}
    <p role="status">{tr.wait}</p>
  {:else if snapshot}
    <p>{tr.rank} · {tr.help}</p>
    <div class="grid sort">
      <span>{tr.content}</span>
      {#each columns as column}
        <button class="m3-state-layer" type="button" disabled={saving || (column === "reads" && !snapshot.active)}
          aria-pressed={order === column} onclick={() => order = column}>
          {labels[column]}{#if order === column}<span aria-hidden="true"> ↓</span>{/if}
        </button>
      {/each}
    </div>
    {#each snapshot.rows as row (row.target)}
      {@const kind = row.target.split(":")[0] as "post" | "album" | "moment"}
      <div class="grid item">
        <button type="button" class="title m3-state-layer" onclick={() => openComments(row.target,row.title)} title={row.title}>
          <small>{ui.inbox[kind]}</small><span>{row.title}</span>
        </button>
        {#each columns as column}
          {@const count = row[column]}
          {#if column === "unanswered" && row.unanswered}
            <button class="action m3-state-layer" type="button" aria-label={row.title + " · " + labels[column] + " " + row.unanswered}
              onclick={() => openComments(row.target,row.title,true)}>{format.format(row.unanswered)}</button>
          {:else}
            <span class:missing={count === null} title={labels[column]}>{count === null ? tr.none : format.format(count)}</span>
          {/if}
        {/each}
      </div>
    {:else}
      <p class="none">{tr.empty}</p>
    {/each}
    <footer>
      <p>{tr.info}</p>
      {#if manager}
        <button type="button" class="action m3-state-layer" disabled={saving} onclick={() => changeCounting(!snapshot?.active)}>
          {snapshot.active ? tr.off : tr.on}
        </button>
      {/if}
    </footer>
  {/if}
</div>

<style>
  footer,.title { display:flex; align-items:center; gap:.55rem; }
  .title small { color:var(--primary); }
  .inner { padding:.2rem 1.25rem 1.1rem; }
  small,p,.missing,.sort { font-size:.82rem; color:var(--on-surface-variant); }
  .grid { display:grid; gap:.25rem; grid-template-columns:minmax(0,2.6fr) repeat(4,minmax(0,1fr)); align-items:center; text-align:center; font-variant-numeric:tabular-nums; }
  .sort { margin-top:.7rem; }
  .sort > span { text-align:start; padding-inline-start:.65rem; }
  button { border-radius:.8rem; min-height:42px; padding:.35rem; overflow-wrap:anywhere; }
  .item { padding-block:.25rem; border-bottom:1px solid var(--outline-variant); overflow-wrap:anywhere; }
  .title { text-align:start; padding-inline:.65rem; min-width:0; }
  .title small { flex-shrink:0; }
  .title span { text-overflow:ellipsis; white-space:nowrap; overflow:hidden; }
  .action,[aria-pressed=true] { background:var(--primary-container); color:var(--on-primary-container); font-weight:650; }
  footer { margin-top:1rem; flex-wrap:wrap; justify-content:space-between; }
  footer p { flex:1 1 22rem; }
  footer button { padding-inline:.85rem; }
  .none { text-align:center; padding:1rem; }
  @container(max-width: 42rem) {
    .inner { padding-inline:.75rem; }
    .grid { grid-template-columns:repeat(4,minmax(0,1fr)); }
    .sort > span { display:none; }
    .title { grid-column:1/-1; }
    .item { padding-bottom:.6rem; }
    .item > span { font-size:.83rem; }
    .sort button { padding-inline:.1rem; }
  }
</style>
