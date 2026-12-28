<script lang="ts">
  import { onMount } from "svelte";
  import { authStore } from "@/stores/auth";
  import { getCurrentLang } from "@i18n/current-language";
  import { pointUnit } from "@i18n/userMenu";
  import { readingText } from "@i18n/reading";
  import { reading, shelf, type ShelfEntry, type ItemKind, type Topic } from "@/stores/reading.svelte";
  import SaveReading from "@components/molecules/SaveReading.svelte";
  import { albumPath } from "@utils/album-path";
  import { momentLink } from "@utils/moment-link";
  import {
    clearProgress, flushProgress, progressEnabled, rememberProgress, resumable, resumeFragment,
  } from "@utils/reading-progress";

  let { uid, member }: { uid: number; member: boolean } = $props();
  const t = readingText(getCurrentLang());
  const tabs = ["saved", "progress", "updates", "following", "unlocks", "ledger"] as const;
  type Tab = (typeof tabs)[number];
  let tab = $state<Tab | null>(null);
  let rows = $state.raw<ShelfEntry[]>([]);
  let more = $state(false),
    working = $state(false),
    failed = $state(false),
    loaded = $state(false);
  let folder = $state("*");
  let remember = $state(true);
  let clearing = $state<number>();
  let generation = 0;
  let pending: AbortController | undefined;
  function cancelRead() {
    generation++;
    pending?.abort();
    pending = undefined;
  }
  const folders = $derived([...new Set(shelf.saved.map(item => item.folder))]);
  const unread = $derived(rows.some(r => r.unread));
  function href(row: ShelfEntry) {
    if (row.kind === "moment") return momentLink(row.id);
    if (row.kind === "album") return albumPath(row);
    if (row.kind === "moments") return "/moments/";
    if (row.kind === "posts") return "/";
    const resume = tab === "progress" && remember && resumable(row.percent ?? 0);
    return row.slug ? "/posts/" + encodeURIComponent(row.slug) + "/" + (resume ? resumeFragment : "") : "";
  }
  function openEntry(event: MouseEvent, row: ShelfEntry) {
    if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    // Let Swup read the link before Svelte removes the drawer from the DOM.
    const viewer = uid;
    window.setTimeout(() => {
      if (authStore.user?.id === viewer) authStore.closeUserDrawer();
    }, 0);
    if (tab !== "progress" || !remember || !row.percent || !resumable(row.percent)) return;
    const current = document.querySelector<HTMLElement>(`[data-public-read="post:${row.id}"]`);
    if (current && authStore.user?.id === uid && progressEnabled(uid)) {
      const request = new CustomEvent("shirine:resume-reading", { cancelable: true, detail: row.percent });
      if (!current.dispatchEvent(request)) {
        event.preventDefault();
        event.stopPropagation();
      }
    }
  }
  const displayType = (type?: string) =>
    type === "post_unlock" || type === "album_unlock" || type === "checkin" ? t[type] : t.adjust;
  onMount(() => {
    remember = progressEnabled(uid);
    void shelf.load(uid);
    return cancelRead;
  });
  async function load(next: Tab, append = false) {
    cancelRead();
    const token = generation;
    const controller = (pending = new AbortController());
    tab = next;
    failed = loaded = false;
    working = true;
    if (!append) {
      rows = [];
      more = false;
    }
    const params = new URLSearchParams();
    if (next === "saved" && folder !== "*") params.set("folder", folder.slice(1));
    if (append) {
      if (next === "updates") params.set("before", String(rows.at(-1)?.event));
      else params.set("offset", String(rows.length));
    }
    const path = (next === "unlocks" || next === "ledger" ? "account/" : "") + next;
    // Lists need the result of any save made immediately before opening
    // the drawer. An unavailable list must not block the ledger or progress.
    if (next === "saved" || next === "following" || next === "progress") {
      const ready = await (next === "progress" ? flushProgress(uid) : shelf.settled(uid));
      if (token !== generation || uid !== authStore.user?.id) return;
      if (!ready) {
        pending = undefined;
        working = false;
        failed = true;
        return;
      }
    }
    const result = await reading<ShelfEntry[]>(
      path + (params.size ? "?" + params : ""),
      undefined,
      false,
      controller.signal,
    );
    if (token !== generation || uid !== authStore.user?.id) return;
    pending = undefined;
    working = false;
    if (!result.success || !result.data) {
      failed = true;
      return;
    }
    rows = append ? [...rows, ...result.data] : result.data;
    more = !!result.more;
    loaded = true;
  }
  async function follow(kind: Topic, id: number, enabled: boolean, box?: HTMLInputElement) {
    const token = generation;
    const success = await shelf.subscribe(kind, id, enabled);
    if (token !== generation || uid !== authStore.user?.id) return;
    failed = !success;
    if (!success && box) box.checked = !enabled;
    // Global topics are already reactive. Reload only for a removed row
    // or when global topics could shift the next pagination offset.
    if (success && (id || more)) await load("following");
  }
  async function mark() {
    const through = rows[0]?.event;
    if (!through || uid !== authStore.user?.id) return;
    const token = generation;
    const r = await reading("seen", { through });
    if (uid !== authStore.user?.id) return;
    if (!r.success) {
      if (token === generation) failed = true;
      return;
    }
    await authStore.refreshUpdates();
    if (token === generation && uid === authStore.user?.id && tab === "updates") await load("updates");
  }
  async function clear(id: number) {
    if (clearing) return;
    clearing = id;
    const token = generation;
    const success = await clearProgress(uid, id);
    clearing = undefined;
    if (token !== generation || uid !== authStore.user?.id || tab !== "progress") return;
    if (success) await load("progress");
    else failed = true;
  }
</script>
<section aria-label={t.saved}>
  <div class="tabs">
    {#each tabs as name}
      {#if member || (name!=="ledger" && name!=="unlocks")}
        <button class="m3-state-layer" type="button" aria-expanded={name===tab} onclick={()=>{
          if(name===tab){cancelRead();tab=null;}else void load(name);
        }}>{t[name]}{#if name==="updates" && authStore.unreadUpdates}<span class="badge" aria-label={t.alert}>●</span>{/if}</button>
      {/if}
    {/each}
  </div>
  {#if tab}
    <div class="panel">
      {#if tab==="saved"}
        <div class="folder-picker">
          <select aria-label={t.folder} bind:value={folder} onchange={event=>{folder=event.currentTarget.value;void load("saved");}}>
            <option value="*">{t.all}</option>
            {#each folders as f}<option value={"="+f}>{f||t.defaultFolder}</option>{/each}
          </select>
        </div>
      {:else if tab==="progress"}
        <label><input type="checkbox" checked={remember} onchange={e=>{remember=e.currentTarget.checked;rememberProgress(uid,remember);}}/>{t.remember}</label>
      {:else if tab==="updates"}
        <div class="line">{#if unread}<button type="button" class="m3-state-layer" onclick={mark}>{t.mark}</button>{/if}
          <button type="button" class="m3-state-layer" onclick={()=>load("following")}>{t.following} ›</button>
        </div>
      {:else if tab==="following"}
        <p>{t.readHint}</p>
        {#each ["posts","moments"] as topic}
          {@const key=topic as "posts"|"moments"}
          {@const checked=shelf.follows.some(row=>row.kind===key)}
          <label><input type="checkbox" disabled={working||shelf.busy||!shelf.ready} {checked} onchange={e=>follow(key,0,!checked,e.currentTarget)}/>{t[key]}</label>
        {/each}
      {/if}
      {#each rows as row}
        {#if tab==="ledger"}
          <div class="line item">
            <div class="title"><b>{displayType(row.type)}</b><small>{new Date(row.createdAt!*1000).toLocaleDateString()} · {t.balance} {row.balance}</small></div>
            <strong>{Number(row.amount)>0?"+":""}{row.amount}</strong>
          </div>
        {:else if tab!=="following" || (row.kind!=="posts" && row.kind!=="moments")}
          <div class="line item">
            <div class="title">
              {#if href(row) && row.available!==null}
                <a href={href(row)} onclickcapture={event=>openEntry(event,row)}>{#if row.unread}<span class="badge">● </span>{/if}{row.title||t[row.kind]}</a>
              {:else}
                <b>{row.title||t.missing}</b>
              {/if}
              <small>{t[row.kind]}{#if row.folder} · {row.folder}{/if}
                {#if row.createdAt} · {new Date(row.createdAt*1000).toLocaleDateString()}{/if}
                {#if row.cost!==undefined} · {row.cost} {pointUnit(getCurrentLang(),row.cost)}{/if}
                {#if row.percent} · {row.percent}%{/if}
              </small>
            </div>
            {#if tab==="saved"}
              <SaveReading compact kind={row.kind as ItemKind} id={row.id} onchange={()=>{folder="*";void load("saved");}}/>
            {:else if tab==="following"}
              <button type="button" class="m3-state-layer" disabled={shelf.busy} onclick={()=>follow(row.kind as Topic,row.id,false)}>{t.unfollow}</button>
            {:else if tab==="progress"}
              <button type="button" class="m3-state-layer" disabled={!!clearing || working} onclick={()=>clear(row.id)}>{clearing===row.id?t.busy:t.clear}</button>
            {/if}
          </div>
        {/if}
      {/each}
      {#if working}<p role="status">{t.busy}</p>
      {:else if failed}<p role="alert">{t.error} <button type="button" onclick={()=>tab&&load(tab)}>{t.retry}</button></p>
      {:else if loaded && !rows.length && tab!=="following"}<p>{t.empty}</p>
      {:else if more}<button class="m3-state-layer" type="button" onclick={()=>tab&&load(tab,true)}>{t.more}</button>
      {/if}
    </div>
  {/if}
</section>
<style>
  section {
    flex: none;
    min-width: 0;
    margin-bottom: 1rem;
    font-size: 0.86rem;
    color: var(--on-surface);
  }
  .tabs {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(6rem, 100%), 1fr));
    padding: 0.25rem;
    gap: 0.15rem;
    border-radius: 1.1rem;
    background: var(--surface-container);
  }
  button,
  label,
  select {
    min-height: 44px;
    cursor: pointer;
    padding: 0.4rem 0.55rem;
    border-radius: 0.9rem;
    overflow-wrap: anywhere;
  }
  button {
    font-weight: 600;
  }
  button[aria-expanded="true"] {
    background: var(--secondary-container);
    color: var(--on-secondary-container);
  }
  .panel {
    padding: 0.6rem 0.25rem;
  }
  .line,
  label {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.6rem;
  }
  label {
    justify-content: start;
  }
  input {
    accent-color: var(--primary);
    width: 1rem;
    height: 1rem;
  }
  .folder-picker {
    position: relative;
    color-scheme: light;
  }
  :global(html.dark) .folder-picker {
    color-scheme: dark;
  }
  .folder-picker::after {
    content: "";
    position: absolute;
    top: 50%;
    inset-inline-end: 1rem;
    width: 0.48rem;
    height: 0.48rem;
    border: solid var(--on-surface-variant);
    border-width: 0 2px 2px 0;
    transform: translateY(-70%) rotate(45deg);
    pointer-events: none;
  }
  .folder-picker select {
    appearance: none;
    width: 100%;
    min-width: 0;
    padding-inline: 0.85rem 2.5rem;
    text-overflow: ellipsis;
    color: var(--on-surface);
    background: var(--surface-container);
    border: 1px solid var(--line-divider);
  }
  .folder-picker option {
    color: var(--on-surface);
    background-color: var(--surface-container);
  }
  .folder-picker select:focus-visible {
    outline: 2px solid var(--primary);
    outline-offset: 2px;
  }
  @media (pointer: coarse) {
    .folder-picker select {
      font-size: 1rem;
    }
  }
  .item {
    padding: 0.5rem 0.25rem;
    border-bottom: 1px solid var(--line-divider);
  }
  .title {
    display: grid;
    flex: 1 1 0;
    min-width: 0;
    overflow-wrap: anywhere;
    gap: 0.35rem;
  }
  .line button {
    max-width: 43%;
  }
  .title a,
  .line button,
  .panel button,
  strong {
    color: var(--primary);
    font-weight: 600;
  }
  p,
  small {
    color: var(--on-surface-variant);
    font-size: 0.79rem;
  }
  .badge {
    color: var(--error);
    font-size: 0.73em;
  }
  p {
    padding: 0.6rem;
  }
</style>
