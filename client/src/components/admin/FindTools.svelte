<script lang="ts">
  import { onMount } from "svelte";
  import { findToolsText } from "@i18n/findText";
  import { matchesOf, replaceLiteral } from "@utils/literal-search";
  import Icon from "./workspace-icons";

  let {
    lang,
    content,
    initial,
    goal,
    busy,
    closeLabel,
    move,
    apply,
    close,
    setGoal,
  }: {
    lang: string;
    content: string;
    initial: string;
    goal: number;
    busy: boolean;
    closeLabel: string;
    move: (start: number, end: number) => Promise<void>;
    apply: (result: string, start: number, end: number) => void;
    close: () => void;
    setGoal: (n: number) => void;
  } = $props();
  const t = $derived(findToolsText(lang));
  let needle = $state(""),
    replacement = $state(""),
    position = $state(0),
    notice = $state("");
  let visited = false;
  let search: HTMLInputElement;
  const hits = $derived(matchesOf(content, needle));
  const current = $derived(Math.min(position, Math.max(0, hits.length - 1)));
  export function focus() {
    search.focus();
    search.select();
  }
  onMount(() => {
    needle = initial;
    focus();
  });

  async function go(delta: number, keyboardTarget?: HTMLInputElement) {
    if (!hits.length) return;
    position = visited ? (current + delta + hits.length) % hits.length : delta < 0 ? hits.length - 1 : current;
    visited = true;
    await move(hits[position], hits[position] + needle.length);
    if (keyboardTarget?.isConnected) keyboardTarget.focus({ preventScroll: true });
  }
  function replace(all: boolean) {
    if (busy || !needle || needle === replacement || !hits.length) return;
    if (all && !confirm(t.verify + " (" + hits.length + ")?")) return;
    const change = replaceLiteral(content, needle, replacement, all ? undefined : current);
    if (!change) {
      notice = t.oversize;
      return;
    }
    notice = t.updated + " · " + change.count;
    const next = matchesOf(change.result, needle).findIndex(hit => hit >= change.end);
    position = next < 0 ? 0 : next;
    visited = false;
    apply(change.result, change.start, change.end);
  }
  function key(event: KeyboardEvent) {
    if (event.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
    if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      void go(event.shiftKey ? -1 : 1, event.currentTarget as HTMLInputElement);
    }
  }
</script>
<div class="find-panel">
  <div>
    <input bind:this={search} type="search" maxlength="1024" placeholder={t.find} aria-label={t.find}
      bind:value={needle} oninput={()=>{position=0;visited=false;notice="";}} onkeydown={key}/>
    <span aria-live="polite">{hits.length?current+1+" / "+hits.length:needle?t.none:""}</span>
    <button type="button" class="m3-state-layer" aria-label={t.previous} disabled={!hits.length} onclick={()=>go(-1)}>↑</button>
    <button type="button" class="m3-state-layer" aria-label={t.next} disabled={!hits.length} onclick={()=>go(1)}>↓</button>
    <button type="button" class="m3-state-layer" aria-label={closeLabel} onclick={close}><Icon icon="material-symbols:close-rounded" width="18"/></button>
  </div>
  <div>
    <input bind:value={replacement} type="text" maxlength="4096" placeholder={t.with} aria-label={t.with} onkeydown={key}/>
    <button type="button" class="m3-state-layer" disabled={busy || !hits.length || needle===replacement} onclick={()=>replace(false)}>{t.replace}</button>
    <button type="button" class="m3-state-layer" disabled={busy || !hits.length || needle===replacement} onclick={()=>replace(true)}>{t.all}</button>
  </div>
  <div>
    <label>{t.goal} <input type="number" value={goal||""} placeholder={t.off} min="0" max="1000000" inputmode="numeric"
      onkeydown={e=>{if(e.key==="Enter")e.preventDefault();if(e.key==="Escape")key(e);}}
      oninput={e=>setGoal(Math.min(1000000,Math.max(0,Math.trunc(e.currentTarget.valueAsNumber||0))))}/></label>
    <span role="status">{notice}</span>
  </div>
  <small>{t.notice}</small>
</div>

<style>
  .find-panel {
    display: grid;
    gap: 0.35rem;
    border: 1px solid var(--outline-variant);
    border-radius: 1rem;
    background: var(--surface-container);
    padding: 0.7rem;
    max-height: 40dvh;
    overflow: auto;
    overscroll-behavior: contain;
  }
  .find-panel > div,
  label {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.35rem;
  }
  input {
    min-width: 0;
    flex: 1 1 6rem;
    max-width: 100%;
    padding: 0.45rem 0.7rem;
    border-radius: 0.7rem;
    background: var(--surface);
    color: var(--on-surface);
  }
  input[type="number"] {
    max-width: 7rem;
  }
  small {
    color: var(--on-surface-variant);
    line-height: 1.5;
  }
  button {
    display: grid;
    place-items: center;
    min-width: 2.15rem;
    min-height: 2.15rem;
    border-radius: 0.7rem;
    padding-inline: 0.6rem;
    font-weight: 600;
    color: var(--primary);
  }
  button:disabled {
    opacity: 0.45;
  }
  span {
    font-variant-numeric: tabular-nums;
    color: var(--primary);
  }
  @media (pointer: coarse), (max-width: 700px) {
    input {
      font-size: 16px;
    }
    button {
      min-height: 44px;
      min-width: 44px;
    }
  }
</style>
