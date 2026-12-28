<script module lang="ts">
  import { addCollection } from "@iconify/svelte/dist/offline-functions";
  import overviewIcons from "@/generated/overview-icons.json";
  import { adminPanel, type PanelStatus } from "@utils/admin-panel.svelte";
  addCollection(overviewIcons);

  const performancePanel = adminPanel("ContentPerformance", () => import("./ContentPerformance.svelte"));
  const deploymentPanel = adminPanel("DeploymentPanel", () => import("./DeploymentPanel.svelte"));

  export type OverviewLink = "posts" | "albums" | "moments" | "users" | "friends" | "pending" | "unanswered" | "drafts" | "published" | "assigned" | "returned";
  type Series = "posts" | "moments" | "comments" | "likes" | "users";
  type Draft = { slot: string; updatedAt: number; title: string };
  type Activity = { databaseBytes?: number; last: number; inbox: Record<"pending"|"unanswered"|"drafts"|"friends"|"searchPending"|"unread"|"assigned"|"returned", number>;
    drafts: Draft[]; activity: { kind: Series; day: number; total: number }[] };
</script>

<script lang="ts">
  import { selectionMotion } from "@utils/selection-motion";
  import OverviewPanel from "./OverviewPanel.svelte";
  import WritingCalendar from "./WritingCalendar.svelte";
  import type { WritingFilter, WritingKind } from "../../../../shared/writing-calendar";
  import { onMount } from "svelte";
  import Icon from "@shirine/iconify-offline";
  import { adminApi } from "@/services/api";
  import { getAdminText } from "@i18n/adminI18n";

  let { lang, manager, editor, owner, name, navigate, resume, onunread, onday, openComments, moduleStatus }: {
    moduleStatus: PanelStatus;
    openComments: (target: string, title: string, unanswered?: boolean) => void;
    onday: (kind: WritingKind, filter: WritingFilter) => void;
    lang: string; name: string; navigate: (item: OverviewLink) => void; resume: (slot: string) => void;
    manager: boolean; editor: boolean; owner: boolean;
    onunread: (total: number) => void;
  } = $props();
  const ui = $derived(getAdminText(lang));
  const tr = $derived(ui.overviewPanel);
  let stats = $state.raw<Record<string, number>>();
  let details = $state.raw<Activity>();
  let loading = $state(true);
  let error = $state("");
  let pending = $state(0);
  let interrupted = $state(false);
  let range = $state(7);
  let series = $state<Series>("posts");
  let hover = $state<number>();
  let sequence = 0;
  let revision = $state(0);
  const locale = $derived(lang.replace("_","-"));
  const labels = $derived({ posts: ui.inbox.post, moments: ui.inbox.moment, comments: tr.comments, likes: tr.likes, users: tr.newUsers });
  const tasks = $derived([
    { link: "pending", label: ui.inbox.pending, icon: "material-symbols:fact-check-outline-rounded" },
    { link: "unanswered", label: ui.inbox.unanswered, icon: "material-symbols:forum-outline-rounded" },
    { link: "friends", label: ui.friends, icon: "material-symbols:group-add-outline-rounded" },
    { link: "drafts", label: tr.drafts, icon: "material-symbols:edit-note-rounded" },
    { link: "assigned", label: tr.reviewTasks.assigned, icon: "material-symbols:rate-review-outline-rounded" },
    { link: "returned", label: tr.reviewTasks.returned, icon: "material-symbols:undo-rounded" },
  ] as const);
  const totals = $derived([
    { key: "posts", label: tr.posts, link: "posts" },
    { key: "moments", label: tr.moments, link: "moments" },
    { key: "albums", label: tr.albums, link: "albums" },
    { key: "users", label: tr.users, link: "users" },
    { key: "totalPoints", label: tr.points, link: "users" },
    { key: "checkinToday", label: tr.checkin, link: "users" },
  ] as const);
  const kinds = ["posts","moments","comments","likes","users"] as const;
  const days = $derived.by(() => {
    if (!details) return [];
    const last = details.last;
    const formatter = new Intl.DateTimeFormat(locale, { timeZone: "UTC", month: "numeric", day: "numeric" });
    const calendar = Array.from({length:range}, (_,i) => ({
      label: formatter.format((last - range + i + 1) * 86400000), posts: 0, moments: 0, comments: 0, likes: 0, users: 0,
    }));
    for (const item of details.activity) {
      const day = calendar[item.day - last + range - 1];
      if (day) day[item.kind] = item.total;
    }
    return calendar;
  });
  const max = $derived(Math.max(1, ...days.map(d => d[series])));
  const active = $derived(days[hover ?? range-1]);
  const number = $derived(new Intl.NumberFormat(locale));
  async function indexOlderPosts(id: number, remaining: number) {
    pending = remaining;
    while (id === sequence && remaining > 0) {
      const res = await adminApi.indexArticles();
      if (id !== sequence) return;
      if (!res.success || !Number.isInteger(res.remaining) || res.remaining < 0 || res.remaining >= remaining) {
        interrupted = true;
        return;
      }
      pending = remaining = res.remaining;
      if (remaining) await new Promise(resolve => setTimeout(resolve, 800));
    }
  }
  export async function refresh() {
    const id = ++sequence;
    pending = 0;
    interrupted = false;
    loading = true;
    error = "";
    const res = await adminApi.getStats(true);
    if (id !== sequence) return;
    loading = false;
    if (res.success && res.data) {
      stats = res.data;
      details = res.overview;
      revision++;
      if (details?.inbox) onunread(details.inbox.unread);
      if (manager && details?.inbox?.searchPending) void indexOlderPosts(id, details.inbox.searchPending);
    } else error = res.error || ui.inbox.failed;
  }
  onMount(() => { void refresh(); return () => { sequence++; }; });
</script>

<div class="overview" aria-busy={loading}>
  <header>
    <div><h1>{ui.overview}</h1><p>{tr.hello}，{name}</p></div>
    <button type="button" class="refresh m3-state-layer" aria-label={ui.inbox.refresh} disabled={loading}
      onclick={refresh}><Icon icon="material-symbols:refresh-rounded" width="22"/></button>
  </header>
  {#if error}<p role="alert">{error}</p>{/if}
  {#if pending}
    <p role="status">{(interrupted ? ui.searchProgress.retry : ui.searchProgress.working).replace("{n}", number.format(pending))}</p>
  {/if}
  <section class="totals" aria-label={ui.overview}>
    {#each totals as item}
      <button disabled={!manager && item.link === "users"} type="button" class="m3-state-layer" onclick={() => navigate(item.link)}>
        <small>{item.label}</small><strong>{stats ? number.format(stats[item.key] || 0) : "–"}</strong>
      </button>
    {/each}
  </section>
  {#if details}
    <section class="tasks" aria-label={tr.tasks}>
      {#each tasks.filter(task => task.link === "assigned" || task.link === "returned"
        ? editor && !!details?.inbox[task.link] : manager || task.link !== "friends") as task}
        <button type="button" class="m3-state-layer" onclick={() => navigate(task.link)}>
          <Icon icon={task.icon} width="22" /><span>{task.label}</span>
          <b class:accent={details.inbox[task.link] > 0}>{details.inbox[task.link]}</b>
        </button>
      {/each}
    </section>
    <div class="panels">
      <section class="panel">
        <div class="row">
          <h2>{tr.activity}</h2>
          <div class="period" use:selectionMotion={range}>
            {#each [7,30] as n}
              <button type="button" class="m3-state-layer" aria-pressed={range === n}
                onclick={() => { range = n; hover = undefined; }}>{n} {tr.days}</button>
            {/each}
          </div>
        </div>
        <div class="choices" use:selectionMotion={series}>
          {#each kinds as item}
            <button type="button" class="m3-state-layer" aria-pressed={series === item} onclick={() => series = item}>
              <small>{labels[item]}</small>
              <strong>{number.format(days.reduce((sum,d) => sum + d[item],0))}</strong>
            </button>
          {/each}
        </div>
        {#if active}<p class="value">{active.label} · {labels[series]} {active[series]}</p>{/if}
        <div class="chart" class:month={range === 30}>
          {#each days as d, i}
            <button type="button" aria-label={d.label + " " + labels[series] + " " + d[series]}
              class:highlight={(hover ?? range-1) === i}
              onfocus={() => hover = i} onpointerenter={() => hover = i} onclick={() => hover = i}
              onpointerleave={() => hover = undefined} onblur={() => hover = undefined}>
              <span style:transform={`scaleY(${Math.max(.02,d[series]/max)})`} class:empty={!d[series]}></span>
            </button>
          {/each}
        </div>
        <div class="row"><small>{days[0]?.label}</small><small>{days.at(-1)?.label}</small></div>
        <p class="caption">{tr.hint}</p>
      </section>
      {#if editor}
        <section class="panel">
          <h2>{tr.resume}</h2>
          <p class="caption">{tr.privateDraft}</p>
          <div class="copies">
            {#each details.drafts as draft (draft.slot)}
              {@const moment = draft.slot.startsWith("moment-")}
              <button type="button" class="copy m3-state-layer" onclick={() => resume(draft.slot)}>
                <Icon icon={moment ? "material-symbols:chat-bubble-outline-rounded" : "material-symbols:article-outline-rounded"} width="21"/>
                <span><b>{draft.title || (moment ? ui.composer.newMoment : ui.composer.post)}</b>
                  <small>{moment ? ui.inbox.moment : ui.inbox.post} · {new Date(draft.updatedAt * 1000).toLocaleString(locale,{dateStyle:"short",timeStyle:"short"})}</small>
                </span>
                <Icon icon="material-symbols:chevron-right-rounded" width="20"/>
              </button>
            {:else}
              <div class="none">
                <Icon icon="material-symbols:edit-note-rounded" width="36"/>
                <p>{tr.empty}</p>
              </div>
            {/each}
          </div>
        </section>
      {/if}
    </div>
    <OverviewPanel kind="performance" title={tr.performance} period={range + " " + tr.days}>
      {#await performancePanel.open()}
        <p class="loading" role="status">{ui.inbox.loading}</p>
      {:then { default: ContentPerformance }}
        <ContentPerformance {lang} {range} {revision} {manager} {openComments}/>
      {:catch}
        {@render moduleStatus(tr.performance, performancePanel)}
      {/await}
    </OverviewPanel>
    <WritingCalendar {lang} {revision} navigate={onday}/>
    {#if owner}
      <OverviewPanel kind="deployment" title={tr.deployment}>
        {#await deploymentPanel.open()}
          <p class="loading" role="status">{ui.inbox.loading}</p>
        {:then { default: DeploymentPanel }}
          <DeploymentPanel {lang}/>
        {:catch}
          {@render moduleStatus(tr.deployment, deploymentPanel)}
        {/await}
      </OverviewPanel>
    {/if}
    {#if manager && details.databaseBytes}
      {@const used = details.databaseBytes / 1_000_000}
      <section class="database" class:near={used >= 400} aria-label={tr.database}>
        <span>{tr.database}</span>
        <meter value={used} min="0" max={Math.max(500,used)} low="400" high="450" optimum="0"
          aria-label={tr.database + " · " + tr.freeReference}></meter>
        <b>{new Intl.NumberFormat(locale,{maximumFractionDigits:2}).format(used)} MB</b>
        <small>{tr.freeReference} 500 MB</small>
        {#if used >= 400}
          <p role="status">{tr.nearLimit}</p>
        {/if}
      </section>
    {/if}
  {/if}
</div>

<style>
  .loading { padding:.65rem 1.2rem 1.2rem; }
  .overview { container-type: inline-size; font-size: .9rem; margin-bottom: 1rem; color: var(--on-surface); }
  header, .row, .refresh, .tasks button, .copy, .none { display: flex; align-items: center; gap: .7rem; }
  header, .row { justify-content: space-between; }
  h1 { font-size: 1.5rem; font-weight: 720; }
  h2 { font-size: 1.08rem; font-weight: 650; }
  small, p { font-size: .83rem; color: var(--on-surface-variant); }
  button { text-align: start; border-radius: 14px; min-width: 0; }
  .refresh { width: 44px; height: 44px; justify-content: center; background: var(--surface-container); color: var(--primary); border-radius: 50%; }
  .totals, .tasks, .panels, .choices { display: grid; gap: .8rem; margin-top: 1.2rem; grid-template-columns: repeat(6,minmax(0,1fr)); }
  .totals { background: var(--surface); padding: 1rem; border-radius: 24px; border: 1px solid var(--outline-variant); }
  .database { display:flex; align-items:center; flex-wrap:wrap; gap:.55rem 1rem; padding:.9rem 1.25rem;
    margin-top:1rem; background:var(--surface-container); border:1px solid var(--outline-variant); border-radius:var(--shape-corner-l); }
  .database b { color:var(--primary); font-variant-numeric:tabular-nums; }
  .database.near :is(b,p) { color:var(--error); }
  .database p { flex-basis:100%; }
  meter { flex:1 1 6rem; min-width:4rem; height:.8rem; border:none; background:none; }
  meter::-webkit-meter-bar { background: var(--surface-container-highest); border:0; }
  meter::-webkit-meter-optimum-value { background:var(--primary); }
  meter::-moz-meter-bar { background:var(--primary); }
  .totals button { padding: .45rem .7rem; }
  strong, .copy b, .copy small { display: block; }
  strong { font-size: 1.5rem; font-weight: 700; overflow-wrap: anywhere; color: var(--primary); }
  .totals button:disabled { pointer-events: none; }
  @container (min-width: 816px) {
    .tasks:has(> :nth-child(3):last-child), .tasks:has(> :nth-child(5)) { grid-template-columns: repeat(3,minmax(0,1fr)); }
    .tasks:has(> :nth-child(5):last-child) { grid-template-columns: repeat(5,minmax(0,1fr)); }
  }
  .panels:has(> :only-child) { grid-template-columns: 1fr; }
  .tasks { grid-template-columns: repeat(4,minmax(0,1fr)); }
  .choices { grid-template-columns: repeat(5,minmax(0,1fr)); }
  .tasks button { padding: 1rem; color: var(--on-surface-variant); font-weight: 600; background: var(--surface-container); }
  .tasks button span { min-width:0; overflow-wrap:anywhere; }
  .tasks button :global(svg), .tasks b { flex-shrink:0; }
  .tasks b { display: inline-flex; align-items: center; justify-content: center; padding-inline: .45rem; min-width: 1.6rem; min-height: 1.6rem; margin-left: auto; border-radius: 1rem; }
  .accent { background: var(--primary-container); color: var(--on-primary-container); }
  .panels { grid-template-columns: minmax(0,1.4fr) minmax(0,1fr); }
  .panel { padding: 1.25rem; border-radius: 24px; background: var(--surface); border: 1px solid var(--outline-variant); }
  .period, .choices { position: relative; }
  .period { background: var(--surface-container); border-radius: 24px; padding: .2rem; flex-shrink: 0; }
  .period button { border-radius: 22px; padding: .5rem .8rem; font-size: .8rem; }
  .choices { margin-top: .8rem; gap: .35rem; }
  .choices button { text-align: center; padding: .5rem .1rem; overflow-wrap: anywhere; }
  .choices strong { color: inherit; font-size: 1.12rem; }
  [aria-pressed="true"] { background: var(--primary-container); color: var(--on-primary-container); }
  [aria-pressed="true"] small { color: inherit; }
  .chart { height: 6.5rem; display: flex; background: linear-gradient(to bottom, transparent calc(100% - 1px), var(--outline-variant) 1px) 0 0 / 100% 50%; margin-bottom: .5rem; }
  .chart button { display: flex; flex: 1; height: 100%; align-items: end; justify-content: center; padding-inline: 1px; }
  .chart span { transform-origin: bottom; height: 100%; width: 72%; max-width: 2.65rem; background: color-mix(in srgb,var(--primary) 56%,transparent); border-radius: .7rem .7rem 0 0; }
  .chart span {
    transition: transform var(--m3e-duration-medium) var(--m3e-easing-emphasized-decelerate),
      background-color var(--m3e-duration-short) var(--control-out);
  }
  .chart button:focus-visible { outline-offset: -1px; }
  .chart .highlight span { background: var(--primary); }
  .chart span.empty { background: var(--outline-variant); }
  .chart.month span { width: 100%; }
  .value { font-weight: 600; color: var(--primary); margin-block: .6rem; }
  .caption { margin: .7rem 0 0; line-height: 1.5; }
  .copies { margin-top: .6rem; max-height: 16rem; overflow: auto; scrollbar-width: thin; }
  .copy { width: 100%; padding: .75rem .25rem; }
  .copy span { min-width: 0; flex: 1; }
  .copy b { white-space: nowrap; text-overflow: ellipsis; overflow: hidden; }
  .none { min-height: 10rem; flex-direction: column; color: var(--on-surface-variant); justify-content: center; }
  [role="alert"] { color: var(--error); }
  @container (max-width: 815px) {
    .totals { grid-template-columns: repeat(3,minmax(0,1fr)); padding: .5rem; gap: .5rem; }
    .tasks { grid-template-columns: repeat(2,minmax(0,1fr)); gap: .5rem; }
    .tasks button:last-child:nth-child(odd) { grid-column:1 / -1; }
    .panels { grid-template-columns: minmax(0,1fr); }
    .panel { padding: 1rem; }
  }
  @container (max-width: 430px) {
    .choices { grid-template-columns: repeat(6,minmax(0,1fr)); gap: .4rem; }
    .choices button { grid-column: span 2; }
    .choices button:nth-last-of-type(-n+2) { grid-column: span 3; }
    .totals { gap: .1rem; }
    .totals button { padding: .4rem; }
    strong { font-size: 1.25rem; }
    .tasks button { gap: .25rem; padding: .65rem .4rem; font-size: .8rem; }
    .period button { padding-inline: .65rem; }
  }
</style>
