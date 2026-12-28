<script lang="ts">
  import { onMount } from "svelte";
  import { editionsText } from "@i18n/editions";
  import { maintenanceText } from "@i18n/maintenance";
  import { preflightText } from "@i18n/preflight";
  import { publicImageUrl } from "@utils/import-media";
  import {
    ageChoices,
    type HealthRow,
    type HealthDetail,
    type HealthProposal,
  } from "../../../../../shared/content-health";
  import { dateLabel, editionClient, type EditionProps } from "./edition-api";

  let { lang, message, edit }: EditionProps = $props();
  const { edition } = editionClient();
  const t = $derived(maintenanceText(lang)),
    e = $derived(editionsText(lang)),
    p = $derived(preflightText(lang));
  const filters = ["all", "old", "duplicate", "question"] as const;
  type Filter = (typeof filters)[number];
  type Result = "unknown" | "valid" | "broken";
  let filter = $state<Filter>("all"),
    days = $state(180);
  let list = $state.raw<HealthRow[]>([]),
    more = $state(false),
    loading = $state(false),
    failed = $state(false);
  let request: AbortController | undefined,
    selected = $state(0),
    working = $state<"" | "detail" | "links" | "ai" | "save">("");
  let info = $state.raw<HealthDetail>(),
    agreed = $state(false),
    supplement = $state(""),
    saved = $state(false);
  let notes = $state<string[]>([]),
    links = $state<Record<string, Result>>({});
  const remote = $derived(info?.remote.filter(raw => !!publicImageUrl(raw)) ?? []);
  const before = $derived(Math.floor(Date.now() / 1000) - days * 86400);
  export function busy() {
    return working === "save" || working === "ai";
  }
  export function changed() {
    return !!supplement.trim() && !saved;
  }
  function reset() {
    if (busy() || (changed() && !confirm(e.unsaved))) return false;
    request?.abort();
    loading = false;
    working = "";
    selected = 0;
    info = undefined;
    links = {};
    notes = [];
    supplement = "";
    agreed = saved = false;
    return true;
  }
  function openEditor(id: number, resume = false) {
    if (!reset()) return;
    edit("post", id, resume);
  }
  async function load(next = filter, age = days, append = false) {
    if (append ? !!working : !reset()) return;
    filter = next;
    days = age;
    const current = (request = new AbortController());
    failed = false;
    loading = true;
    const route = "health?filter=" + next + "&days=" + age + (append ? "&before=" + list.at(-1)?.id : "");
    const response = await edition<HealthRow[]>(route, undefined, "GET", current.signal);
    if (current.signal.aborted) return;
    loading = false;
    if (!response.success || !response.data) {
      failed = true;
      return;
    }
    list = append ? [...list, ...response.data] : response.data;
    more = !!response.more;
  }
  onMount(() => {
    void load();
    return () => request?.abort();
  });
  async function inspect(id: number) {
    const wasOpen = selected === id;
    if (!reset() || wasOpen) return;
    selected = id;
    working = "detail";
    const current = (request = new AbortController());
    const res = await edition<HealthDetail>("health/" + id, undefined, "GET", current.signal);
    if (current.signal.aborted) return;
    working = "";
    if (!res.success || !res.data) {
      message(res.error || e.error, true);
      selected = 0;
      return;
    }
    info = res.data;
  }
  async function checkLinks() {
    if (working || !info) return;
    const abort = (request = new AbortController());
    working = "links";
    links = {};
    for (let i = 0; i < remote.length; i += 3) {
      await Promise.all(
        remote.slice(i, i + 3).map(async url => {
          let result: Result = "unknown";
          const controller = new AbortController(),
            cancel = () => controller.abort();
          abort.signal.addEventListener("abort", cancel, { once: true });
          const timer = setTimeout(cancel, 8000);
          try {
            const res = await fetch(url, {
              method: "HEAD",
              mode: "cors",
              credentials: "omit",
              referrerPolicy: "no-referrer",
              signal: controller.signal,
              redirect: "error",
            });
            if (res.ok) result = "valid";
            else if (res.status === 404 || res.status === 410) result = "broken";
          } catch {
            /* Cross-origin restrictions are not proof that a link is dead. */
          } finally {
            clearTimeout(timer);
            abort.signal.removeEventListener("abort", cancel);
          }
          if (!abort.signal.aborted) links[url] = result;
        }),
      );
      if (abort.signal.aborted) return;
    }
    working = "";
  }

  async function generate() {
    if (working || !info?.consent || !agreed || (changed() && !confirm(e.unsaved))) return;
    const current = (request = new AbortController());
    working = "ai";
    const res = await edition<HealthProposal>(
      "health/" + info.id + "/propose",
      { consent: info.consent, revision: info.revision, lang },
      "POST",
      current.signal,
    );
    if (current.signal.aborted) return;
    working = "";
    agreed = false;
    if (!res.success || !res.data) {
      message(res.error || e.error, true);
      return;
    }
    supplement = res.data.supplement;
    notes = res.data.notes;
  }
  async function save() {
    if (working || !info || !supplement.trim() || saved || info.draft) return;
    working = "save";
    const res = await edition("health/" + info.id + "/draft", { supplement, revision: info.revision }, "POST");
    working = "";
    if (!res.success) {
      message(res.error || e.error, true);
      return;
    }
    saved = true;
    message(t.draft);
  }
</script>

<div class="stack">
  <div class="row">
    <h2 class="fill">{e.health}</h2>
    <button class="m3-state-layer" type="button" onclick={()=>load()} disabled={loading||busy()}>↻ {e.refresh}</button>
  </div>
  <small>{t.summary}</small>
  <div class="row">
    {#each filters as name}
      <button type="button" class="m3-state-layer" disabled={loading||busy()} aria-pressed={filter===name}
        class:primary={filter===name} onclick={()=>load(name)}>{t[name]}</button>
    {/each}
    <label>{t.old}
      <select value={days} disabled={busy()||loading} onchange={event=>{const age=+event.currentTarget.value;event.currentTarget.value=String(days);void load("old",age);}}>
        {#each ageChoices as n}<option value={n}>{n} {t.days}</option>{/each}
      </select>
    </label>
  </div>
  {#if failed}<p role="alert">{e.error}</p>{/if}
  {#each list as row (row.id)}
    <article class="panel">
      <div class="row">
        <div class="fill">
          <strong>{row.title}</strong>
          <small>#{row.id} · {dateLabel(row.updatedAt)}</small>
          <div class="row">
            {#if row.updatedAt<=before}<span class="pill">{t.old}</span>{/if}
            {#if row.duplicate}<button type="button" class="m3-state-layer" disabled={busy()} onclick={()=>openEditor(row.duplicate!)}>{t.duplicate} #{row.duplicate}</button>{/if}
            {#if row.questions}<span class="pill">{t.question} · {row.questions}</span>{/if}
          </div>
        </div>
        <button type="button" class="m3-state-layer" disabled={busy()||loading} onclick={()=>openEditor(row.id)}>{t.open}</button>
        <button type="button" class="m3-state-layer" class:primary={selected!==row.id} aria-expanded={selected===row.id}
          disabled={busy()||loading} onclick={()=>inspect(row.id)}>{selected===row.id?t.close:t.check}</button>
      </div>
      {#if selected===row.id}
        {#if working==="detail"}<p class="note" role="status">{p.busy}</p>
        {:else if info}
          <div class="stack detail">
            <strong>{p.checked} · {info.check.objects+info.check.links}</strong>
            {#each info.check.issues as issue}
              <p class="line">{p[issue.code]} {issue.target||""}</p>
            {:else}<small>{t.empty}</small>{/each}
            {#if remote.length}
              <details>
                <summary>{t.external} · {remote.length}</summary>
                <p class="note">{t.externalNote}</p>
                {#each remote as url}
                  <p class="line"><span>{url}</span> {#if links[url]}<strong class:error={links[url]==="broken"}>{t[links[url]]}</strong>{/if}</p>
                {/each}
                <button class="m3-state-layer" type="button" disabled={!!working} onclick={checkLinks}>{working==="links"?e.busy:t.external}</button>
              </details>
            {/if}
            {#if !info.excerpt}
              <small>{t.private}</small>
            {:else if info.draft||saved}
              <p role="status">{saved?t.draft:t.conflict}</p>
              <button class="m3-state-layer primary" type="button" onclick={()=>openEditor(row.id,true)}>{t.review}</button>
            {:else}
              {#if info.questions.length}
                <div><h3>{t.question}</h3><small>{t.questionHint}</small></div>
                <ul>{#each info.questions as q}<li>{q}</li>{/each}</ul>
              {/if}
              {#if info.consent}
                <details><summary>{t.source}</summary><pre>{info.excerpt}</pre>
                  <ul>{#each info.questions as q}<li>{q}</li>{/each}</ul>
                </details>
                <div>
                  <strong>{info.origin} · {info.model}</strong>
                  <label><input type="checkbox" disabled={!!working} bind:checked={agreed}/>{t.agree}</label>
                </div>
                <button type="button" class="primary m3-state-layer" disabled={!!working||!agreed} onclick={generate}>{working==="ai"?t.generating:t.generate}</button>
              {:else}<p class="note">{t.disabled}</p>{/if}
              {#if notes.length}<ul>{#each notes as note}<li>{note}</li>{/each}</ul>{/if}
              <label>{t.append}
                <textarea placeholder={t.appendHint} rows="7" maxlength="6000" disabled={busy()} bind:value={supplement}></textarea>
              </label>
              <div class="row">
                <small class="fill">{t.appendHint}</small>
                <button type="button" class="primary m3-state-layer" disabled={!!working||!supplement.trim()} onclick={save}>{t.prepare}</button>
              </div>
            {/if}
          </div>
        {/if}
      {/if}
    </article>
  {/each}
  {#if loading}<p role="status">{e.busy}</p>
  {:else if more}<button type="button" class="m3-state-layer" disabled={!!working} onclick={()=>load(filter,days,true)}>{e.more}</button>
  {:else if !failed&&!list.length}<p>{e.empty}</p>{/if}
</div>
<style>
  .stack .row select {
    width: auto;
  }
  .detail {
    margin-top: 1rem;
    padding-top: 1rem;
    border-top: 1px solid var(--outline-variant);
    font-size: 0.9rem;
    overflow-wrap: anywhere;
  }
  ul {
    list-style: disc;
    padding-inline-start: 1.25rem;
    line-height: 1.7;
  }
  pre {
    white-space: pre-wrap;
    max-height: 17rem;
    overflow: auto;
    padding: 0.8rem;
    background: var(--surface-container);
    border-radius: 1rem;
  }
  textarea {
    line-height: 1.6;
    resize: vertical;
  }
  label {
    overflow-wrap: anywhere;
  }
</style>
