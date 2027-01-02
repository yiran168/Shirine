<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { getCurrentLang } from "@i18n/current-language";
  import { readingText } from "@i18n/reading";
  import { authStore } from "@/stores/auth";
  import { shelf, reading, type Column } from "@/stores/reading.svelte";
  import { showSnackbar } from "@utils/snackbar";
  import { readingAction } from "@utils/reading-action";
  import { readingReady } from "@utils/reading-view";
  import { progressEnabled, trackReading, resumable, resumeReading, resumeFromShelf } from "@utils/reading-progress";
  import SaveReading from "@components/molecules/SaveReading.svelte";

  let { id }: { id: number } = $props();
  const t = readingText(getCurrentLang());
  let column = $state.raw<Column | null>(null);
  const index = $derived(column?.posts.findIndex(row => row.id === id) ?? -1);
  let progress = $state(0);
  let root: HTMLDivElement;
  let body: HTMLElement | null = null;
  let resumed = $state(false);
  let preference = $state(0);
  const url = (slug: string) => "/posts/" + encodeURIComponent(slug) + "/";
  onMount(() => {
    let alive = true;
    void reading<Column | null>("series/" + id).then(r => {
      if (alive && r.success && r.data) column = r.data;
    });
    const changed = (event: Event) => {
      if ((event as CustomEvent).detail === authStore.user?.id) preference++;
    };
    window.addEventListener("shirine:reading-preference", changed);
    return () => {
      alive = false;
      window.removeEventListener("shirine:reading-preference", changed);
    };
  });
  $effect(() => {
    const uid = authStore.user?.id;
    preference;
    const key = id;
    let alive = true,
      position: number | undefined,
      cancelResume: (() => void) | undefined,
      tracking: ReturnType<typeof trackReading> | undefined;
    progress = 0;
    resumed = false;
    body = null;
    if (!uid) return;
    const view = root.closest<HTMLElement>("[data-public-read],[data-locked-read]");
    // Start listening as soon as the text is available. A slow history
    // response must not lose scrolls or pull the reader back up the page.
    const start = () => {
      if (!alive || view?.dataset.publicRead !== `post:${key}`) return;
      if (authStore.user?.id !== uid || !progressEnabled(uid)) return;
      body = view.querySelector(".custom-md");
      if (!body) return;
      tracking ??= trackReading(uid, key, body);
      if (position === undefined) return;
      progress = tracking.acceptInitial(position) ? position : 0;
      cancelResume = resumeFromShelf(body, uid, progress, () => { resumed = true; });
    };
    const cleared = (event: Event) => {
      if ((event as CustomEvent).detail !== key) return;
      cancelResume?.();
      position = progress = 0;
      resumed = true;
      start();
    };
    const resume = (event: Event) => {
      const percent = (event as CustomEvent).detail;
      if (!body?.isConnected || !Number.isInteger(percent) || !resumable(percent) ||
          authStore.user?.id !== uid || !progressEnabled(uid)) return;
      event.preventDefault();
      resumeReading(body, percent);
      resumed = true;
    };
    view?.addEventListener("shirine:resume-reading", resume);
    view?.addEventListener(readingReady, start);
    window.addEventListener("shirine:clear-reading", cleared);
    start();
    void untrack(() => shelf.load(uid, key, true)).then(value => {
      position ??= value;
      start();
    });
    return () => {
      alive = false;
      view?.removeEventListener("shirine:resume-reading", resume);
      view?.removeEventListener(readingReady, start);
      window.removeEventListener("shirine:clear-reading", cleared);
      cancelResume?.();
      tracking?.stop();
    };
  });
  function follow(button: HTMLButtonElement, kind: "post" | "series", target: number, current: boolean) {
    return readingAction(button, t.error, () => {
      // A late response may already satisfy the click. Never invert the
      // refreshed value or undo a subscription the reader hasn't seen yet.
      if (shelf.follows.some(s => s.kind === kind && s.id === target) !== current) return;
      void shelf.subscribe(kind, target, !current).then(ok => {
        if (!ok && button.isConnected) showSnackbar(t.error);
      });
    });
  }
</script>

{#snippet subscription(kind:"post"|"series",target:number)}
  {@const selected=shelf.follows.some(s=>s.kind===kind && s.id===target)}
  <button type="button" class="m3-state-layer" data-reading-intent="follow"
    onclick={event=>follow(event.currentTarget,kind,target,selected)} disabled={shelf.busy}
    aria-pressed={selected} title={selected?t.unfollow:t.readHint}>
    <svg viewBox="0 0 24 24" aria-hidden="true" width="17" height="17" fill={selected?"currentColor":"none"}
      stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8">
      <path d="M5 10a7 7 0 1 1 14 0c0 5 2 5 2 7H3c0-2 2-2 2-7M10 21h4"/>
    </svg>{selected?t.followed:kind==="series"?t.seriesFollow:t.follow}
  </button>
{/snippet}
<div class="reading" data-pagefind-ignore bind:this={root}>
  <div class="actions">
    <SaveReading kind="post" {id} />
    {@render subscription("post",id)}
    {#if resumable(progress) && !resumed}
      <button class="resume m3-state-layer" type="button" onclick={()=>{if(body)resumeReading(body,progress);resumed=true;}}>
        {t.progress} · {progress}%
      </button>
    {/if}
  </div>
  {#await import("./ReaderTools.svelte") then {default: Tools}}<Tools {id} />{/await}
  {#if column && index>=0}
    <div class="series">
      <details>
        <summary><b>{t.series} · {column.title}</b> <small>{index+1} / {column.posts.length}</small></summary>
        {#if column.summary}<p>{column.summary}</p>{/if}
        <ol>
          {#each column.posts as item,i (item.id)}
            <li><a class="m3-state-layer" href={url(item.slug)} aria-current={item.id===id?"page":undefined}>
              <small>{i+1}</small>{item.title}
            </a></li>
          {/each}
        </ol>
      </details>
      <nav aria-label={t.series}>
        {#if index>0}<a class="m3-state-layer" href={url(column.posts[index-1].slug)} title={column.posts[index-1].title}>‹ {t.prev}</a>{/if}
        {#if column.posts[index+1]}<a class="m3-state-layer" href={url(column.posts[index+1].slug)} title={column.posts[index+1].title}>{t.next} ›</a>{/if}
        {@render subscription("series",column.id)}
      </nav>
    </div>
  {/if}
</div>
<style>
  .reading {
    margin: -0.5rem 0 1rem;
    color: var(--on-surface);
    font-size: 0.87rem;
  }
  .actions,
  nav,
  .series {
    display: flex;
    align-items: center;
    gap: 0.3rem;
    flex-wrap: wrap;
  }
  .series {
    background: var(--surface-container-low);
    padding: 0.4rem 0.75rem;
    border-radius: 1.2rem;
    margin-block: 0.5rem;
  }
  summary {
    cursor: pointer;
    padding: 0.7rem 0.4rem;
    overflow-wrap: anywhere;
  }
  details {
    flex: 1 1 15rem;
    min-width: 0;
  }
  details[open] {
    flex-basis: 100%;
  }
  small,
  p {
    color: var(--on-surface-variant);
    margin: 0.45rem;
  }
  ol {
    max-height: 42dvh;
    overflow: auto;
  }
  a,
  button {
    font-size: 0.85rem;
    cursor: pointer;
    color: var(--primary);
    border-radius: 1.35rem;
    padding: 0.3rem 0.72rem;
    min-height: 44px;
    display: inline-flex;
    gap: 0.4rem;
    align-items: center;
    font-weight: 600;
  }
  a[aria-current],
  button[aria-pressed="true"],
  .resume {
    background: var(--secondary-container);
    color: var(--on-secondary-container);
  }
  li a {
    width: 100%;
    overflow-wrap: anywhere;
  }
</style>
