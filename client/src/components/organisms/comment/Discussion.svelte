<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import { getCurrentLang, getTranslation } from "@i18n/translation";
  import { getDiscussionText } from "@i18n/discussion";
  import { getUserMenuText } from "@i18n/userMenu";
  import { innerWidth } from "svelte/reactivity/window";
  import { request } from "@/services/api";
  import TurnstileGate from "@components/auth/TurnstileGate.svelte";
  import { authStore } from "@/stores/auth";

  interface Comment {
    id: number;
    parentId: number | null;
    name: string;
    avatar: string;
    role: string;
    createdAt: number;
    images: string[];
    pinned: boolean;
    deleted: boolean;
    content: string;
    replyTo: string | null;
    parentDeleted?: boolean;
    parentExcerpt?: string;
    likes: number;
    liked: boolean;
  }

  const emojiList = [
    "😀", "😊", "🥰", "😍", "🤩", "😎", "🤔", "😭", "😂", "🥹",
    "😅", "😮", "😴", "🤗", "👍", "👎", "👏", "🙏", "💪", "❤️",
    "💙", "✨", "🎉", "🌸", "🐱", "🍰", "☕", "🔥", "💯", "👀",
  ];
  const language = getCurrentLang();
  const t = getDiscussionText(language);
  const ui = getTranslation(language);
  const account = getUserMenuText(language);
  const pageSize = 20;
  let { target }: { target: string } = $props();
  const endpoint = $derived(`/discussions/${encodeURIComponent(target)}`);
  // A visitor may have opened native <details> before this island hydrated.
  let open = $state(untrack(() => typeof document !== "undefined" && !!document.getElementById(`discussion-${target}`)?.hasAttribute("open")));
  let sort = $state("latest");
  let pending = $state(false);
  let highlighted = $state(0);
  let returnTo = $state(0);
  let loaded = $state(false);
  let operation = $state<"load" | "submit" | "like" | null>(null);
  const busy = $derived(operation !== null);
  let error = $state("");
  let sent = $state(false);
  let comments = $state<Comment[]>([]);
  let page = $state(1);
  let total = $state(0);
  let policy = $state<"off" | "public" | "login_required">("public");
  let authenticated = $state(false);
  const requiresLogin = $derived(policy === "login_required" && !authenticated);
  let name = $state("");
  let content = $state("");
  let imageUrls = $state("");
  const images = $derived(imageUrls.split(/\r?\n/).map(url => url.trim()).filter(Boolean));
  let reply = $state<Comment | null>(null);
  let emojis = $state(false);
  let token = $state("");
  let ready = $state(false);
  let reset = $state(0);
  let input = $state<HTMLTextAreaElement>()!;
  let discussion: HTMLDetailsElement;
  let inView = $state(false);
  let revision = 0;
  // Remember only the chosen ID during this sign-in dialog. The server must
  // confirm that it still belongs to this thread and accepts replies.
  let replyAfterLogin: number | undefined;
  // An auth refresh may finish after the discussion island mounts, while a
  // link to a later page is still loading or immediately after it resolves.
  let linkedId: number | undefined;

  // Put the page shortcuts away while a mobile discussion is in view.
  $effect(() => {
    if (!open || !discussion || typeof IntersectionObserver === "undefined" || (innerWidth.current ?? 0) > 900) return;
    const observer = new IntersectionObserver(([entry]) => { inView = entry.isIntersecting; });
    observer.observe(discussion);
    return () => { observer.disconnect(); inView = false; };
  });

  function clearDraft() {
    content = "";
    imageUrls = "";
    reply = null;
    emojis = false;
  }

  onMount(() => {
    const deepLink = () => {
      const hash = location.hash.match(/^#discussion-(post|moment|album):(\d+)-comment-(\d+)$/);
      if (!hash || target !== hash[1] + ":" + hash[2] || !Number.isSafeInteger(Number(hash[3])) || Number(hash[3]) <= 0) return false;
      if (operation && operation !== "load") return false;
      open = true;
      void load(1, { kind: "posted", id: Number(hash[3]) });
      return true;
    };
    window.addEventListener("hashchange", deepLink);
    if (!deepLink() && open) void load(1);
    let previousId = authStore.user?.id;
    const unsubscribe = authStore.subscribe(() => {
      // Modal, drawer and points events do not require new requests. A change of
      // account invalidates hidden panels too, including responses still in flight.
      const currentId = authStore.user?.id;
      if (previousId === currentId) {
        if (!authStore.authModalOpen) replyAfterLogin = undefined;
        return;
      }
      const resumeId = previousId == null && currentId != null && open ? replyAfterLogin : undefined;
      replyAfterLogin = undefined;
      const resumePage = resumeId ? page : 1;
      previousId = currentId;
      revision++;
      comments = [];
      loaded = false;
      authenticated = false;
      total = 0;
      sent = false;
      pending = false;
      highlighted = returnTo = 0;
      page = 1;
      operation = null;
      error = "";
      name = "";
      clearDraft();
      if (open) void load(resumePage, resumeId ? { kind: "reply", id: resumeId }
        : linkedId ? { kind: "posted", id: linkedId } : undefined);
    });
    return () => { revision++; unsubscribe(); window.removeEventListener("hashchange", deepLink); };
  });

  async function load(next = page, focus?: { kind: "reply" | "posted"; id: number }) {
    linkedId = focus?.kind === "posted" ? focus.id : undefined;
    const attempt = ++revision;
    operation = "load";
    error = "";
    const result = await request<Comment[]>(`${endpoint}?page=${next}&sort=${sort}${focus ? "&focus=" + focus.id : ""}`);
    if (attempt !== revision) return;
    operation = null;
    if (!result.success) {
      comments = [];
      loaded = false;
      error = ui.commentsLoadFailed;
      return;
    }
    comments = result.data ?? [];
    policy = result.policy;
    total = result.total;
    page = result.page ?? next;
    highlighted = 0;
    authenticated = !!result.authenticated;
    loaded = true;
    if (!focus || !open || policy === "off") return;
    const selected = comments.find(comment => comment.id === focus.id);
    if (!selected || selected.deleted) {
      error = t.changed;
      return;
    }
    if (focus.kind === "reply" && authenticated) reply = selected;
    await tick();
    if (attempt !== revision || !open || !discussion?.isConnected) return;
    if (focus.kind === "reply") {
      if (reply?.id === focus.id) input?.focus();
    } else {
      highlighted = focus.id;
      discussion.querySelector<HTMLElement>("#comment-" + focus.id)?.scrollIntoView({ block: "center", behavior: "instant" });
    }
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy || !ready || images.length > 3 || (!authenticated && !name.trim())) return;
    sent = false;
    pending = false;
    const attempt = ++revision;
    operation = "submit";
    error = "";
    const result = await request(endpoint, {
      method: "POST",
      body: JSON.stringify({ name, content, images, parentId: reply?.id, turnstileToken: token }),
    });
    if (attempt !== revision) return;
    operation = null;
    reset++;
    if (!result.success) {
      error = result.code === "INVALID_IMAGE" ? t.invalidImage
        : result.code === "VERIFICATION_REQUIRED" ? account.captcha
        : result.code === "AUTH_RATE_LIMITED" ? t.wait
        : result.code === "DISCUSSION_CLOSED" ? t.closed
        : result.code === "DISCUSSION_MUTED" ? t.muted
        : result.code === "DISCUSSION_CHANGED" ? t.changed : account.sendFailed;
      return;
    }
    clearDraft();
    returnTo = 0;
    if (result.pending) { pending = true; return; }
    sent = true;
    if (!open) { loaded = false; return; }
    await load(1, { kind: "posted", id: Number(result.id) });
  }

  function insertEmoji(emoji: string) {
    if (busy || !input) return;
    const start = input.selectionStart;
    const end = input.selectionEnd;
    if (content.length - (end - start) + emoji.length > 2000) return;
    input.setRangeText(emoji, start, end, "end");
    content = input.value;
    sent = false;
    input.focus({ preventScroll: true });
  }

  function signIn() {
    authStore.openAuthModal("login");
  }

  function startReply(comment: Comment) {
    if (requiresLogin) {
      replyAfterLogin = comment.id;
      return signIn();
    }
    reply = comment;
    sent = false;
    input?.focus();
  }

  async function like(comment: Comment) {
    if (busy) return;
    if (requiresLogin) return signIn();
    const attempt = ++revision;
    operation = "like";
    error = "";
    const result = await request(`${endpoint}/likes/${comment.id}`, {
      method: "PUT",
      body: JSON.stringify({ liked: !comment.liked }),
    });
    if (attempt !== revision) return;
    operation = null;
    if (!result.success) {
      error = result.code === "DISCUSSION_CHANGED" ? t.changed : result.code === "AUTH_RATE_LIMITED" ? t.wait : t.likeFailed;
      return;
    }
    comment.likes = result.likes;
    comment.liked = result.liked;
  }
</script>

<details id={`discussion-${target}`} class="discussion" class:in-view={inView} bind:this={discussion} bind:open
  ontoggle={event => { if (event.currentTarget.open && !loaded && !busy) void load(1); }}>
  <summary class="m3-state-layer">
    <span aria-hidden="true">💬</span> {ui.comments}{loaded && policy !== "off" ? ` (${total})` : ""}
    <span class="hint">{open ? t.collapse : t.expand}</span>
  </summary>
  {#if open}
    <div class="panel">
      {#if sent}<p role="status">{t.sent}</p>{/if}
      {#if pending}<p role="status">{t.pending}</p>{/if}
      {#if error}
        <p role="alert">{error} <button type="button" onclick={() => load(page, !loaded && linkedId ? { kind: "posted", id: linkedId } : undefined)}>{t.refresh}</button></p>
      {/if}
      {#if !loaded && operation === "load"}<p role="status">{ui.commentsLoading}</p>{/if}
      {#if loaded && policy === "off"}
        <p>{t.closed}</p>
      {:else if loaded}
        <div class="ordering">
          {#if returnTo}
            <button type="button" disabled={busy} onclick={() => { void load(page, { kind: "posted", id: returnTo }); returnTo = 0; }}>↩ {t.back}</button>
          {/if}
          <select aria-label={t.sort} disabled={busy} value={sort} onchange={e => {
            sort = e.currentTarget.value; returnTo = 0; void load(1);
          }}>
            <option value="latest">{t.latest}</option>
            <option value="oldest">{t.oldest}</option>
            <option value="popular">{t.popular}</option>
          </select>
          <button type="button" disabled={busy} onclick={() => { sent = pending = false; void load(page); }}>{t.refresh}</button>
        </div>
        {#if !comments.length}<p class="muted">{t.empty}</p>{/if}
        {#each comments as comment (comment.id)}
          <article class:highlighted={highlighted === comment.id} class:reply={comment.parentId} id={`comment-${comment.id}`}>
            <header>
              {#if comment.avatar}<img class="avatar" src={comment.avatar} alt="" loading="lazy" referrerpolicy="no-referrer" />{/if}
              <strong>{comment.deleted ? t.deleted : comment.name || t.guest}</strong>
              {#if comment.pinned}<span class="badge">{ui.pinned}</span>{/if}
              {#if !comment.deleted && ["admin", "superadmin"].includes(comment.role)}
                <span class="badge">{t.owner}</span>
              {:else if !comment.deleted && comment.role === "guest"}
                <span class="muted">{t.guest}</span>
              {/if}
              <time datetime={new Date(comment.createdAt * 1000).toISOString()}>
                {new Date(comment.createdAt * 1000).toLocaleDateString(language.replace("_", "-"))}
              </time>
            </header>
            {#if comment.parentId}
              {#if comment.parentDeleted}<p class="muted">{t.deleted}</p>
              {:else}
                <button type="button" class="parent" disabled={busy} title={t.parent}
                  onclick={() => { returnTo = comment.id; void load(page, {kind:"posted", id:comment.parentId!}); }}>
                  {t.replyTo.replace("{name}", () => comment.replyTo || t.guest)}
                  {#if comment.parentExcerpt}<span>{comment.parentExcerpt}</span>{/if}
                </button>
              {/if}
            {/if}
            {#if !comment.deleted}
              <p class="body">{comment.content}</p>
              {#if comment.images.length}
                <div class="images">
                  {#each comment.images as src}
                    <img {src} alt={t.image} loading="lazy" referrerpolicy="no-referrer"
                      onerror={e => { if (e.currentTarget instanceof HTMLImageElement) e.currentTarget.alt = t.imageError; }} />
                  {/each}
                </div>
              {/if}
              <footer>
                <button type="button" disabled={busy} aria-pressed={comment.liked} onclick={() => like(comment)}
                  aria-label={`${comment.liked ? t.unlike : t.like} · ${comment.likes}`}>
                  {comment.liked ? "♥" : "♡"} {comment.likes}
                </button>
                <button type="button" disabled={busy} onclick={() => startReply(comment)}>↩ {t.reply}</button>
              </footer>
            {/if}
          </article>
        {/each}
        {#if total > pageSize}
          <nav aria-label={t.paging}>
            <button type="button" disabled={busy || page === 1} onclick={() => load(page - 1)}>{t.previous}</button>
            <span>{page} / {Math.ceil(total / pageSize)}</span>
            <button type="button" disabled={busy || page * pageSize >= total} onclick={() => load(page + 1)}>{t.next}</button>
          </nav>
        {/if}
        {#if requiresLogin}
          <p>{t.login} <button type="button" onclick={signIn}>{account.signIn}</button></p>
        {:else}
          <form onsubmit={submit}>
            {#if reply}
              <p>{t.replyTo.replace("{name}", () => reply?.name || t.guest)} <button type="button" disabled={busy} onclick={() => reply = null}>{t.cancelReply}</button></p>
            {/if}
            {#if !authenticated}
              <label>{t.nickname}<input bind:value={name} maxlength="40" required autocomplete="nickname" disabled={busy} /></label>
            {/if}
            <label for={`comment-input-${target}`}>{reply ? t.writeReply : t.write}</label>
            <textarea id={`comment-input-${target}`} bind:this={input} bind:value={content} disabled={busy}
              maxlength="2000" rows="3" placeholder={t.placeholder} oninput={() => sent = pending = false}></textarea>
            <small class="counter">{content.length} / 2000</small>
            <button type="button" aria-expanded={emojis} onclick={() => emojis = !emojis}>😊 {t.emoji}</button>
            {#if emojis}
              <div class="emojis">
                {#each emojiList as emoji}
                  <button type="button" aria-label={t.insert.replace("{emoji}", emoji)} disabled={busy}
                    onclick={() => insertEmoji(emoji)}>{emoji}</button>
                {/each}
              </div>
            {/if}
            <label>{t.images}
              <textarea bind:value={imageUrls} oninput={() => sent = pending = false} disabled={busy} rows="2" maxlength="6200" placeholder="https://…/image.webp"></textarea>
            </label>
            {#if images.length > 3}<p role="alert">{t.maxImages}</p>{/if}
            <TurnstileGate bind:token bind:ready resetKey={reset} />
            <button type="submit" class="submit m3-state-layer"
              disabled={busy || !ready || (!authenticated && !name.trim()) || (!content.trim() && !images.length) || images.length > 3}>
              {operation === "submit" ? account.sending : reply ? t.sendReply : t.send}
            </button>
          </form>
        {/if}
      {/if}
    </div>
  {/if}
</details>

<style>
  .discussion {
    scroll-margin-top: 5rem;
    margin-block: 1rem;
    border-radius: var(--shape-corner-l, 20px);
    background: var(--card-bg, var(--surface-container));
    color: var(--on-surface);
    overflow: hidden;
    overflow-wrap: anywhere;
  }
  summary {
    cursor: pointer;
    padding: 1rem;
    list-style: none;
    display: flex;
    gap: .6rem;
    align-items: center;
    font-weight: 600;
    min-height: 48px;
  }
  summary::-webkit-details-marker { display: none; }
  .hint { margin-left: auto; font-size: .8rem; opacity: .65; }
  .panel { padding: 0 1rem 1rem; }
  article { scroll-margin-top: 5rem; padding: 1rem 0; border-top: 1px solid var(--outline-variant); }
  article.reply { padding-left: .8rem; border-left: 2px solid var(--outline-variant); }
  header, footer, nav { display: flex; align-items: center; gap: .65rem; flex-wrap: wrap; }
  time, .muted { font-size: .8rem; color: var(--on-surface-variant); }
  .badge { font-size: .75rem; color: var(--primary); }
  .avatar { width: 32px; height: 32px; border-radius: 50%; }
  .body { white-space: pre-wrap; margin: .6rem 0; }
  .ordering { display: flex; align-items: center; justify-content: flex-end; gap: .5rem; flex-wrap: wrap; font-size: .85rem; }
  .ordering select { min-height: 44px; background: var(--surface-container-high); border-radius: .8rem; padding: .5rem .75rem; color: inherit; }
  .parent { display: block; text-align: start; font-size: .85rem; margin-top: .55rem; border-inline-start: 3px solid var(--primary); overflow-wrap: anywhere; max-width: 100%; }
  .parent span { display: block; color: var(--on-surface-variant); }
  article.highlighted { outline: 2px solid var(--primary); outline-offset: 2px; }
  .counter { justify-self: end; font-size: .76rem; color: var(--on-surface-variant); }
  .images { display: flex; gap: .5rem; flex-wrap: wrap; }
  .images img { max-width: min(100%, 240px); max-height: 240px; object-fit: contain; border-radius: 12px; }
  button {
    border-radius: 12px;
    padding: .5rem .7rem;
    min-height: 44px;
    background: var(--surface-container-high);
    cursor: pointer;
  }
  button:disabled { opacity: .5; cursor: default; }
  button[aria-pressed="true"] { color: var(--primary); }
  footer { margin-top: .5rem; }
  nav { justify-content: center; margin-block: 1rem; }
  form { display: grid; grid-template-columns: minmax(0, 1fr); gap: .7rem; margin-top: 1rem; }
  label { display: grid; gap: .4rem; font-size: .85rem; }
  input, textarea {
    width: 100%;
    min-width: 0;
    box-sizing: border-box;
    padding: .7rem;
    border-radius: 12px;
    border: 1px solid var(--outline-variant);
    background: var(--surface-container-low);
    color: inherit;
    resize: vertical;
  }
  .emojis { display: grid; grid-template-columns: repeat(auto-fill, minmax(44px, 1fr)); gap: 4px; }
  .submit { background: var(--primary); color: var(--on-primary); justify-self: end; }
  [role="alert"] { color: var(--error); }
  @media (max-width: 900px) {
    input, textarea { font-size: 16px; }
    :global(body:has(details.discussion[open].in-view) #floating-controls) {
      visibility: hidden;
      opacity: 0;
      pointer-events: none;
    }
  }
</style>
