<script lang="ts">
  import { adminApi } from "@/services/api";
  import { getAdminText } from "@i18n/adminI18n";
  import { collapse } from "@utils/motion";
  import { calendarSpan, dayDate, weekStart,
    type WritingCount, type WritingFilter, type WritingKind, type WritingMeasure } from "../../../../shared/writing-calendar";

  type Summary = { today: number; start: number; week: number; counts: WritingCount[] };
  let { lang, revision, navigate }: {
    lang: string; revision: number; navigate: (kind: WritingKind, filter: WritingFilter) => void;
  } = $props();
  const ui = $derived(getAdminText(lang));
  const tr = $derived(ui.overviewPanel);
  const locale = $derived(lang.replace("_","-"));
  const date = $derived(new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }));
  const weekday = $derived(new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" }));
  let open = $state(false);
  let week = $state<number>();
  let summary = $state.raw<Summary>();
  let busy = $state(false);
  let error = $state(false);
  let retry = $state(0);
  let selected = $state(0);
  const kinds = ["posts", "moments"] as const;
  const measures = ["published", "updated"] as const;
  const cells = $derived.by(() => {
    if (!summary) return [];
    const result = Array.from({length:calendarSpan},(_,i) => ({
      day:summary!.start + i, published:{posts:0,moments:0}, updated:{posts:0,moments:0}, total:0
    }));
    for (const {day,kind,measure,total} of summary.counts) {
      const item = result[day-summary.start];
      if (item) { item[measure][kind] = total; item.total += total; }
    }
    return result;
  });
  const current = $derived(cells.find(item => item.day === selected));
  const label = (measure: WritingMeasure) => measure === "published" ? tr.firstRelease : tr.oldEdit;
  const kindName = (kind: WritingKind) => kind === "posts" ? ui.inbox.post : ui.inbox.moment;
  const dayLabel = (item: typeof cells[number]) => [date.format(dayDate(item.day)),
    ...measures.map(m => label(m) + " " + (item[m].posts + item[m].moments))].join(" · ");

  $effect(() => {
    if (!open) return;
    revision;
    retry;
    const ctrl = new AbortController();
    busy = true;
    error = false;
    void adminApi.writingCalendar(week, ctrl.signal).then(result => {
      if (ctrl.signal.aborted) return;
      busy = false;
      if (!result.success || !result.data) { error = true; return; }
      const next: Summary = result.data;
      summary = next;
      selected = Math.min(next.today, next.week + 6);
    });
    return () => ctrl.abort();
  });
</script>

<section data-writing-calendar>
  <button type="button" class="heading m3-state-layer" aria-expanded={open} aria-controls="writing-dates" onclick={() => open = !open}>
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="1.8" aria-hidden="true">
      <rect x="3" y="5" width="18" height="16" rx="4"/><path d="M7 3v4m10-4v4M3 10h18M8 14h3m2 3h3"/>
    </svg>
    {tr.calendar}
    <svg class="arrow" width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="m5 8 5 5 5-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
  </button>
  <div id="writing-dates" inert={!open} use:collapse={{open}}>
    <div class="inner" aria-busy={busy}>
      {#if busy && !summary}<p role="status">{ui.inbox.loading}</p>{/if}
      {#if error}
        <p role="alert">{ui.inbox.failed}</p><button type="button" class="m3-state-layer" onclick={() => retry++}>{ui.inbox.refresh}</button>
      {:else if summary}
        <nav aria-label={tr.calendar}>
          <span>{date.format(dayDate(summary.start))} – {date.format(dayDate(Math.min(summary.today,summary.week+6)))}</span>
          <div class="controls">
            <button type="button" disabled={busy || summary.start < calendarSpan} aria-label={tr.previousWeeks} title={tr.previousWeeks}
              onclick={() => week = summary!.week - calendarSpan}>‹</button>
            <button type="button" disabled={busy} onclick={() => { week = undefined; selected = summary!.today; }}>{tr.today}</button>
            <button type="button" disabled={busy || summary.week === weekStart(summary.today)} aria-label={tr.nextWeeks} title={tr.nextWeeks}
              onclick={() => week = Math.min(weekStart(summary!.today),summary!.week + calendarSpan)}>›</button>
          </div>
        </nav>
        <div class="body">
          <div class="matrix">
            {#each Array.from({length:7},(_,i) => i) as n}
              <span>{weekday.format(dayDate(summary.start+n))}</span>
            {/each}
            {#each cells as cell (cell.day)}
              <button type="button" disabled={busy || cell.day>summary.today} data-day={cell.day}
                title={dayLabel(cell)} aria-label={dayLabel(cell)} aria-pressed={cell.day===selected}
                class:filled={cell.total>0} class:dense={cell.total>2} class:today={cell.day===summary.today}
                onclick={() => selected = cell.day}>
                {#if cell.day<=summary.today}{dayDate(cell.day).getUTCDate()}{/if}
              </button>
            {/each}
          </div>
          {#if current}
            <aside aria-live="polite">
              <h3>{date.format(dayDate(selected))}</h3>
              {#if !current.total}<p>{tr.emptyDay}</p>{/if}
              {#each measures as measure}
                <strong>{label(measure)}</strong>
                <div class="links">
                  {#each kinds as kind}
                    <button type="button" class="m3-state-layer" data-day-target={measure + "-" + kind}
                      disabled={busy || !current[measure][kind]}
                      onclick={() => navigate(kind, {day:selected,measure})}>
                      {kindName(kind)} <b>{current[measure][kind]}</b>
                    </button>
                  {/each}
                </div>
              {/each}
            </aside>
          {/if}
        </div>
        <p>{tr.calendarNote}</p>
      {/if}
    </div>
  </div>
</section>

<style>
  section { margin-top:1rem; border:1px solid var(--outline-variant); border-radius:1.5rem; background:var(--surface); container-type:inline-size; }
  .heading,nav,.controls,.links,.links button { display:flex; align-items:center; gap:.5rem; }
  .heading { width:100%; padding:1rem 1.3rem; border-radius:inherit; font-size:1.05rem; font-weight:650; text-align:start; }
  .heading svg, b { color:var(--primary); }
  .arrow { margin-inline-start:auto; }
  .heading[aria-expanded=true] .arrow { rotate:180deg; }
  .inner { padding: .3rem 1.25rem 1.2rem; }
  nav { margin-bottom:.75rem; flex-wrap:wrap; justify-content:space-between; font-size:.85rem; }
  .controls button,.links button { background:var(--surface-container); border-radius:.875rem; min-height:2.5rem; min-width:2.5rem; padding:.5rem .75rem; }
  .controls button:not(:nth-child(2)) { font-size:1.3rem; line-height:1; }
  .body { display:grid; grid-template-columns:minmax(0, 2.4fr) minmax(14rem,1fr); gap:1.4rem; }
  .matrix { display:grid; grid-auto-flow:column; grid-template-columns:3rem repeat(12,minmax(0,1fr)); grid-template-rows:repeat(7,1fr); gap:.28rem; }
  .matrix button,.matrix span { font-size:.76rem; display:grid; place-items:center; min-height:2rem; font-variant-numeric:tabular-nums; color:var(--on-surface-variant); }
  .matrix button { background:var(--surface-container); border-radius:.62rem; }
  .matrix .today { box-shadow:inset 0 0 0 1px var(--primary); }
  .matrix .filled { background:var(--primary-container); color:var(--on-primary-container); font-weight:650; }
  .matrix .dense { background:var(--primary); color:var(--on-primary); }
  .matrix [aria-pressed=true] { outline:2px solid var(--primary); outline-offset:1px; }
  .matrix button:hover:enabled { box-shadow:inset 0 0 0 2px var(--primary); }
  aside { background:var(--surface-container-low); padding:1rem; border-radius:1.1rem; }
  h3 { font-size:1rem; font-weight:660; }
  strong { display:block; font-weight:550; margin:.75rem 0 .35rem; font-size:.8rem; }
  .links button { flex:1; font-size:.83rem; background:var(--surface); justify-content:space-between; flex-wrap:wrap; }
  button:disabled { opacity:.48; }
  p { font-size:.78rem; margin-top:.65rem; color:var(--on-surface-variant); }
  @container(max-width:750px) {
    .body { grid-template-columns:minmax(0,1fr); }
    .inner { padding:.5rem .85rem 1rem; }
    .matrix { grid-auto-flow:row; grid-template-columns:repeat(7,minmax(0,1fr)); grid-template-rows:auto; }
    .matrix button { min-height:2.4rem; }
  }
</style>
