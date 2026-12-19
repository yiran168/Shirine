<script lang="ts">
  import { onMount, untrack } from "svelte";
  import Icon from "@components/atoms/display/Icon.svelte";
  import { request } from "@/services/api";
  import { getAdminText } from "@i18n/adminI18n";
  import { dialogExit, showModalDialog } from "@utils/modal-dialog";
  import { tasks, buildRequest, safeContext, readAnswer, parseTopic, restoreLinks, plainTags,
    type ApplyMode, type Task, type Surface, type Suggestion } from "@utils/writing-assistant";

  let { lang, surface, source, selected = false, privatePost = false, initial, title = "", onapply, onclose }: {
    lang: string; surface: Surface; source: string; selected?: boolean; privatePost?: boolean;
    initial?: Task; title?: string; onapply: (result: Suggestion) => boolean; onclose: () => void;
  } = $props();
  const ui = $derived(getAdminText(lang));
  const tr = $derived(ui.assistant);
  const context = $derived(safeContext(source));
  const available = $derived((Object.keys(tasks) as Task[]).filter(t => surface === "comment"
    ? t === "reply" : t !== "reply" && (surface === "post" || !["title", "summary", "tags"].includes(t))));
  let task = $state<Task>(untrack(() => initial || (surface === "comment" ? "reply" : source.trim() ? "polish" : "generate")));
  let instruction = $state(untrack(() => task === "generate" ? safeContext(title).clean : ""));
  let material = $state(untrack(() => task === "generate" ? "" : context.clean));
  let consent = $state(false);
  let configured = $state<boolean | null>(null);
  let paused = $state(false);
  let endpoint = $state("");
  let origin = $state("");
  let model = $state("");
  let models = $state<string[]>([]);
  let temperature = $state(0.5);
  let maxTokens = $state(untrack(() => surface === "comment" ? 512 : 3072));
  let loading = $state(false);
  let fetching = $state(false);
  let error = $state("");
  let incomplete = $state(false);
  let copied = $state(false);
  let result = $state("");
  let generated = $state<Task>("custom");
  let topic = $state<ReturnType<typeof parseTopic>>(null);
  let useFields = $state(false);
  let sameInput = $state(false);
  let controller: AbortController | null = null;
  const hasSource = $derived(!!material.trim());
  const needsConsent = $derived((hasSource || !!instruction.trim()) && (privatePost || surface === "comment"));
  const canReplace = $derived(sameInput && !!source.trim() && !context.hidden && !incomplete &&
    !result.includes("⟦URL") && !["title", "summary", "tags", "review", "continue", "outline", "generate"].includes(generated));
  const fieldMode = $derived(generated === "title" || generated === "tags" || generated === "summary" ? generated : null);

  async function status() {
    error = "";
    configured = null;
    const res = await request("/admin/ai/status");
    if (!res.success) { error = res.error || tr.failed; return; }
    endpoint = res.endpoint;
    origin = res.origin;
    model = res.model;
    paused = res.enabled === false;
    configured = res.configured;
  }
  onMount(() => { void status(); return () => controller?.abort(); });

  async function listModels() {
    fetching = true;
    error = "";
    const res = await request("/admin/ai/models", { method: "POST", body: JSON.stringify({ apiUrl: endpoint }) });
    fetching = false;
    if (res.success) models = res.models ?? [];
    else error = res.error || tr.failed;
  }

  async function generate() {
    if (loading || !configured || (needsConsent && !consent)) return;
    if (!material.trim() && !instruction.trim()) { error = tr.empty; return; }
    if (result && !confirm(ui.library.regenerate)) return;
    const active = new AbortController();
    controller = active;
    loading = true;
    error = result = "";
    topic = null;
    generated = task;
    incomplete = copied = false;
    sameInput = material === context.clean;
    try {
      const response = await fetch("/api/admin/ai/generate", {
        method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json", "X-Shirine-Session": "cookie" },
        signal: active.signal,
        body: JSON.stringify({ ...buildRequest(task, surface, instruction, material, lang),
          model, temperature, maxTokens, stream: true, apiUrl: endpoint }),
      });
      incomplete = await readAnswer(response, value => result = value, tr.failed);
      if (!incomplete && task === "generate" && surface === "post") {
        topic = parseTopic(result);
        if (topic) { result = topic.content; useFields = !source.trim() && !title.trim(); }
      }
      if (sameInput && ["format", "polish", "translate"].includes(task)) {
        result = restoreLinks(result, context.refs);
        if (context.refs.some(ref => !result.includes(ref))) sameInput = false;
      }
    } catch (e) {
      incomplete = Boolean(result);
      if (!active.signal.aborted) error = e instanceof Error ? e.message : tr.failed;
    } finally {
      loading = false;
      controller = null;
    }
  }
  function apply(mode: ApplyMode) {
    if (loading || !result.trim()) return;
    if (mode === "replaceAll" && source.trim() && !confirm(tr.confirm)) return;
    const text = mode === "tags" ? plainTags(result) : result.trim();
    const fields = useFields && topic ? { title: topic.title, description: topic.description, tags: topic.tags } : undefined;
    if (onapply({ mode, text, fields })) onclose();
    else error = tr.changed;
  }
  async function copy() {
    try { await navigator.clipboard.writeText(result); copied = true; } catch { error = tr.failed; }
  }
</script>

<dialog use:showModalDialog out:dialogExit oncancel={e => { e.preventDefault(); onclose(); }} aria-labelledby="writing-assistant-title">
  <header>
    <h2 id="writing-assistant-title"><Icon icon="material-symbols:auto-awesome-rounded" width="21"/>{ui.writing.ai}</h2>
    <button type="button" data-dialog-close aria-label={ui.writing.close} class="m3-state-layer" onclick={onclose}>
      <Icon icon="material-symbols:close-rounded" width="22"/>
    </button>
  </header>
  <section>
    {#if configured === false}
      <p role="status">{paused ? ui.assistantSettings.paused : tr.needsConfig}</p>
      <button type="button" class="m3-state-layer" onclick={status}>{ui.writing.retry}</button>
    {:else if configured}
      {#if surface !== "comment"}
        <div class="pills">
          {#each available as key}
            <button type="button" disabled={loading} aria-pressed={task === key} class="m3-state-layer"
              onclick={() => {
                if (task === key) return;
                if (key === "generate" && material === context.clean) material = "";
                else if (task === "generate" && !material) material = context.clean;
                consent = false;
                task = key;
              }}>{tr[key]}</button>
          {/each}
        </div>
      {/if}
      <label>{tr.instruction}
        <textarea bind:value={instruction} placeholder={tr.topic} disabled={loading} maxlength="1800" rows="2" oninput={() => consent = false}></textarea>
      </label>
      <details open={privatePost || surface === "comment" || context.filtered}>
        <summary>{tr.sent} · {selected ? tr.selection : hasSource ? tr.body : tr.none} · {material.length} {ui.writing.chars}</summary>
        {#if context.filtered}<p>{tr.private}</p>{/if}
        <textarea aria-label={tr.sent} rows="5" disabled={loading} bind:value={material} oninput={() => consent = false}></textarea>
        <div class="pills">
          <button type="button" disabled={loading} onclick={() => { material = context.clean; consent = false; }}>{selected ? tr.selection : tr.body}</button>
          <button type="button" disabled={loading} onclick={() => { material = ""; consent = false; }}>{tr.none}</button>
        </div>
      </details>
      <details>
        <summary>{tr.advanced} · {model}</summary>
        <label>{tr.model}
          <input list="assistant-models" disabled={loading} bind:value={model} maxlength="180" />
          <datalist id="assistant-models">{#each models as name}<option value={name}></option>{/each}</datalist>
        </label>
        <button type="button" disabled={loading || fetching} onclick={listModels}>{fetching ? "…" : tr.refresh}</button>
        <div class="columns">
          <label>{tr.temperature} · {temperature}<input type="range" min="0" max="1.5" step="0.1" disabled={loading} bind:value={temperature} /></label>
          <label>{tr.maxTokens}<input type="number" min="64" max="8192" disabled={loading} bind:value={maxTokens} /></label>
        </div>
      </details>
      <p>{tr.disclaimer} <strong>{origin}</strong></p>
      {#if needsConsent}<label class="check"><input type="checkbox" bind:checked={consent} disabled={loading} />{tr.consent}</label>{/if}
      {#if loading}
        <button type="button" class="run" onclick={() => controller?.abort()}>{tr.stop}</button>
      {:else}
        <button type="button" class="run" disabled={(needsConsent && !consent) || !model.trim() || (!instruction.trim() && !material.trim())}
          onclick={generate}>{result ? tr.regenerate : tr.ready}</button>
      {/if}
      {#if result || loading}
        <label>{loading ? tr.waiting : tr.result + " · " + tr[generated]}
          <textarea rows="9" readonly={loading} bind:value={result} oninput={() => copied = false}></textarea>
        </label>
        {#if topic}
          <label class="check"><input type="checkbox" bind:checked={useFields} />{tr.draftFields}</label>
          {#if useFields}
            <label>{ui.composer.title}<input bind:value={topic.title}/></label>
            <label>{ui.composer.description}<textarea rows="2" bind:value={topic.description}></textarea></label>
            <label>{ui.composer.tags}<input bind:value={topic.tags}/></label>
          {/if}
        {/if}
        <p class:warn={incomplete} role="status">{incomplete ? tr.incomplete : tr.reviewHint}</p>
      {/if}
    {:else if !error}
      <p role="status">…</p>
    {/if}
    {#if error}
      <p role="alert">{error}</p>
      {#if configured === null}<button type="button" onclick={status}>{ui.writing.retry}</button>{/if}
    {/if}
  </section>
  {#if result && !loading}
    <footer>
      <button type="button" onclick={copy}>{copied ? tr.copied : tr.copy}</button>
      {#if surface === "comment"}
        <button class="primary" type="button" onclick={() => apply("reply")}>{tr.apply}</button>
      {:else if fieldMode && surface === "post"}
        <button class="primary" type="button" onclick={() => fieldMode && apply(fieldMode)}>{tr.apply}</button>
      {:else if generated !== "review"}
        {#if canReplace}
          <button type="button" onclick={() => apply(selected ? "replace" : "replaceAll")}>{selected ? tr.replace : tr.replaceAll}</button>
        {/if}
        {#if source.trim()}<button type="button" onclick={() => apply("insert")}>{tr.insert}</button>{/if}
        <button class="primary" type="button" onclick={() => apply("append")}>{source.trim() ? tr.append : tr.apply}</button>
      {/if}
    </footer>
  {/if}
</dialog>

<style>
  dialog { position: fixed; inset: 0 0 0 auto; width: min(100%, 29rem); height: 100dvh; max-height: 100dvh; max-width: 100%; margin: 0; display: flex; flex-direction: column; color: var(--on-surface); background: var(--surface); border: 0; border-radius: 1.5rem 0 0 1.5rem; font-size: .86rem; overflow: hidden; }
  dialog::backdrop { background: rgb(0 0 0 / .32); }
  header, footer, h2, .pills, .check { display: flex; align-items: center; gap: .45rem; }
  header, footer { padding: .8rem 1.25rem; justify-content: space-between; background: var(--surface-container-low); flex: none; }
  h2 { font-size: 1.05rem; font-weight: 650; }
  section { padding: 1.2rem; display: flex; flex-direction: column; gap: 1rem; overflow-y: auto; overscroll-behavior: contain; }
  footer, .pills { flex-wrap: wrap; }
  footer { justify-content: flex-end; padding-bottom: max(.8rem, env(safe-area-inset-bottom)); }
  button, input, textarea { border: 1px solid var(--outline-variant); border-radius: .9rem; padding: .6rem .8rem; color: inherit; }
  button { min-height: 38px; }
  header button { border: 0; border-radius: 50%; padding: .6rem; }
  .pills button { padding: .35rem .7rem; border-radius: 1.25rem; font-size: .82rem; }
  button[aria-pressed="true"] { color: var(--on-primary-container); background: var(--primary-container); border-color: transparent; }
  .run, .primary { background: var(--primary); color: var(--on-primary); font-weight: 600; border-color: transparent; }
  button:disabled { opacity: .5; cursor: default; }
  summary { cursor: pointer; overflow-wrap: anywhere; }
  input:not([type="checkbox"]), textarea { width: 100%; display: block; margin-top: .35rem; background: var(--surface-container-low); }
  textarea { line-height: 1.65; resize: vertical; }
  :is(label,button) { min-width: 0; }
  .columns { display: grid; grid-template-columns: 1fr 1fr; gap: .8rem; }
  p { color: var(--on-surface-variant); font-size: .8rem; overflow-wrap: anywhere; }
  .warn, [role="alert"] { color: var(--error); }
  :focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
  @media (max-width: 620px) { dialog { border-radius: 0; } button { min-height: 44px; } input, textarea { font-size: 16px; } }
</style>
