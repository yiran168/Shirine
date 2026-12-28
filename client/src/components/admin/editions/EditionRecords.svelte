<script lang="ts">
  import { onMount } from "svelte";
  import { editionsText } from "@i18n/editions";
  import { preflightText } from "@i18n/preflight";
  import { localInput, dateLabel, editionClient, type EditionProps, type Labels, type ShelfKind } from "./edition-api";
  import { publicationCheck } from "./preflight";
  const check = publicationCheck();
  type Tab = "schedule" | "journal" | "trash" | "incidents";
  type Log = { key: string; before: string | number | null; after: string | number | null };
  type Row = {
    id: number;
    kind: ShelfKind;
    title: string;
    version: string;
    revision: string;
    username?: string;
    updatedAt?: number;
    removedAt?: number;
    expiresAt?: number;
    receipts?: number;
    comments?: number;
    issue?: string;
    dueAt?: number;
    action: string;
    targetId: number;
    createdAt: number;
    changes: Log[];
    delivery: string;
    category: string;
    count: number;
    lastAt: number;
  };
  let { lang, tab, edit, message }: EditionProps & { tab: Tab } = $props();
  const { edition } = editionClient();
  const t = $derived(editionsText(lang));
  const name = (key: string) => (Object.hasOwn(t, key) ? t[key as keyof Labels] : key);
  const dataLabel = (key: string, value: Log["before"]) =>
    key === "dueAt" ? dateLabel(Number(value)) : value === null || value === "" ? "—" : String(value);
  const rowKey = (r: Row) => r.kind + ":" + r.id;
  let list = $state.raw<Row[]>([]);
  let nextCursor = "";
  let times = $state<Record<string, string>>({});
  let more = $state(false),
    loading = $state(false),
    saving = $state(false),
    failed = $state(false);
  let email = $state(false),
    feishu = $state(false),
    initial = $state("");
  let controller: AbortController | undefined;
  export function busy() {
    return saving;
  }
  export function changed() {
    if (tab === "incidents") return !!initial && initial !== String([email, feishu]);
    return (
      tab === "schedule" &&
      list.some(r => times[rowKey(r)] !== undefined && times[rowKey(r)] !== localInput(r.dueAt))
    );
  }
  async function load(append = false) {
    controller?.abort();
    const active = (controller = new AbortController());
    loading = true;
    failed = false;
    const cursor = tab === "journal" ? "?before=" + list.at(-1)?.id
      : nextCursor ? "?cursor=" + encodeURIComponent(nextCursor) : "?offset=" + list.length;
    const r = await edition<Row[]>(tab + (append ? cursor : ""), undefined, "GET", active.signal);
    if (active.signal.aborted) return;
    loading = false;
    if (!r.success || !r.data) {
      failed = true;
      return;
    }
    if (append) {
      // Rescheduling an earlier item can move it behind the current cursor.
      // Keep the displayed version and any local edits until an explicit refresh.
      const shown = new Set(list.map(rowKey));
      list = [...list, ...r.data.filter(item => !shown.has(rowKey(item)))];
    } else {
      times = {};
      list = r.data;
    }
    nextCursor = typeof r.nextCursor === "string" ? r.nextCursor : "";
    more = !!r.more;
    if (tab === "incidents") {
      email = !!r.email;
      feishu = !!r.feishu;
      initial = String([email, feishu]);
    }
  }
  onMount(() => {
    void load();
    return () => controller?.abort();
  });
  async function submit(row?: Row, cancel = false) {
    if (loading || saving) return;
    const time = row && times[rowKey(row)];
    const dueAt = cancel ? null : time ? Math.floor(new Date(time).getTime() / 1000) : row?.dueAt;
    if (tab === "schedule" && !cancel && (!dueAt || dueAt <= Date.now() / 1000)) return message(t.hint, true);
    saving = true;
    try {
      if (
        row &&
        tab === "schedule" &&
        !cancel &&
        (row.kind === "post" || row.kind === "moment") &&
        !(await check({ kind: row.kind, id: row.id, stored: true, revision: row.revision }))
      )
        return;
      const response =
        tab === "incidents"
          ? await edition(tab, { email, feishu })
          : tab === "trash"
            ? await edition("trash/restore", { id: row?.id, kind: row?.kind, version: row?.version }, "POST")
            : await edition(tab, {
                id: row?.id,
                kind: row?.kind,
                version: row?.version,
                revision: row?.revision,
                updatedAt: row?.updatedAt,
                dueAt,
              });
      if (!response.success) {
        message(response.error || t.error, true);
        return;
      }
      message(t.saved);
      if (row && tab === "schedule") {
        delete times[rowKey(row)];
        list = list.map(item =>
          item === row ? { ...item, dueAt: dueAt ?? undefined, version: response.version, issue: "" } : item,
        );
      } else if (row && tab === "trash" && (!more || nextCursor)) {
        list = list.filter(item => item !== row);
        if (!list.length && more) await load(true);
      } else await load();
    } finally {
      saving = false;
    }
  }
</script>
<div class="stack">
  <div class="records-heading">
    <h2>{t[tab]}</h2>
    <button type="button" class="m3-state-layer" disabled={loading||saving}
      onclick={()=>{if(!changed()||confirm(t.unsaved))void load();}}>↻ {t.refresh}</button>
  </div>
  <p class="note">{tab==="trash"?t.trashHint:tab==="schedule"?t.hint:tab==="incidents"?t.incidentHint:t.journalHint}</p>
  {#if tab==="incidents" && initial}
    <div class="panel row">
      <div class="fill">
        <label><input type="checkbox" bind:checked={email} disabled={saving}/>{t.email}</label>
        <label><input type="checkbox" bind:checked={feishu} disabled={saving}/>{t.feishu}</label>
      </div>
      <button type="button" class="primary m3-state-layer" disabled={!changed()||saving||loading} onclick={()=>submit()}>{t.save}</button>
    </div>
  {/if}
  {#each list as row}
    {#if tab==="journal"}
      <details class="panel">
        <summary>{name(row.action)} · {name(row.kind)} #{row.targetId}　<small>{row.username||"—"} · {dateLabel(row.createdAt)}</small></summary>
        {#if row.changes.length}
          <div class="diff line"><small></small><small>{t.previous}</small><small>{t.after}</small></div>
          {#each row.changes as change}
            <div class="diff line"><strong>{name(change.key)}</strong><span>{dataLabel(change.key,change.before)}</span><b>{dataLabel(change.key,change.after)}</b></div>
          {/each}
        {:else}<p class="note">{name(row.action)}</p>{/if}
      </details>
    {:else if tab==="incidents"}
      <div class="panel row">
        <div class="fill"><b>{name(row.category)} × {row.count}</b><small>{dateLabel(row.lastAt)}</small></div>
        <span class="pill">{name(row.delivery)}</span>
      </div>
    {:else}
      <article class="panel row" class:scheduled-entry={tab==="schedule"}>
        <div class="fill">
          <div><span class="pill">{name(row.kind)}</span> <small>#{row.id} · {dateLabel(row.removedAt||row.updatedAt)}</small></div>
          <b>{row.title}</b>
          {#if tab==="trash"}
            <small>{t.expires} {dateLabel(row.expiresAt)} · {t.comments} {row.comments} · {t.receipts} {row.receipts}</small>
          {:else if row.issue}<small class="error">{row.issue === "media" ? t.mediaPaused : row.issue === "attachments" ? preflightText(lang).invalidAttachments : t.paused}</small>{/if}
        </div>
        {#if tab==="trash"}
          <button type="button" disabled={saving||loading} onclick={()=>submit(row)} class="m3-state-layer primary">{t.restore}</button>
        {:else}
          <button type="button" class="m3-state-layer" disabled={saving||loading} onclick={()=>edit(row.kind==="post"?"post":"moment",row.id)}>{t.edit}</button>
          <form class="row" onsubmit={e=>{e.preventDefault();void submit(row);}}>
            <input type="datetime-local" required disabled={saving||loading} aria-label={t.dueAt+" · "+row.title}
              value={times[rowKey(row)]??localInput(row.dueAt)}
              oninput={e=>times[rowKey(row)]=e.currentTarget.value}/>
            <button type="submit" disabled={saving||loading} class="primary m3-state-layer">{row.dueAt?t.change:t.schedule}</button>
            {#if row.dueAt}
              <button type="button" class="m3-state-layer" disabled={saving||loading} onclick={()=>submit(row,true)}>{t.cancel}</button>
            {/if}
          </form>
        {/if}
      </article>
    {/if}
  {/each}
  {#if failed}<p role="alert">{t.error}</p>{/if}
  {#if loading}<p role="status">{t.busy}</p>
  {:else if more}<button class="m3-state-layer" type="button" disabled={saving} onclick={()=>load(true)}>{t.more}</button>
  {:else if !failed&&!list.length}<p class="note panel">{t.empty}</p>{/if}
</div>
<style>
  .diff {
    display: grid;
    grid-template-columns: minmax(3.2rem, 0.5fr) minmax(0, 1fr) minmax(0, 1fr);
    gap: 0.5rem;
    font-size: 0.82rem;
    overflow-wrap: anywhere;
  }
  .diff b {
    color: var(--primary);
  }
  form {
    max-width: 100%;
  }
  .records-heading {
    display: flex;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
  }
  @container (max-width: 42rem) {
    article.scheduled-entry {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      align-items: start;
    }
    article.scheduled-entry > .fill { display: contents; }
    article.scheduled-entry > .fill > :is(b, small) { grid-column: 1 / -1; }
    article.scheduled-entry > .fill > div { align-self: center; }
    article.scheduled-entry > button {
      grid-column: 2;
      grid-row: 1;
      max-width: 7rem;
    }
    article.scheduled-entry > form {
      display: grid;
      grid-column: 1 / -1;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      margin-top: 0.25rem;
    }
    article.scheduled-entry form input[type="datetime-local"] {
      grid-column: 1 / -1;
      width: 100%;
    }
    article.scheduled-entry form button:only-of-type { grid-column: 1 / -1; }
    article.scheduled-entry form button:not(.primary) { background: var(--surface-container); }
  }
</style>
