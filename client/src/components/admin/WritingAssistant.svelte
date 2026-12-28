<script lang="ts">
  import { onMount, untrack } from "svelte";
  import Icon from "./workspace-icons";
  import { request } from "@/services/api";
  import { sourceText } from "@i18n/assistantSources";
  import WritingSources from "./WritingSources.svelte";
  import { annotateDraft, citedProse, publicReference, sourceNotes, type WritingSource } from "../../../../shared/writing-sources";
  import { getAdminText } from "@i18n/adminI18n";
  import { dialogExit, showModalDialog } from "@utils/modal-dialog";
  import { applyParagraphs, paragraphRequest, planParagraphs, reviewParagraphs, reviewsProse,
    type Change, type Paragraph } from "@utils/paragraph-review";
  import { tasks, assistantTarget, buildRequest, safeContext, readAnswer, parseTopic, restoreLinks, plainTags,
    type ApplyMode, type Task, type Surface, type Suggestion } from "@utils/writing-assistant";

  let { lang, surface, source, selected = false, privatePost = false, initial, title = "", onapply, onclose }: {
    lang: string; surface: Surface; source: string; selected?: boolean; privatePost?: boolean;
    initial?: Task; title?: string; onapply: (result: Suggestion) => boolean; onclose: () => void;
  } = $props();
  const ui = $derived(getAdminText(lang));
  const tr = $derived(ui.assistant);
  const context = $derived(safeContext(source));
  const available = $derived((Object.keys(tasks) as Task[]).filter(t => assistantTarget(surface, t)));
  let task = $state<Task>(untrack(() => initial || (surface === "comment" ? "reply" : source.trim() ? "polish" : "generate")));
  let instruction = $state(untrack(() => task === "generate" ? safeContext(title).clean : ""));
  let material = $state(untrack(() => task === "generate" ? "" : context.clean));
  const cp = $derived(ui.composer);
  const paragraphs = $derived(surface === "comment" || source.length > 300000 ? [] : planParagraphs(source));
  let byParagraph = $state(untrack(() => paragraphs.length > 1 || (context.hidden && !selected)));
  const supportsParagraphs = $derived(reviewsProse(task) && !!paragraphs.length);
  const separate = $derived(supportsParagraphs && byParagraph);
  const previewText = $derived(separate ? paragraphs.map(p => p.text).join("\n\n") : material);
  let review = $state.raw<{ changes: Change[]; skipped: number } | null>(null);
  let chosen = $state<number[]>([]);
  let inReview = $state(false);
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
  let received = $state(false);
  let generated = $state<Task>("custom");
  let topic = $state<ReturnType<typeof parseTopic>>(null);
  let useFields = $state(false);
  let sameInput = $state(false);
  let controller: AbortController | null = null;
  let sources = $state<WritingSource[]>([]);
  let citationReport = $state("");
  let incompleteCitations = $state(false);
  const citations = $derived(sourceText(lang));
  const allowSources = $derived(task === "generate" && (surface === "post" || surface === "moment"));
  const hasSource = $derived(!!previewText.trim());
  const needsConsent = $derived((hasSource || !!instruction.trim()) && (privatePost || surface === "comment"));
  const target = $derived(incomplete || incompleteCitations ? "copy" : assistantTarget(surface, generated));
  const normalizedTags = $derived(target === "tags" && !loading ? plainTags(result) : "");
  const invalidTags = $derived(target === "tags" && !loading && !normalizedTags);
  const canReplace = $derived(sameInput && !!source.trim() && !context.hidden &&
    !result.includes("⟦URL") && !["continue", "outline", "generate"].includes(generated));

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
    if (!previewText.trim() && !instruction.trim()) { error = tr.empty; return; }
    const refs = allowSources ? sources.map(item => ({...item})) : [];
    const notes = refs.length ? sourceNotes(refs) : undefined;
    if (refs.some(item => publicReference(item.url) === null)) { error = citations.badLink; return; }
    if (notes === null) { error = citations.invalid; return; }
    if (result && !confirm(ui.library.regenerate)) return;
    citationReport = "";
    incompleteCitations = !!notes;
    const active = new AbortController();
    controller = active;
    loading = true;
    received = false;
    error = result = "";
    topic = null;
    generated = task;
    incomplete = copied = false;
    const plan: Paragraph[] | null = separate ? paragraphs : null;
    review = null;
    chosen = [];
    inReview = !!plan;
    sameInput = !plan && material === context.clean;
    try {
      const payload = plan && reviewsProse(task)
        ? paragraphRequest(task, surface, instruction, plan, lang)
        : buildRequest(task, surface, instruction, material, lang);
      const response = await fetch("/api/admin/ai/generate", {
        method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json", "X-Shirine-Session": "cookie" },
        signal: active.signal,
        body: JSON.stringify({ ...payload, sources:notes,
          model, temperature, maxTokens, stream: true, apiUrl: endpoint }),
      });
      incomplete = await readAnswer(response, value => result = value, tr.failed);
      if (!incomplete && task === "tags") result = plainTags(result) || result;
      if (plan && !incomplete) review = reviewParagraphs(plan, result);
      if (!incomplete && task === "generate" && (surface === "post" || surface === "moment")) {
        topic = parseTopic(result);
        if (topic) { result = topic.content; useFields = !source.trim() && !title.trim(); }
        if (refs.length) {
          if (topic) {
            for (const key of ["title","description","tags","category","mood"] as const) {
              const value = topic[key];
              if (value) topic[key] = citedProse(value).replace(/\[\[(?:S-?\d+|CHECK)\]\]/gi,"").trim();
            }
          }
          const annotated = annotateDraft(result,refs,citations.check,citations.heading);
          result = annotated.text;
          incompleteCitations = false;
          citationReport = citations.report.replace("{used}",String(annotated.used)).replace("{checks}",String(annotated.checks));
        }
      }
      if (sameInput && ["format", "polish", "translate"].includes(task)) {
        result = restoreLinks(result, context.refs);
        if (context.refs.some(ref => !result.includes(ref))) sameInput = false;
      }
    } catch (e) {
      incomplete = Boolean(result);
      if (!active.signal.aborted) error = e instanceof Error ? e.message : tr.failed;
    } finally {
      received = !!result;
      loading = false;
      controller = null;
    }
  }
  function acceptChosen() {
    if (loading || incomplete || !review || !chosen.length) return;
    const text = applyParagraphs(source, review.changes, chosen);
    if (text && onapply({ text, mode: selected ? "replace" : "replaceAll" })) onclose();
    else error = tr.changed;
  }
  function apply(mode: ApplyMode) {
    if (loading || incomplete || incompleteCitations || !result.trim()) return;
    if (mode === "replaceAll" && source.trim() && !confirm(tr.confirm)) return;
    const text = mode === "tags" ? normalizedTags : result.trim();
    if (!text) return;
    const fields = useFields && topic ? { title: topic.title, description: topic.description, category: topic.category, tags: topic.tags, mood: topic.mood } : undefined;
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
      {#if allowSources}
        <WritingSources {lang} {loading} bind:sources onchange={() => { consent = false; error = ""; }}/>
      {/if}
      {#if supportsParagraphs}
        <label class="check"><input type="checkbox" disabled={loading} bind:checked={byParagraph}
          onchange={() => consent = false}/>{cp.perParagraph} · {paragraphs.length}</label>
      {/if}
      <details open={privatePost || surface === "comment" || context.filtered}>
        <summary>{tr.sent} · {selected ? tr.selection : hasSource ? tr.body : tr.none} · {previewText.length} {ui.writing.chars}</summary>
        {#if separate}
          <p>{cp.paragraphProtected}</p>
          <textarea aria-label={tr.sent} rows="5" readonly value={previewText}></textarea>
          <button type="button" class="m3-state-layer" disabled={loading} onclick={() => { byParagraph = false; consent = false; }}>{cp.wholeMode}</button>
          <p>{cp.paragraphHelp}</p>
        {:else}
        {#if context.filtered}<p>{tr.private}</p>{/if}
        <textarea aria-label={tr.sent} rows="5" disabled={loading} bind:value={material} oninput={() => consent = false}></textarea>
        <div class="pills">
          <button type="button" disabled={loading} onclick={() => { material = context.clean; consent = false; }}>{selected ? tr.selection : tr.body}</button>
          <button type="button" disabled={loading} onclick={() => { material = ""; consent = false; }}>{tr.none}</button>
        </div>
        {/if}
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
      {#if (task === "generate" || task === "tags") && (surface === "post" || surface === "moment")}<p>{cp.labelExamples}</p>{/if}
      <p>{tr.disclaimer} <strong>{origin}</strong></p>
      {#if needsConsent}<label class="check"><input type="checkbox" bind:checked={consent} disabled={loading} />{tr.consent}</label>{/if}
      {#if loading}
        <button type="button" class="run" onclick={() => controller?.abort()}>{tr.stop}</button>
      {:else}
        <button type="button" class="run" disabled={(needsConsent && !consent) || !model.trim() || (!instruction.trim() && !hasSource)}
          onclick={generate}>{result ? tr.regenerate : tr.ready}</button>
      {/if}
      {#if inReview && (result || loading)}
        <div class="paragraph-review" aria-live="polite" data-paragraph-review>
          {#if loading}
            <p role="status">{tr.waiting}</p><progress aria-label={tr.waiting}></progress>
          {:else if incomplete}
            <p class="warn">{tr.incomplete}</p>
          {:else if review}
            {#if review.skipped}<p class="warn">{cp.paragraphSkipped}</p>{/if}
            {#if review.changes.length}
              <strong>{cp.chooseChanges} · {review.changes.length}</strong>
              {#each review.changes as change (change.id)}
                <label class="proposal" class:picked={chosen.includes(change.id)}>
                  <input type="checkbox" value={change.id} bind:group={chosen} aria-label={cp.proposedText + " " + change.id} />
                  <span><small>{cp.oldText} · {change.id}</small>{change.text}<small>{cp.proposedText}</small>{change.proposed}</span>
                </label>
              {/each}
            {:else if !review.skipped}<p>{cp.paragraphKept}</p>{/if}
          {/if}
        </div>
      {:else if received || loading}
        <label>{loading ? tr.waiting : tr.result + " · " + tr[generated]}
          <textarea rows="9" readonly={loading} aria-invalid={invalidTags}
            aria-describedby="writing-result-hint" bind:value={result} oninput={() => copied = false}></textarea>
        </label>
        {#if citationReport}<p class="citations" role="status">{citationReport}</p>{/if}
        {#if incompleteCitations && !loading}<p class="warn">{citations.partial}</p>{/if}
        {#if topic}
          <label class="check"><input type="checkbox" bind:checked={useFields} />{surface === "moment" ? cp.momentFields : tr.draftFields}</label>
          {#if useFields}
            {#if surface === "post"}
              <label>{cp.title}<input bind:value={topic.title}/></label>
              <label>{cp.description}<textarea rows="2" bind:value={topic.description}></textarea></label>
            {:else}
              <label>{cp.mood}<input maxlength="16" bind:value={topic.mood}/></label>
            {/if}
            <label>{cp.category}<input maxlength="64" bind:value={topic.category}/></label>
            <label>{ui.composer.tags}<input bind:value={topic.tags}/></label>
          {/if}
        {/if}
        <p id="writing-result-hint" class:warn={incomplete || invalidTags} role="status">
          {incomplete ? tr.incomplete : invalidTags ? tr.invalidTags : tr.reviewHint}
        </p>
      {/if}
    {:else if !error}
      <p role="status">…</p>
    {/if}
    {#if error}
      <p role="alert">{error}</p>
      {#if configured === null}<button type="button" onclick={status}>{ui.writing.retry}</button>{/if}
    {/if}
  </section>
  {#if inReview && review?.changes.length && !loading}
    <footer>
      <span>{chosen.length} / {review.changes.length}</span>
      <button type="button" class="primary m3-state-layer" disabled={!chosen.length} onclick={acceptChosen}>{cp.applyChosen}</button>
    </footer>
  {:else if result.trim() && !loading && !inReview}
    <footer>
      <button type="button" onclick={copy}>{copied ? tr.copied : tr.copy}</button>
      {#if target === "body"}
        {#if canReplace}
          <button type="button" onclick={() => apply(selected ? "replace" : "replaceAll")}>{selected ? tr.replace : tr.replaceAll}</button>
        {/if}
        {#if source.trim()}<button type="button" onclick={() => apply("insert")}>{tr.insert}</button>{/if}
        <button class="primary" type="button" onclick={() => apply("append")}>{source.trim() ? tr.append : tr.apply}</button>
      {:else if target && target !== "copy"}
        {@const mode = target}
        <button class="primary" type="button" disabled={invalidTags} onclick={() => apply(mode)}>{tr.apply}</button>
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
  .paragraph-review { display: grid; gap: .8rem; font-size: .92rem; }
  .citations { color:var(--primary); font-weight:600; }
  .proposal { display: grid; grid-template-columns: auto minmax(0,1fr); gap: .8rem; padding: .9rem; background: var(--surface-container-low); border-radius: 1rem; border: 1px solid var(--outline-variant); cursor: pointer; }
  .proposal.picked { border-color: var(--primary); background: var(--surface-container); }
  .proposal input { align-self: start; width: 1.15rem; height: 1.15rem; accent-color: var(--primary); }
  .proposal span { white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.65; }
  .proposal small { display: block; font-weight: 650; color: var(--on-surface-variant); }
  .proposal small:last-of-type { color: var(--primary); margin-top: .65rem; }
  .warn, [role="alert"] { color: var(--error); }
  :focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
  @media (max-width: 620px) { dialog { border-radius: 0; } button { min-height: 44px; } input, textarea { font-size: 16px; } }
</style>
