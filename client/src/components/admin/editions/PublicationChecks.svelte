<script lang="ts">
  import { onDestroy, tick } from "svelte";
  import { preflightText } from "@i18n/preflight";
  import { dialogExit, showModalDialog } from "@utils/modal-dialog";
  import { publicImageUrl, remoteImage } from "@utils/import-media";
  import {
    embeddedImages,
    blocksPublication,
    targetLabel,
    type PublicationReport,
    type PublicationIssue,
  } from "../../../../../shared/publication-check";
  import { editionClient } from "./edition-api";
  import type { CheckInput } from "./preflight";

  let { lang }: { lang: string } = $props();
  const { edition } = editionClient();
  const t = $derived(preflightText(lang));
  let visible = $state(false),
    loading = $state(false),
    checking = $state(false),
    checked = $state(false);
  let issues = $state.raw<PublicationIssue[]>([]);
  let count = $state(0),
    accepted = $state(false),
    schedule = $state(false);
  let remote = $state.raw<string[]>([]);
  let finish: ((value: boolean) => void) | undefined, doc: CheckInput | undefined, controller: AbortController;
  const blocked = $derived(issues.some(item => blocksPublication(item.code, schedule)));
  const stale = $derived(issues.some(item => item.code === "draftChanged"));
  const privacy = $derived(
    issues.some(item => ["externalPrivate", "sharedAlbum", "mixed", "rawBucket", "exposed"].includes(item.code)),
  );
  function close(pass = false) {
    controller?.abort();
    visible = false;
    remote = [];
    issues = [];
    doc = undefined;
    finish?.(pass);
    finish = undefined;
  }
  onDestroy(() => close());
  export function check(input: CheckInput) {
    if (finish) return Promise.resolve(false);
    doc = input;
    schedule = "stored" in doc;
    return new Promise<boolean>(resolve => {
      finish = resolve;
      void run();
    });
  }
  async function run() {
    if (!doc) return;
    controller?.abort();
    const active = (controller = new AbortController());
    loading = true;
    checking = checked = accepted = false;
    count = 0;
    issues = [];
    remote = "stored" in doc ? [] : embeddedImages(doc).filter(url => publicImageUrl(url));
    // Keep quick, successful checks invisible. Avoid flashing a modal at each save.
    const timer = setTimeout(() => {
      if (!active.signal.aborted) visible = true;
    }, 350);
    const reply = await edition<PublicationReport>("check", doc, "POST", active.signal);
    clearTimeout(timer);
    if (active.signal.aborted) return;
    loading = false;
    if (reply.success && reply.data) {
      count = reply.data.objects + reply.data.links;
      issues = reply.data.issues;
    } else if (reply.code === "ACCESS_CHANGED" || reply.httpStatus === 401 || reply.httpStatus === 403) {
      issues = [{ code: "accessChanged" }];
      remote = [];
    } else issues = [{ code: schedule && reply.code === "CHANGED" ? "draftChanged" : "checkingFailed" }];
    if (remote.length > 12) issues = [...issues, { code: "tooMany" }];
    if (!issues.length && !remote.length) close(true);
    else {
      visible = true;
      await tick();
    }
  }
  async function verify() {
    if (checking || checked || !remote.length) return;
    const { signal } = controller;
    checking = true;
    const errors: PublicationIssue[] = [];
    for (let i = 0; i < Math.min(remote.length, 12); i += 3) {
      await Promise.all(
        remote.slice(i, i + 3).map(async raw => {
          const name = targetLabel(raw);
          try {
            await remoteImage(raw, name, signal);
          } catch {
            if (!signal.aborted) errors.push({ code: "externalFailed", target: name });
          }
        }),
      );
      if (signal.aborted) return;
    }
    issues = [...issues, ...errors];
    checking = false;
    checked = true;
  }
</script>
{#if visible}
  <dialog use:showModalDialog out:dialogExit aria-labelledby="before-publish-title"
    oncancel={event=>{event.preventDefault();close();}} data-publication-check>
    <header><h2 id="before-publish-title">{t.heading}</h2>
      {#if !stale}
        <button type="button" data-dialog-close class="m3-state-layer" onclick={()=>close()}>{schedule?t.backToList:t.back}</button>
      {/if}
    </header>
    <section>
      {#if loading}<progress aria-label={t.busy}></progress><p role="status">{t.busy}</p>
      {:else}
        {#if count}<p>{t.checked} · {count}</p>{/if}
        {#each issues as issue}
          <p class="issue" class:critical={blocksPublication(issue.code, schedule)}>
            {schedule&&issue.code==="checkingFailed"?t.scheduleUnavailable:t[issue.code]}{#if issue.target}<small>{issue.target}</small>{/if}
          </p>
        {/each}
        {#if remote.length}
          <p>{t.external} · {remote.length}</p>
          <button type="button" class="m3-state-layer" disabled={checking||checked} onclick={verify}>
            {checked?t.verified:checking?t.busy:t.verify}
          </button>
        {/if}
        {#if privacy}<label><input type="checkbox" bind:checked={accepted}/>{t.understand}</label>{/if}
      {/if}
    </section>
    <footer>
      {#if stale}
        <button type="button" data-dialog-close class="primary m3-state-layer" onclick={()=>close()}>{t.backToList}</button>
      {:else}
        <button type="button" class="m3-state-layer" disabled={loading||checking} onclick={run}>{t.retry}</button>
        <button type="button" class="primary m3-state-layer" disabled={blocked||loading||checking||(privacy&&!accepted)}
          onclick={()=>close(true)}>{schedule?t.schedule:t.proceed}</button>
      {/if}
    </footer>
  </dialog>
{/if}
<style>
  dialog {
    margin: auto;
    color: var(--on-surface);
    background: var(--surface);
    border: 1px solid var(--outline-variant);
    width: min(31rem, 94vw);
    max-height: 86dvh;
    border-radius: 1.6rem;
    box-shadow: 0 20px 70px #0002;
  }
  dialog[open] {
    display: flex;
    flex-direction: column;
  }
  dialog::backdrop {
    background: rgb(10 19 40/0.32);
  }
  header,
  footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 0.4rem;
    padding: 0.9rem 1.2rem;
  }
  section {
    overflow: auto;
    overscroll-behavior: contain;
    display: grid;
    gap: 0.55rem;
    padding: 0.2rem 1.2rem;
    color: var(--on-surface-variant);
    font-size: 0.9rem;
  }
  h2 {
    font-size: 1.15rem;
    font-weight: 700;
  }
  button {
    border-radius: 2rem;
    min-height: 44px;
    padding: 0.5rem 0.85rem;
    color: var(--primary);
    font-size: 0.87rem;
    font-weight: 600;
  }
  button:disabled {
    opacity: 0.45;
  }
  .primary {
    background: var(--primary);
    color: var(--on-primary);
  }
  .issue {
    padding: 0.85rem;
    border-radius: 0.9rem;
    background: var(--surface-container);
    line-height: 1.55;
    color: var(--on-surface);
  }
  small {
    display: block;
    margin-top: 0.25rem;
    overflow-wrap: anywhere;
    color: var(--on-surface-variant);
  }
  .critical {
    color: var(--error);
  }
  label {
    min-height: 44px;
    display: flex;
    align-items: center;
    gap: 0.6rem;
    color: var(--on-surface);
  }
  input,
  progress {
    accent-color: var(--primary);
  }
</style>
