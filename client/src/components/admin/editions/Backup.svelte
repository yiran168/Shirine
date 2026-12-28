<script lang="ts">
  import { onDestroy } from "svelte";
  import { backupsText } from "@i18n/backups";
  import { editionsText } from "@i18n/editions";
  import { buildArchive, previewRecords, readArchive } from "./archive";
  import { editionClient, type EditionProps } from "./edition-api";
  import {
    recordLabel,
    recordKey,
    type Archive,
    type Assessment,
    type RestoreStatus,
  } from "../../../../../shared/content-backup";

  let { lang, message }: EditionProps = $props();
  const client = editionClient();
  const { edition } = client;
  const t = $derived(backupsText(lang)),
    e = $derived(editionsText(lang));
  let include = $state(true),
    progress = $state(""),
    file = $state.raw<Archive>();
  let review = $state<Assessment[]>([]),
    selection = $state<Record<string, boolean>>({});
  let passwords = $state<Record<string, string>>({}),
    notice = $state(""),
    limit = $state(60);
  let exports = $state.raw<{ name: string; url: string }[]>([]),
    failedInventory = $state<string[]>([]);
  let operation = $state<"download" | "preview" | "apply" | null>(null);
  const working = $derived(operation !== null);
  const eligible = (row: Assessment) =>
    row.status === "ready" || row.status === "protected" || row.status === "missing";
  const chosen = $derived(review.filter(r => eligible(r) && selection[recordKey(r)]));
  const canApply = $derived(!!chosen.length && chosen.every(r => !r.password || !!passwords[recordKey(r)]?.trim()));
  let abort: AbortController | undefined,
    stop = false,
    disposed = false;
  function release() {
    for (const { url } of exports) URL.revokeObjectURL(url);
    exports = [];
  }
  onDestroy(() => {
    disposed = stop = true;
    abort?.abort();
    release();
  });
  export function busy() {
    return working;
  }
  export function changed() {
    return Object.values(passwords).some(v => !!v);
  }
  function reset() {
    review = [];
    file = undefined;
    selection = {};
    passwords = {};
    limit = 60;
    notice = "";
  }
  function start(task: NonNullable<typeof operation>) {
    progress = "";
    notice = "";
    operation = task;
    stop = false;
    abort = new AbortController();
    return abort.signal;
  }
  async function download() {
    if (working) return;
    release();
    failedInventory = [];
    const signal = start("download");
    try {
      const { created, files, incomplete, count } = await buildArchive(client, include, signal, (stage, n) => {
        progress = (stage === "inventory" ? t.inventory : e[stage as keyof typeof e]) + " · " + n;
      });
      if (signal.aborted) return;
      failedInventory = incomplete;
      const date = new Date(created).toISOString().slice(0, 10);
      exports = files.map((part, index) => ({
        name: `Shirine-${date}-${index + 1}.json`,
        url: URL.createObjectURL(part),
      }));
      notice = e.backup + " · " + count;
      if (files.length === 1) {
        const a = document.createElement("a");
        a.download = exports[0].name;
        a.href = exports[0].url;
        a.click();
      }
    } catch (error) {
      if (!signal.aborted) message(error instanceof RangeError ? t.size : e.error, true);
    } finally {
      operation = null;
    }
  }
  async function preview(raw?: File) {
    if (working || (!file && !raw)) return;
    if (raw) reset();
    const signal = start("preview");
    review = [];
    selection = {};
    passwords = {};
    try {
      const data = raw ? await readArchive(raw) : file!;
      if (signal.aborted) return;
      file = data;
      const results = await previewRecords(client, data.records, signal, n => (progress = n + " / " + data.records.length));
      if (signal.aborted) return;
      review = results;
      notice = t.previewDone;
    } catch (error) {
      if (!signal.aborted)
        message(
          error instanceof RangeError
            ? t.size
            : error instanceof TypeError || error instanceof SyntaxError
              ? t.invalid
              : e.error,
          true,
        );
    } finally {
      operation = null;
    }
  }
  function toggle() {
    selection = chosen.length ? {} : Object.fromEntries(review.filter(eligible).map(r => [recordKey(r), true]));
  }
  async function apply() {
    if (working || !file || !canApply || !confirm(t.confirm)) return;
    const data = file;
    const rows = new Set(chosen.map(recordKey));
    start("apply");
    let total = 0,
      done = 0;
    try {
      for (const [i, row] of review.entries()) {
        if (stop) break;
        const key = recordKey(row);
        if (!rows.has(key)) continue;
        progress = ++total + " / " + rows.size;
        const res = await edition<{ status: RestoreStatus }>(
          "backup/restore",
          {
            version: 1,
            item: data.records[i],
            ticket: row.ticket,
            password: row.password ? passwords[key] : undefined,
          },
          "POST",
        );
        if (disposed) return;
        if (!res.success || !res.data) {
          message(res.error || e.error, true);
          break;
        }
        row.status = res.data.status;
        delete selection[key];
        delete passwords[key];
        if (row.status === "restored") done++;
      }
      notice = t.restored + " " + done + " / " + rows.size;
    } finally {
      operation = null;
      passwords = {};
    }
  }
</script>
<div class="stack">
  <section class="panel stack">
    <h2>{t.download}</h2>
    <p>{t.info}</p>
    <small>{t.scope}</small>
    <div class="row">
      <label class="fill"><input type="checkbox" disabled={working} bind:checked={include}/>{t.catalog}</label>
      <button type="button" class="primary m3-state-layer" disabled={working} onclick={download}>{t.download}</button>
    </div>
    {#if failedInventory.length}<span role="alert">{t.incomplete} · {failedInventory.join(", ")}</span>{/if}
    <div class="row">{#each exports as out}<a href={out.url} download={out.name}>{out.name}</a>{/each}</div>
  </section>
  <section class="panel stack">
    <h2>{t.preview}</h2><small>{t.detail}</small>
    <label>{t.select}<input type="file" accept=".json,application/json" disabled={working}
      onchange={event=>{const input=event.currentTarget;const raw=input.files?.[0];input.value="";if(raw)void preview(raw);}}/></label>
    {#if file}
      <p>{new Date(file.created).toLocaleString()} · {file.records.length} · {t.inventory} {file.inventory.length}</p>
      {#if file.incomplete.length}<span role="alert">{t.incomplete} · {file.incomplete.join(", ")}</span>{/if}
      <div class="row">
        <button type="button" class="m3-state-layer" disabled={working} onclick={()=>preview()}>{t.again}</button>
        <button type="button" class="m3-state-layer" disabled={working} onclick={reset}>{t.clear}</button>
      </div>
    {/if}
  </section>
  {#if working}
    <div role="status" class="row"><span class="fill">{t[operation!]} · {progress}</span>
      <button type="button" class="m3-state-layer" onclick={()=>{stop=true;if(operation!=="apply")abort?.abort();}}>{t.stop}</button></div>
  {:else if notice}<p role="status">{notice}</p>{/if}
  {#if review.length && file}
    <section class="stack panel">
      <div class="row">
        <span class="fill">{t.selectable} {review.filter(eligible).length} / {review.length}</span>
        <button type="button" class="m3-state-layer" onclick={toggle} disabled={working} aria-pressed={!!chosen.length}>{t.all}</button>
        <button type="button" class="primary m3-state-layer" disabled={working||!canApply} onclick={apply}>{t.apply} · {chosen.length}</button>
      </div>
      <small>{t.skip} · {t.detail}</small>
      {#each review.slice(0,limit) as row,i (recordKey(row))}
        {@const key=recordKey(row)}
        <div class="line">
          <div class="row">
            <label class="fill"><input type="checkbox" disabled={!eligible(row)||working} bind:checked={selection[key]}/>
              <span>{e[row.kind]} #{row.id} · {recordLabel(file.records[i])}</span></label>
            <span class="pill">{t[row.status]}</span>
          </div>
          {#if row.password && selection[key]}
            <label>{t.pass}<input type="password" maxlength="128" autocomplete="new-password" disabled={working} bind:value={passwords[key]}/></label>
          {/if}
        </div>
      {/each}
      {#if review.length>limit}<button type="button" onclick={()=>limit+=60} class="m3-state-layer">{e.more}</button>{/if}
    </section>
  {/if}
</div>
<style>
  a {
    color: var(--primary);
    text-decoration: underline;
    text-underline-offset: 0.2em;
    overflow-wrap: anywhere;
  }
  .panel label.fill {
    display: flex;
    flex-direction: row;
    flex-wrap: nowrap;
  }
  label > span {
    overflow-wrap: anywhere;
    min-width: 0;
  }
  input[type="checkbox"] {
    flex: none;
  }
</style>
