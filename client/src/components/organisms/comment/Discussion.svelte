<script lang="ts">
  import { onMount } from "svelte";
  import { innerHeight, innerWidth } from "svelte/reactivity/window";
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
    likes: number;
    liked: boolean;
  }

  const emojiList = [
    "😀", "😊", "🥰", "😍", "🤩", "😎", "🤔", "😭", "😂", "🥹",
    "😅", "😮", "😴", "🤗", "👍", "👎", "👏", "🙏", "💪", "❤️",
    "💙", "✨", "🎉", "🌸", "🐱", "🍰", "☕", "🔥", "💯", "👀",
  ];
  const pageSize = 20;
  let { target }: { target: string } = $props();
  const endpoint = $derived(`/discussions/${encodeURIComponent(target)}`);
  // A visitor may have opened native <details> before this island hydrated.
  let open = $state(typeof document !== "undefined" && !!document.getElementById(`discussion-${target}`)?.hasAttribute("open"));
  let loaded = $state(false);
  let operation = $state<"load" | "submit" | "like" | null>(null);
  const busy = $derived(operation !== null);
  let error = $state("");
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
  let input: HTMLTextAreaElement;
  let discussion: HTMLDetailsElement;
  let inView = $state(false);
  let revision = 0;

  // On small screens keep the collapsed entry tappable in the mascot's usual
  // area. An expanded editor needs the entire viewport, including the keyboard.
  $effect(() => {
    if (!discussion || typeof IntersectionObserver === "undefined" || (innerWidth.current ?? 0) > 900) return;
    const topInset = open ? 0 : Math.max(0, (innerHeight.current ?? 0) - 280);
    const observer = new IntersectionObserver(([entry]) => { inView = entry.isIntersecting; }, {
      rootMargin: `-${topInset}px 0px 0px`,
    });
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
    if (open) void load(1);
    let previousId = authStore.user?.id;
    const unsubscribe = authStore.subscribe(() => {
      // Modal, drawer and points events do not require new requests. A change of
      // account invalidates hidden panels too, including responses still in flight.
      const currentId = authStore.user?.id;
      if (previousId === currentId) return;
      previousId = currentId;
      revision++;
      comments = [];
      loaded = false;
      authenticated = false;
      total = 0;
      page = 1;
      operation = null;
      error = "";
      name = "";
      clearDraft();
      if (open) void load(1);
    });
    return () => { revision++; unsubscribe(); };
  });

  async function load(next = page) {
    const attempt = ++revision;
    operation = "load";
    error = "";
    const result = await request<Comment[]>(`${endpoint}?page=${next}`);
    if (attempt !== revision) return;
    operation = null;
    if (!result.success) {
      comments = [];
      loaded = false;
      error = result.error || "评论加载失败";
      return;
    }
    comments = result.data ?? [];
    policy = result.policy;
    total = result.total;
    page = next;
    authenticated = !!result.authenticated;
    loaded = true;
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy || !ready || images.length > 3) return;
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
      error = result.error || "发送失败";
      return;
    }
    clearDraft();
    if (open) await load(1);
    else loaded = false;
  }

  function signIn() {
    authStore.openAuthModal("login");
  }

  function startReply(comment: Comment) {
    if (requiresLogin) return signIn();
    reply = comment;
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
      error = result.error || "点赞失败";
      return;
    }
    comment.likes = result.likes;
    comment.liked = result.liked;
  }
</script>

<details id={`discussion-${target}`} class="discussion" class:in-view={inView} bind:this={discussion} bind:open
  ontoggle={event => { if (event.currentTarget.open && !loaded && !busy) void load(1); }}>
  <summary class="m3-state-layer">
    <span aria-hidden="true">💬</span> 评论{loaded && policy !== "off" ? ` (${total})` : ""}
    <span class="hint">{open ? "收起" : "展开"}</span>
  </summary>
  {#if open}
    <div class="panel">
      {#if error}
        <p role="alert">{error} <button type="button" onclick={() => load()}>刷新评论</button></p>
      {/if}
      {#if !loaded && operation === "load"}<p role="status">加载评论中…</p>{/if}
      {#if loaded && policy === "off"}
        <p>评论已关闭</p>
      {:else if loaded}
        {#if !comments.length}<p class="muted">还没有评论，来聊聊吧。</p>{/if}
        {#each comments as comment (comment.id)}
          <article class:reply={comment.parentId} id={`comment-${comment.id}`}>
            <header>
              {#if comment.avatar}<img class="avatar" src={comment.avatar} alt="" loading="lazy" referrerpolicy="no-referrer" />{/if}
              <strong>{comment.deleted ? "评论已删除" : comment.name || "访客"}</strong>
              {#if comment.pinned}<span class="badge">置顶</span>{/if}
              {#if !comment.deleted && ["admin", "superadmin"].includes(comment.role)}
                <span class="badge">站长</span>
              {:else if !comment.deleted && comment.role === "guest"}
                <span class="muted">访客</span>
              {/if}
              <time datetime={new Date(comment.createdAt * 1000).toISOString()}>
                {new Date(comment.createdAt * 1000).toLocaleDateString()}
              </time>
            </header>
            {#if comment.parentId}<p class="muted">回复 @{comment.replyTo || "访客"}</p>{/if}
            {#if !comment.deleted}
              <p class="body">{comment.content}</p>
              {#if comment.images.length}
                <div class="images">
                  {#each comment.images as src}
                    <img {src} alt="评论图片" loading="lazy" referrerpolicy="no-referrer"
                      onerror={e => { e.currentTarget.alt = "图片无法加载"; }} />
                  {/each}
                </div>
              {/if}
              <footer>
                <button type="button" disabled={busy} aria-pressed={comment.liked} onclick={() => like(comment)}
                  aria-label={`${comment.liked ? "取消点赞" : "点赞"}，当前 ${comment.likes} 赞`}>
                  {comment.liked ? "♥" : "♡"} {comment.likes}
                </button>
                <button type="button" disabled={busy} onclick={() => startReply(comment)}>↩ 回复</button>
              </footer>
            {/if}
          </article>
        {/each}
        {#if total > pageSize}
          <nav aria-label="评论分页">
            <button type="button" disabled={busy || page === 1} onclick={() => load(page - 1)}>上一页</button>
            <span>{page} / {Math.ceil(total / pageSize)}</span>
            <button type="button" disabled={busy || page * pageSize >= total} onclick={() => load(page + 1)}>下一页</button>
          </nav>
        {/if}
        {#if requiresLogin}
          <p>请先<button type="button" onclick={signIn}>登录</button>后评论或点赞。</p>
        {:else}
          <form onsubmit={submit}>
            {#if reply}
              <p>回复 @{reply.name} <button type="button" disabled={busy} onclick={() => reply = null}>取消回复</button></p>
            {/if}
            {#if !authenticated}
              <label>昵称<input bind:value={name} maxlength="40" required autocomplete="nickname" disabled={busy} /></label>
            {/if}
            <label for={`comment-input-${target}`}>发表{reply ? "回复" : "评论"}</label>
            <textarea id={`comment-input-${target}`} bind:this={input} bind:value={content} disabled={busy}
              maxlength="2000" rows="3" placeholder="说点什么吧…" />
            <button type="button" aria-expanded={emojis} onclick={() => emojis = !emojis}>😊 表情</button>
            {#if emojis}
              <div class="emojis">
                {#each emojiList as emoji}
                  <button type="button" aria-label={`插入 ${emoji}`} disabled={busy || content.length + emoji.length > 2000}
                    onclick={() => content += emoji}>{emoji}</button>
                {/each}
              </div>
            {/if}
            <label>图片 URL（可选，最多 3 张，每行一个 HTTPS 地址）
              <textarea bind:value={imageUrls} disabled={busy} rows="2" maxlength="6200" placeholder="https://…/image.webp" />
            </label>
            {#if images.length > 3}<p role="alert">每条评论最多添加 3 张图片</p>{/if}
            <TurnstileGate bind:token bind:ready resetKey={reset} />
            <button type="submit" class="submit m3-state-layer"
              disabled={busy || !ready || (!content.trim() && !images.length) || images.length > 3}>
              {operation === "submit" ? "发送中…" : reply ? "发送回复" : "发送评论"}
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
  article { padding: 1rem 0; border-top: 1px solid var(--outline-variant); }
  article.reply { padding-left: .8rem; border-left: 2px solid var(--outline-variant); }
  header, footer, nav { display: flex; align-items: center; gap: .65rem; flex-wrap: wrap; }
  time, .muted { font-size: .8rem; color: var(--on-surface-variant); }
  .badge { font-size: .75rem; color: var(--primary); }
  .avatar { width: 32px; height: 32px; border-radius: 50%; }
  .body { white-space: pre-wrap; margin: .6rem 0; }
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
    :global(body:has(details.discussion.in-view:not([open])) #shirine-mascot:not(.mascot-hidden)) {
      opacity: .12;
    }
    :global(body:has(details.discussion.in-view:not([open])) #shirine-mascot *) {
      pointer-events: none;
    }
    :global(body:has(details.discussion[open].in-view) :is(#floating-controls, #shirine-mascot, .mascot-speech, .mascot-toggle)) {
      visibility: hidden;
      opacity: 0;
      pointer-events: none;
    }
    :global(body:has(details.discussion[open].in-view) #shirine-mascot *) {
      visibility: hidden;
      pointer-events: none;
    }
  }
</style>
