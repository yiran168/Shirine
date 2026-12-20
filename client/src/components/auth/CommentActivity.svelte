<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import { getCurrentLang, getTranslation } from "@i18n/translation";
  import { getDiscussionText } from "@i18n/discussion";
  import { request } from "@/services/api";
  import { authStore } from "@/stores/auth";
  import { commentLink, type CommentActivity } from "../../../../shared/discussion";

  const language = getCurrentLang();
  const t = getDiscussionText(language);
  const ui = getTranslation(language);
  let view = $state<"mine" | "replies" | "unread">("mine");
  let rows = $state.raw<CommentActivity[]>([]);
  let cursor = $state<number | null>(null);
  let loading = $state(false);
  let failed = $state(false);
  let controller: AbortController | undefined;

  async function load(next = view, before?: number) {
    const viewer = authStore.user?.id;
    if (!viewer) return;
    controller?.abort();
    const current = new AbortController();
    controller = current;
    view = next;
    failed = false;
    loading = true;
    if (!before) { rows = []; cursor = null; }
    const query = new URLSearchParams({ view });
    if (before) query.set("before", String(before));
    const res = await request<CommentActivity[]>("/discussions/activity?" + query, { signal: current.signal });
    if (current.signal.aborted || authStore.user?.id !== viewer) return;
    loading = false;
    failed = !res.success;
    if (res.success) {
      rows = [...rows, ...(res.data || [])];
      cursor = res.cursor ?? null;
    }
  }
  onMount(() => { void load(authStore.unreadReplies ? "unread" : "mine"); });
  onDestroy(() => controller?.abort());
</script>

<section aria-label={t.history} aria-busy={loading}>
  <div class="choices">
    <button type="button" class="m3-state-layer" aria-pressed={view === "mine"} onclick={() => load("mine")}>{t.mine}</button>
    <button type="button" class="m3-state-layer" aria-pressed={view === "replies"} onclick={() => load("replies")}>{t.replies}</button>
    <button type="button" class="m3-state-layer" aria-pressed={view === "unread"} onclick={() => load("unread")}>{t.unread}</button>
  </div>
  {#each rows as item (item.id)}
    {@const kind = item.target.split(":")[0] as "post" | "moment" | "album"}
    <a href={commentLink(item)} data-no-swup class="m3-state-layer" onclick={() => authStore.closeUserDrawer()}>
      <strong>{#if item.unread}<span class="dot" aria-label={t.unread}>● </span>{/if}{t[kind]} · {item.title || item.target}</strong>
      <span>{#if view !== "mine"}{item.name || t.guest} · {:else if item.replyTo != null}{t.replyTo.replace("{name}", () => item.replyTo || t.guest)} · {/if}{item.content || t.image}</span>
      <small>
        <time datetime={new Date(item.createdAt * 1000).toISOString()}>{new Date(item.createdAt * 1000).toLocaleDateString(language.replace("_","-"))}</time>
        <span aria-label={t.like}>♡ {item.likes}</span>
      </small>
    </a>
  {/each}
  {#if loading}
    <p role="status">{ui.commentsLoading}</p>
  {:else if failed}
    <p role="alert">{ui.commentsLoadFailed} <button type="button" onclick={() => load(view, cursor || undefined)}>{t.refresh}</button></p>
  {:else}
    {#if !rows.length}<p>{t.noActivity}</p>{/if}
    {#if cursor}<button class="older m3-state-layer" type="button" onclick={() => load(view, cursor!)}>{t.older}</button>{/if}
  {/if}
</section>

<style>
  section { min-width: 0; margin-bottom: 1.25rem; font-size: .87rem; color: var(--on-surface); }
  .choices { display: flex; border-radius: 16px; background: var(--surface-container); padding: .24rem; gap: .2rem; }
  .dot { color: var(--error); font-size: .8em; }
  button { flex: 1; overflow-wrap: anywhere; font-weight: 600; border-radius: 13px; min-height: 44px; padding-inline: .4rem; cursor: pointer; }
  button[aria-pressed="true"] { background: var(--surface); color: var(--primary); }
  a { display: grid; grid-template-columns: minmax(0,1fr); padding: .8rem .55rem; margin-top: .3rem; gap: .3rem; border-radius: 12px; color: inherit; overflow-wrap: anywhere; }
  strong { color: var(--primary); text-overflow: ellipsis; overflow: hidden; white-space: nowrap; }
  a > span { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; line-clamp: 3; overflow: hidden; }
  small { display: flex; justify-content: space-between; font-size: .77rem; }
  small, p { color: var(--on-surface-variant); }
  p { padding: 1rem .3rem .2rem; }
  .older { width: 100%; color: var(--primary); }
</style>
