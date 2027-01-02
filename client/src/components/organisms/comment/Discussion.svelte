<script lang="ts">
  import { onMount, tick, untrack, type Snippet } from "svelte";
  import { getCurrentLang, getTranslation } from "@i18n/translation";
  import { getDiscussionText } from "@i18n/discussion";
  import { workspaceText } from "@i18n/workspace";
  import { canManage, canEdit, workspaceAccess } from "../../../../../shared/workspace-access";
  import CommentTools from "./CommentTools.svelte";
  import { commentToolsText } from "@i18n/commentTools";
  import type { Interaction } from "../../../../../shared/discussion";
  import { getUserMenuText } from "@i18n/userMenu";
  import { innerWidth } from "svelte/reactivity/window";
  import { momentLink } from "@utils/moment-link";
  import { prefersReducedMotion } from "@utils/motion";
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
    hasReplies?: boolean;
    parentExcerpt?: string;
    likes: number;
    liked: boolean;
    mine?: boolean;
    replyCount?: number;
    handled?: number;
    answered?: number;
    memberId?: number;
    mutedUntil?: number;
    parentMine?: boolean;
  }

  const emojiList = [
    "😀", "😊", "🥰", "😍", "🤩", "😎", "🤔", "😭", "😂", "🥹",
    "😅", "😮", "😴", "🤗", "👍", "👎", "👏", "🙏", "💪", "❤️",
    "💙", "✨", "🎉", "🌸", "🐱", "🍰", "☕", "🔥", "💯", "👀",
  ];
  import {citedText,locateQuote} from "@utils/locate-quote";
  import {normalizePermissionLang} from "@i18n/permission";
  const language = getCurrentLang();
  const quoteUI={zh_CN:["定位原文","原文已变化或不可见"],zh_TW:["定位原文","原文已變更或不可見"],en:["Show passage","This passage has changed or is unavailable"],ja:["本文へ","本文が変更されたか表示できません"]}[normalizePermissionLang(language)];
  const t = getDiscussionText(language);
  const ui = getTranslation(language);
  const account = getUserMenuText(language);
  const pageSize = 20;
  let { target, title = "", initial, share, refreshFeed, oninteraction }: {
    target: string; title?: string; initial?: Interaction; share?: Snippet;
    refreshFeed?: (key: string) => Promise<Interaction | undefined>;
    oninteraction?: (key: string, state: Interaction) => void;
  } = $props();
  const kind = $derived(target.split(":")[0] as "post" | "moment" | "album");
  const workspace = workspaceText(language);
  const readOnly = $derived(authStore.user?.workspaceAccess === "read");
  let source = $state(untrack(() => title));
  let count = $state(untrack(() => initial?.comments ?? 0));
  let likes = $state(untrack(() => initial?.likes ?? 0));
  let liked = $state(untrack(() => initial?.liked ?? false));
  let interactive = $state(false);
  let reacting = $state(false);
  let likeTarget = $state<number>();
  let refreshing = $state(false);
  let reactionError = $state("");
  let voteRevision = 0;
  let copied = $state(0);
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  let expanded = $state<number[]>([]);
  let addImages = $state(false);
  const endpoint = $derived(`/discussions/${encodeURIComponent(target)}`);
  // A visitor may have opened native <details> before this island hydrated.
  let open = $state(untrack(() => typeof document !== "undefined" && !!document.getElementById(`discussion-${target}`)?.hasAttribute("open")));
  let sort = $state("latest");
  let pending = $state(false);
  let highlighted = $state(0);
  let returnTo = $state(0);
  let conversation = $state(0);
  let loaded = $state(false);
  let operation = $state<"load" | "submit" | "like" | "delete" | "moderate" | null>(null);
  const busy = $derived(operation !== null);
  let error = $state("");
  let sent = $state(false);
  let comments = $state<Comment[]>([]);
  let page = $state(1);
  let total = $state(0);
  let policy = $state<Interaction["policy"]>(untrack(() => initial?.policy ?? "public"));
  let authenticated = $state(untrack(() => initial?.authenticated ?? !!authStore.user));
  const requiresLogin = $derived(policy === "login_required" && !authenticated);
  const viewer = $derived(authenticated ? authStore.user : null);
  const displayName = $derived(viewer?.nickname || viewer?.username || "");
  const accountMismatch = $derived(authenticated !== !!authStore.user);
  let sessionChanged = $state(false);
  function authorName(comment: Comment) {
    return (comment.mine && displayName) || comment.name || t.guest;
  }
  function editNickname() {
    if (viewer) authStore.openUserDrawer(true);
  }
  let content = $state("");
  let imageUrls = $state("");
  const images = $derived(imageUrls.split(/\r?\n/).map(url => url.trim()).filter(Boolean));
  let reply = $state<Comment | null>(null);
  const staffReply=$derived(!!reply && canEdit(viewer) && !images.length);
  const staff=$derived(workspaceAccess(viewer));
  const tools=commentToolsText(language);
  let menu=$state(0);
  let moderated=$state(0);
  let emojis = $state(false);
  let token = $state("");
  let ready = $state(false);
  let reset = $state(0);
  let verificationRevision = $state(0);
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
    addImages = emojis = false;
  }

  function remember() {
    oninteraction?.(target, { comments: count, likes, liked, authenticated, policy });
  }

  // A closed thread needs only its counters after sign-in or a password unlock.
  // Opening it or switching accounts invalidates any older response.
  async function refreshSummary() {
    const attempt = revision;
    const vote = voteRevision;
    refreshing = true;
    try {
      let state: Interaction | undefined;
      if (refreshFeed) state = await refreshFeed(target);
      else {
        const result = await request(endpoint + "?view=summary", { cache: "no-store" });
        if (result.success) state = result.interaction;
      }
      if (!state || attempt !== revision || vote !== voteRevision) return;
      count = state.comments;
      likes = state.likes;
      liked = state.liked;
      authenticated = state.authenticated;
      policy = state.policy;
      remember();
    } finally {
      if (attempt === revision && vote === voteRevision) refreshing = false;
    }
  }

  onMount(() => {
    // The SSR button has no click handler until this island is hydrated.
    interactive = true;
    const deepLink = () => {
      if (location.hash === "#discussion-" + target) {
        open = true;
        if ((!loaded || conversation) && !busy) {
          conversation = returnTo = 0;
          void load(1);
        }
        void tick().then(() => discussion?.scrollIntoView({ block: "start" }));
        return true;
      }
      const hash = location.hash.match(/^#discussion-(post|moment|album):(\d+)-comment-(\d+)$/);
      if (!hash || target !== hash[1] + ":" + hash[2] || !Number.isSafeInteger(Number(hash[3])) || Number(hash[3]) <= 0) return false;
      if (operation && operation !== "load") return false;
      open = true;
      conversation = returnTo = 0;
      void load(1, { kind: "posted", id: Number(hash[3]) });
      return true;
    };
    const quote=(e:Event)=>{
      const value=(e as CustomEvent).detail;
      if(value?.target!==target||typeof value?.excerpt!=="string"||policy==="off"||content||imageUrls||busy||reply)return;
      e.preventDefault();
      open=true;content="「"+value.excerpt.slice(0,350)+"」\n";
      void tick().then(()=>{discussion?.scrollIntoView({block:"start"});input?.focus({preventScroll:true})});
    };
    window.addEventListener("shirine:quote",quote);
    window.addEventListener("hashchange", deepLink);
    if (!deepLink()) {
      if (open) void load(1);
      else if (!initial || (authStore.user && !authenticated)) void refreshSummary();
    }
    let previousId = authStore.user?.id;
    let signingIn = false;
    const unsubscribe = authStore.subscribe(() => {
      // Modal, drawer and points events do not require new requests. A change of
      // account invalidates hidden panels too, including responses still in flight.
      const currentId = authStore.user?.id;
      if (previousId === currentId) {
        if (signingIn && !authStore.authModalOpen) {
          replyAfterLogin = undefined;
          if ((sessionChanged || accountMismatch) && open && !busy) void load(page);
        }
        signingIn = authStore.authModalOpen;
        return;
      }
      const fromGuest = previousId == null && currentId != null && open;
      const resumeId = fromGuest ? replyAfterLogin ?? reply?.id : undefined;
      replyAfterLogin = undefined;
      const resumePage = resumeId ? page : 1;
      revision++;
      menu = moderated = 0;
      comments = [];
      loaded = false;
      // The first session check may resolve after a personalized SSR response.
      const personalized = previousId == null && authenticated && currentId != null;
      if (!personalized) liked = false;
      refreshing = false;
      previousId = currentId;
      authenticated = currentId != null;
      voteRevision++;
      reacting = false;
      reactionError = "";
      total = 0;
      sent = false;
      pending = false;
      highlighted = returnTo = 0;
      page = 1;
      operation = null;
      error = "";
      sessionChanged = false;
      if (fromGuest) {
        reply = null;
        reset++;
      } else clearDraft();
      if (open) void load(resumePage, resumeId ? { kind: "reply", id: resumeId }
        : linkedId ? { kind: "posted", id: linkedId } : undefined);
      else if (!personalized) void refreshSummary();
    });
    return () => { window.removeEventListener("shirine:quote",quote);revision++; voteRevision++; clearTimeout(copyTimer); unsubscribe(); window.removeEventListener("hashchange", deepLink); };
  });

  async function load(next = page, focus?: { kind: "reply" | "posted"; id: number }) {
    linkedId = focus?.kind === "posted" ? focus.id : undefined;
    const attempt = ++revision;
    // A list requested during a vote may have read the previous like state,
    // even if the vote has finished by the time this list reaches the browser.
    const voteAtLoad = reacting ? undefined : voteRevision;
    refreshing = false;
    operation = "load";
    error = "";
    const query = new URLSearchParams({ page: String(next), sort });
    if (focus) query.set("focus", String(focus.id));
    if (conversation) query.set("conversation", String(conversation));
    const result = await request<Comment[]>(endpoint + "?" + query);
    if (attempt !== revision) return;
    operation = null;
    if (!result.success) {
      comments = [];
      loaded = false;
      error = result.code === "DISCUSSION_CHANGED" ? t.changed : ui.commentsLoadFailed;
      if (conversation && result.code === "DISCUSSION_CHANGED") {
        conversation = returnTo = 0;
        linkedId = undefined;
        page = 1;
      }
      return;
    }
    comments = result.data ?? [];
    policy = result.policy;
    total = result.total;
    source = result.title || title;
    count = result.interaction?.comments ?? total;
    if (voteRevision === voteAtLoad) {
      likes = result.interaction?.likes ?? 0;
      liked = !!result.interaction?.liked;
    }
    // Keep an in-progress reply attached to its original author across pages.
    if (reply && (comments.some(c => c.id === reply?.id && c.deleted) ||
        (!comments.some(c => c.id === reply?.id) && !content && !imageUrls))) reply = null;
    expanded = [];
    page = result.page ?? next;
    highlighted = 0;
    authenticated = !!result.authenticated;
    sessionChanged = false;
    remember();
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
      const linked = discussion.querySelector<HTMLElement>("#comment-" + focus.id);
      linked?.scrollIntoView({ block: "center", behavior: "instant" });
      if (linked && selected.parentMine && !selected.mine && !selected.parentDeleted) {
        void authStore.readReply(target, focus.id);
      }
    }
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy || readOnly || (!staffReply && !ready) || images.length > 3 || accountMismatch || sessionChanged) return;
    sent = false;
    pending = false;
    const attempt = ++revision;
    operation = "submit";
    error = "";
    const result = await request(staffReply ? `/discussions/moderation/reply/${encodeURIComponent(target)}` : endpoint, {
      method: "POST",
      body: JSON.stringify({ expectedAuthor: viewer?.id ?? null, content, images, parentId: reply?.id, turnstileToken: staffReply ? undefined : token || undefined }),
    });
    if (attempt !== revision) return;
    operation = null;
    if (result.code === "VERIFICATION_REQUIRED") verificationRevision++;
    else reset++;
    if (!result.success) {
      if (result.code === "DISCUSSION_ACCOUNT_CHANGED") {
        sessionChanged = true;
        return;
      }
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
    count++;
    remember();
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

  async function startReply(comment: Comment) {
    if (requiresLogin) {
      replyAfterLogin = comment.id;
      return signIn();
    }
    reply = comment;
    sent = pending = false;
    await tick();
    input?.focus();
  }

  // Only a confirmed reaction should pulse, never hydration or pagination.
  function acknowledge(button: HTMLButtonElement) {
    if (!button.isConnected || prefersReducedMotion()) return;
    button.querySelector("svg")?.animate?.([
      { transform: "scale(.91)" },
      { transform: "scale(1.17)", offset: .42 },
      { transform: "scale(1)" },
    ], { duration: 245, easing: "ease-out" });
  }

  async function react(button: HTMLButtonElement) {
    if (busy || reacting || refreshing || readOnly) return;
    if (requiresLogin && !authStore.user) return signIn();
    const attempt = ++voteRevision;
    const commentsAtStart = revision;
    reacting = true;
    reactionError = "";
    const result = await request(endpoint + "/reaction", {
      method: "PUT", body: JSON.stringify({ liked: !liked }),
    });
    if (attempt !== voteRevision) return;
    reacting = false;
    if (!result.success) {
      if (result.code === "LOGIN_REQUIRED") return signIn();
      reactionError = result.code === "AUTH_RATE_LIMITED" ? t.wait :
        result.code === "DISCUSSION_CLOSED" ? t.closed : t.likeFailed;
      return;
    }
    likes = result.likes;
    liked = !!result.liked;
    if (liked) acknowledge(button);
    if (commentsAtStart === revision) count = result.comments;
    remember();
  }

  async function moderate(id:number, path:string, method:"PUT"|"POST"|"DELETE", body?:object) {
    if (busy || !canManage(viewer) || sessionChanged || accountMismatch) return;
    const attempt=++revision;
    operation="moderate";
    moderated=0;
    error="";
    const result=await request("/discussions/moderation"+path,{method,body:body?JSON.stringify(body):undefined});
    if (attempt!==revision) return;
    operation=null;
    if (!result.success || result.skipped) {error=t.changed;return;}
    menu=0;
    moderated=id;
    if (method==="DELETE" && linkedId===id) linkedId=undefined;
    await load(page,method==="DELETE"?undefined:{kind:"posted",id});
  }

  async function remove(comment: Comment) {
    if (busy || readOnly || !comment.mine || !confirm(t.confirmRemove)) return;
    const attempt = ++revision;
    operation = "delete";
    error = "";
    const result = await request(endpoint + "/comments/" + comment.id, { method: "DELETE" });
    if (attempt !== revision) return;
    operation = null;
    if (!result.success) { error = t.changed; return; }
    sent = false;
    if (linkedId === comment.id) linkedId = undefined;
    count = Math.max(0, count - 1);
    remember();
    await load(page);
  }

  async function copyLink(id: number) {
    const moment = /^moment:([1-9]\d*)$/.exec(target);
    const link = new URL(moment ? momentLink(Number(moment[1])) : location.pathname, location.origin);
    link.hash = "discussion-" + target + "-comment-" + id;
    try {
      await navigator.clipboard.writeText(link.href);
      copied = id;
      clearTimeout(copyTimer);
      copyTimer = setTimeout(() => copied = 0, 1800);
    } catch { window.prompt(t.copyFallback, link.href); }
  }

  async function like(comment: Comment, button: HTMLButtonElement) {
    if (busy || readOnly) return;
    if (requiresLogin) return signIn();
    const attempt = ++revision;
    likeTarget = comment.id;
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
    if (comment.liked) acknowledge(button);
  }

  async function toggleConversation(id = 0) {
    if (busy) return;
    const selected = id || conversation;
    conversation = id;
    returnTo = 0;
    sent = false;
    await load(1, { kind: "posted", id: selected });
  }

  async function switchPage(next: number) {
    returnTo = 0;
    await load(next);
    if (open) discussion?.scrollIntoView({ block: "start" });
  }
</script>

{#snippet heart(active: boolean)}
  <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill={active ? "currentColor" : "none"} stroke="currentColor" stroke-width="1.8" stroke-linejoin="round">
    <path d="M20.8 5.5a5.65 5.65 0 0 0-8 0L12 6.3l-.8-.8a5.65 5.65 0 0 0-8 8L12 22l8.8-8.5a5.65 5.65 0 0 0 0-8Z"/>
  </svg>
{/snippet}

{#snippet portrait(avatar: string | undefined, label: string)}
  {#if avatar}
    <img class="avatar" src={avatar} alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" />
  {:else}
    <span class="avatar initial" aria-hidden="true">{Array.from(label.trim())[0]?.toUpperCase() || "·"}</span>
  {/if}
{/snippet}

{#snippet composer()}
  <form onsubmit={submit}>
    {#if reply}
      <div class="responding">
        <strong>{t.replyTo.replace("{name}", () => reply ? authorName(reply) : t.guest)}</strong>
        <button type="button" class="m3-state-layer" disabled={busy} onclick={() => reply = null}>{t.cancelReply}</button>
      </div>
    {/if}
    {#if sessionChanged || accountMismatch}
      <div class="session-notice" role="alert">{t.sessionChanged}
        <button type="button" onclick={signIn}>{account.signIn}</button>
      </div>
    {:else if viewer}
      <button type="button" class="author-button m3-state-layer" onclick={editNickname}
        title={account.editNickname} aria-label={account.editNickname + " · " + displayName}>
        {@render portrait(viewer.avatar, displayName)}
        <bdi>{displayName}</bdi>
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round">
          <path d="m15 5 4 4M4 16 16.5 3.5a2.8 2.8 0 0 1 4 4L8 20l-5 1Z"/>
        </svg>
      </button>
    {:else}
      <div class="guest-author">
        {@render portrait(undefined, t.guest)}
        {t.guest}
        <button type="button" class="m3-state-layer" onclick={signIn}>{account.signIn}</button>
      </div>
    {/if}
    <div class="writing">
      <label class="sr-only" for={`comment-input-${target}`}>{reply ? t.writeReply : t.write}</label>
      <textarea id={`comment-input-${target}`} bind:this={input} bind:value={content} disabled={busy}
        maxlength="2000" rows="3" placeholder={t.placeholder} oninput={() => sent = pending = false}></textarea>
      <div class="compose-actions">
        <button type="button" class="m3-state-layer" aria-expanded={emojis} title={t.emoji} aria-label={t.emoji} onclick={() => emojis = !emojis}>
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
            <circle cx="12" cy="12" r="9.3"/><path d="M8 14a4.5 4.5 0 0 0 8 0M9 9.5h.1M14.9 9.5h.1"/>
          </svg>
        </button>
        <button type="button" class="m3-state-layer" aria-expanded={addImages} title={t.addImages} aria-label={t.addImages} onclick={() => addImages = !addImages}>
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round">
            <rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m4 18 5-5 3 3 4-5 5 6"/>
          </svg>
          {#if images.length}<span>{images.length}</span>{/if}
        </button>
        <small class="counter">{content.length} / 2000</small>
        <button type="submit" aria-busy={operation === "submit"} class="submit m3-state-layer"
          disabled={busy || (!staffReply && !ready) || accountMismatch || sessionChanged || (!content.trim() && !images.length) || images.length > 3}>
          {operation === "submit" ? account.sending : staffReply ? tools.staff : reply ? t.sendReply : t.send}
        </button>
      </div>
      {#if emojis}
        <div class="emojis">
          {#each emojiList as emoji}
            <button type="button" class="m3-state-layer" aria-label={t.insert.replace("{emoji}", emoji)} disabled={busy}
              onclick={() => insertEmoji(emoji)}>{emoji}</button>
          {/each}
        </div>
      {/if}
      {#if addImages}
        <label class="attachments">{t.images}
          <textarea bind:value={imageUrls} oninput={() => sent = pending = false} disabled={busy} rows="2" maxlength="6200" placeholder="https://…/image.webp"></textarea>
        </label>
      {/if}
    </div>
    {#if images.length > 3}<p role="alert">{t.maxImages}</p>{/if}
    {#if !staffReply}
      <TurnstileGate scope="comment" bind:token bind:ready resetKey={reset} refreshKey={verificationRevision} />
    {/if}
  </form>
{/snippet}

<div class="interaction" class:with-share={!!share} hidden={policy === "off" && !open}>
  <div class="tools">
    <button class="reaction m3-state-layer" type="button" aria-busy={reacting} aria-pressed={liked}
      aria-label={`${liked ? t.unlike : t.like} · ${likes}`} title={readOnly ? t.readOnly : liked ? t.unlike : t.like}
      disabled={!interactive || reacting || refreshing || busy || readOnly || policy === "off"} onclick={event => react(event.currentTarget)}>
      {@render heart(liked)} <span>{likes}</span>
    </button>
    {@render share?.()}
  </div>
  <details id={`discussion-${target}`} class="discussion" class:in-view={inView} bind:this={discussion} bind:open
    ontoggle={event => { if (event.currentTarget.open && !loaded && !busy) void load(1); }}>
    <summary class="m3-state-layer" title={open ? t.collapse : t.expand}>
      <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round">
        <path d="M3 7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v7a4 4 0 0 1-4 4H9l-5 3v-4.4A4 4 0 0 1 3 14Z"/><path d="M8 9h8M8 13h5"/>
      </svg>
      <span>{ui.comments}</span><span class="count">{count}</span>
      <span class="hint" aria-label={open ? t.collapse : t.expand}>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 8 5 5 5-5"/></svg>
      </span>
    </summary>
    {#if open}
      <div class="panel">
        {#if sent}<p role="status">{t.sent}</p>{/if}
        {#if pending}<p role="status">{t.pending}</p>{/if}
        {#if error}
          <p role="alert">{error} <button type="button" class="m3-state-layer" onclick={() => load(page, !loaded && linkedId ? { kind: "posted", id: linkedId } : undefined)}>{t.refresh}</button></p>
        {/if}
        {#if !loaded && operation === "load"}<p role="status">{ui.commentsLoading}</p>{/if}
        {#if loaded && policy === "off"}
          <p>{t.closed}</p>
        {:else if loaded}
          <div class="ordering">
            {#if returnTo}
              <button type="button" class="m3-state-layer return" disabled={busy} onclick={() => { void load(page, { kind: "posted", id: returnTo }); returnTo = 0; }}>↩ {t.back}</button>
            {:else}
              <span class="context" title={source || title}>{#if conversation}{t.conversation} · {total}{:else}{t[kind]}{#if source} · {source}{/if}{/if}</span>
            {/if}
            {#if conversation}
              <button type="button" class="all-comments m3-state-layer" disabled={busy} onclick={() => toggleConversation()}>
                <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5m6-6-6 6 6 6"/></svg>
                {t.allComments}
              </button>
            {:else}
              <select aria-label={t.sort} disabled={busy} value={sort} onchange={e => {
                sort = e.currentTarget.value; returnTo = 0; void load(1);
              }}>
                <option value="latest">{t.latest}</option>
                <option value="oldest">{t.oldest}</option>
                <option value="popular">{t.popular}</option>
              </select>
            {/if}
            <button type="button" class="refresh m3-state-layer" aria-label={t.refresh} title={t.refresh} disabled={busy}
              onclick={() => { sent = pending = false; void load(page); }}>
              <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round"><path d="M20.5 10A8.5 8.5 0 1 0 19 17m1.5-12v5h-5"/></svg>
            </button>
          </div>
          {#if readOnly}
            <p class="muted">{t.readOnly}</p>
          {:else if requiresLogin}
            <p class="sign-in">{t.login} <button type="button" class="m3-state-layer" onclick={signIn}>{account.signIn}</button></p>
          {:else if reply ? !comments.some(item => item.id === reply?.id && !item.deleted) : !conversation}
            {@render composer()}
          {/if}
          {#if !comments.length}<p class="muted empty">{t.empty}</p>{/if}
          {#each comments as comment (comment.id)}
            {@const long = comment.content.length > 340 || comment.content.split("\n").length > 6}
            {@const full = expanded.includes(comment.id)}
            <article class:highlighted={highlighted === comment.id} class:reply={!!comment.parentId} id={`comment-${comment.id}`}>
              <header>
                {#if comment.mine && !comment.deleted && viewer}
                  <button class="own-avatar" type="button" onclick={editNickname} title={account.editNickname} aria-label={account.editNickname}>
                    {@render portrait(viewer.avatar, displayName)}
                  </button>
                {:else}
                  {@render portrait(comment.deleted ? undefined : comment.avatar, comment.deleted ? "·" : authorName(comment))}
                {/if}
                <div class="person">
                  <div class="identity">
                    <strong dir="auto">{comment.deleted ? t.deleted : authorName(comment)}</strong>
                    {#if comment.pinned}<span class="badge">{ui.pinned}</span>{/if}
                    {#if !comment.deleted && ["admin", "superadmin"].includes(comment.role)}
                      <span class="staff">{comment.role === "superadmin" ? t.owner : workspace.author}</span>
                    {:else if !comment.deleted && comment.role === "guest" && comment.name && comment.name !== t.guest}
                      <span class="muted">{t.guest}</span>
                    {/if}
                  </div>
                  <time datetime={new Date(comment.createdAt * 1000).toISOString()}>
                    {new Date(comment.createdAt * 1000).toLocaleString(language.replace("_", "-"), {
                      year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
                    })}
                  </time>
                </div>
                {#if !comment.deleted}
                  <button type="button" class="permalink m3-state-layer" aria-label={copied === comment.id ? t.copied : t.copy} title={t.copy}
                    onclick={() => copyLink(comment.id)}>
                    {#if copied === comment.id}
                      <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m4 12 5 5L20 6"/></svg>
                    {:else}
                      <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="m10 7 2-2a5 5 0 0 1 7 7l-2 2m-3 3-2 2a5 5 0 0 1-7-7l2-2m2 5 6-6"/></svg>
                    {/if}
                  </button>
                {/if}
              </header>
              {#if !comment.deleted}
                <div class="message">
                  {#if comment.parentId}
                    {#if comment.parentDeleted}<p class="muted">{t.deleted}</p>
                    {:else}
                      <button type="button" class="parent m3-state-layer" disabled={busy} title={t.parent}
                        onclick={() => { returnTo = comment.id; void load(page, {kind:"posted", id:comment.parentId!}); }}>
                        {t.replyTo.replace("{name}", () => (comment.parentMine && displayName) || comment.replyTo || t.guest)}
                        {#if comment.parentExcerpt}<span>{comment.parentExcerpt}</span>{/if}
                      </button>
                    {/if}
                  {/if}
                  {#if comment.content}
                    {#if kind==="post"&&citedText(comment.content)}
                      <button type="button" class="thread m3-state-layer" onclick={()=>{error=locateQuote(target,citedText(comment.content))?"":quoteUI[1]}}>{quoteUI[0]}</button>
                    {/if}
                    <p class="body" class:clamped={long && !full}>{comment.content}</p>
                    {#if long}
                      <button type="button" aria-expanded={full} class="more m3-state-layer"
                        onclick={() => expanded = full ? expanded.filter(id => id !== comment.id) : [...expanded, comment.id]}>
                        {full ? t.less : t.more}
                      </button>
                    {/if}
                  {/if}
                  {#if comment.images.length}
                    <div class="images">
                      {#each comment.images as src}
                        <a href={src} target="_blank" rel="noopener noreferrer nofollow ugc" data-no-swup>
                          <img {src} alt={t.image} loading="lazy" decoding="async" referrerpolicy="no-referrer"
                            onerror={e => { if (e.currentTarget instanceof HTMLImageElement) e.currentTarget.alt = t.imageError; }} />
                        </a>
                      {/each}
                    </div>
                  {/if}
                  <footer>
                    <button type="button" class="m3-state-layer" disabled={busy || readOnly} aria-pressed={comment.liked}
                      aria-busy={operation === "like" && likeTarget === comment.id} onclick={event => like(comment, event.currentTarget)}
                      aria-label={`${comment.liked ? t.unlike : t.likeComment} · ${comment.likes}`} title={comment.liked ? t.unlike : t.likeComment}>
                      {@render heart(comment.liked)} {comment.likes}
                    </button>
                    {#if !conversation && (comment.parentId || comment.hasReplies)}
                      <button type="button" class="thread m3-state-layer" disabled={busy} onclick={() => toggleConversation(comment.id)}>
                        {t.viewConversation}
                      </button>
                    {/if}
                    {#if staff}
                      <button type="button" class="m3-state-layer" aria-expanded={menu===comment.id}
                        aria-label={tools.tools} title={tools.tools} disabled={busy}
                        onclick={()=>{moderated=0;menu=menu===comment.id?0:comment.id;}}>
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                          <circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/>
                        </svg>
                      </button>
                    {/if}
                    {#if comment.mine && !readOnly && !canManage(viewer)}
                      <button type="button" class="discard m3-state-layer" aria-label={t.remove} title={t.remove} disabled={busy} onclick={() => remove(comment)}>
                        <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18m-12 0V3h6v3m4 0-1 15H6L5 6m5 4v7m4-7v7"/></svg>
                      </button>
                    {/if}
                    {#if !readOnly}
                      <button type="button" class="respond m3-state-layer" disabled={busy} onclick={() => startReply(comment)}>
                        <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m10 5-7 6 7 6v-4c5 0 8 1 11 6-1-8-4-11-11-11Z"/></svg>
                        {t.reply}
                      </button>
                    {/if}
                  </footer>
                  {#if staff && menu===comment.id}
                    <CommentTools {language} {target} {comment} name={authorName(comment)} {busy} manage={canManage(viewer)} act={moderate}/>
                  {:else if staff && moderated===comment.id}
                    <small role="status">{tools.updated}</small>
                  {/if}
                </div>
                {#if !readOnly && reply?.id === comment.id}
                  {@render composer()}
                {/if}
              {/if}
            </article>
          {/each}
          {#if conversation && total > 3}
            <button type="button" class="all-comments m3-state-layer" disabled={busy} onclick={() => toggleConversation()}>
              ← {t.allComments}
            </button>
          {/if}
          {#if total > pageSize}
            <nav aria-label={t.paging}>
              <button type="button" class="m3-state-layer" disabled={busy || page === 1} onclick={() => switchPage(page - 1)}>{t.previous}</button>
              <span>{page} / {Math.ceil(total / pageSize)}</span>
              <button type="button" class="m3-state-layer" disabled={busy || page * pageSize >= total} onclick={() => switchPage(page + 1)}>{t.next}</button>
            </nav>
          {/if}
        {/if}
      </div>
    {/if}
  </details>
  {#if reactionError}<p role="alert">{reactionError}</p>{/if}
</div>
<style>
  .interaction {
    --line: color-mix(in srgb, var(--outline-variant) 57%, transparent);
    --soft: color-mix(in srgb, var(--primary) 6%, transparent);
    --like: light-dark(#b33354, #ff9fb2);
    position: relative;
    min-width: 0;
    margin-top: 1rem;
    padding-top: .45rem;
    border-top: 1px solid var(--line);
    color: var(--on-surface);
    overflow-wrap: anywhere;
    font-size: .94rem;
    font-variant-numeric: tabular-nums;
  }
  .discussion { scroll-margin-top: 5.5rem; min-width: 0; }
  summary, .tools, .ordering, header, .identity, .responding, footer, nav, .compose-actions, .guest-author, .images {
    display: flex;
    align-items: center;
    gap: .45rem;
  }
  button, summary, select { cursor: pointer; color: var(--on-surface-variant); border-radius: 14px; min-height: 44px; font-size: .87rem; }
  button, summary { padding: .38rem .58rem; font-weight: 550; }
  button { display: inline-flex; justify-content: center; align-items: center; gap: .38rem; min-width: 42px; }
  button:disabled { opacity: .58; cursor: default; }
  button:enabled:hover, .discussion[open] summary, summary:hover, button[aria-expanded="true"] { color: var(--primary); background: var(--soft); }
  button[aria-pressed="true"] { color: var(--like, var(--primary)); }
  svg { flex: 0 0 auto; }
  .compose-actions button[aria-expanded="true"] { color: var(--primary); background: var(--soft); }
  .tools { position: absolute; inset-inline-end: 0; top: .45rem; height: 44px; gap: .2rem; }
  summary { list-style: none; width: fit-content; max-width: calc(100% - 5rem); }
  .with-share summary { max-width: calc(100% - 8rem); }
  summary::-webkit-details-marker { display: none; }
  .hint { display: inline-flex; transition: transform .16s ease-out; }
  [open] .hint { transform: rotate(180deg); }
  .panel { padding-top: .55rem; }
  .ordering { margin: .25rem 0; font-size: .83rem; color: var(--on-surface-variant); }
  .context, .return { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .return { justify-content: start; color: var(--primary); }
  .ordering select { background: var(--surface-container); padding: 0 .45rem; font-size: inherit; max-width: 45%; }
  .sign-in, .empty { margin: .5rem 0; font-size: .85rem; color: var(--on-surface-variant); }
  .sign-in button, .more, .all-comments, .thread { color: var(--primary); }
  .all-comments { font-size: .82rem; }
  .thread { order: 1; }
  .ordering .all-comments { max-width: 62%; }
  article { padding: 1.05rem 0 .6rem; border-top: 1px solid var(--line); scroll-margin-top: 6rem; min-width: 0; }
  article.highlighted { background: var(--soft); box-shadow: -.6rem 0 var(--soft), .6rem 0 var(--soft); border-radius: 12px; border-color: transparent; }
  header { gap: .7rem; }
  .person { flex: 1; min-width: 0; line-height: 1.4; }
  .identity, footer, .images { flex-wrap: wrap; }
  .identity strong { font-size: .92rem; }
  time, .muted, .counter { font-size: .78rem; color: var(--on-surface-variant); }
  .badge, .staff { font-size: .72rem; border-radius: 8px; padding: .08rem .4rem; color: var(--primary); background: var(--soft); }
  .badge { background: var(--primary-container); color: var(--on-primary-container); }
  .avatar { flex: none; width: 38px; height: 38px; border-radius: 50%; object-fit: cover; }
  .initial { display: grid; place-items: center; font-weight: 650; background: var(--secondary-container); color: var(--on-secondary-container); }
  .message { margin-inline-start: calc(38px + .7rem); }
  .parent { display: block; text-align: start; font-size: .82rem; margin: .6rem 0; padding: .5rem .75rem;
    border-inline-start: 2px solid var(--primary); background: var(--soft); color: var(--primary);
    border-radius: 0 .8rem .8rem 0; overflow-wrap: anywhere; max-width: 100%; width: 100%; }
  .parent span { display: block; color: var(--on-surface-variant); font-weight: 400; }
  .body { white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.75; margin: .5rem 0 .2rem; }
  .clamped { display: -webkit-box; -webkit-line-clamp: 6; line-clamp: 6; -webkit-box-orient: vertical; overflow: hidden; }
  .images { margin-top: .55rem; }
  .images a { max-width: min(100%, 12rem); border-radius: 12px; overflow: hidden; }
  .images img { max-width: 100%; max-height: 12rem; object-fit: contain; }
  footer { gap: .15rem; }
  footer button { font-size: .82rem; }
  .discard { order: 2; margin-inline-start: auto; }
  .discard:enabled:hover, [role="alert"] { color: var(--error); }
  nav { justify-content: center; margin-block: .9rem; font-size: .87rem; }
  form { display: grid; grid-template-columns: minmax(0, 1fr); gap: .62rem; margin: .7rem 0; }
  .responding { justify-content: space-between; color: var(--primary); font-size: .84rem; }
  .responding button { flex-shrink: 0; }
  label { font-size: .85rem; }
  textarea { width: 100%; min-width: 0; box-sizing: border-box; padding: .72rem; color: inherit; resize: vertical; background: transparent; }
  .own-avatar { width: 44px; min-width: 44px; padding: 0; margin-inline: -3px; border-radius: 50%; }
  .author-button, .guest-author { min-width: 0; max-width: 100%; justify-self: start; font-size: .87rem; }
  .author-button { gap: .55rem; padding: .25rem .65rem .25rem .2rem; border-radius: 24px; }
  .author-button bdi { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .author-button .avatar, .guest-author .avatar { width: 30px; height: 30px; }
  .author-button svg, .guest-author { color: var(--on-surface-variant); }
  .guest-author button, .session-notice button { color: var(--primary); }
  .writing { border-radius: 18px; border: 1px solid var(--outline-variant); background: color-mix(in srgb, var(--surface-container-low) 55%, transparent); }
  .writing:focus-within { border-color: var(--primary); }
  .writing > textarea { display: block; border: 0; outline: none; border-radius: inherit; line-height: 1.6; }
  .compose-actions { flex-wrap: wrap; padding: .2rem .4rem .38rem; gap: .05rem; }
  .counter { margin-inline: auto .5rem; white-space: nowrap; }
  .submit, .submit:enabled:hover { padding-inline: 1rem; border-radius: 999px; background: var(--primary); color: var(--on-primary); }
  .attachments { display: grid; gap: .3rem; padding: .7rem; color: var(--on-surface-variant); border-top: 1px solid var(--line); }
  .attachments textarea { background: var(--surface); border-radius: 12px; }
  .emojis { display: grid; grid-template-columns: repeat(auto-fill, minmax(44px, 1fr)); border-top: 1px solid var(--line); padding: .4rem; }
  .emojis button { font-size: 1.16rem; }
  [role="status"] { color: var(--primary); font-size: .85rem; }
  @media (max-width: 900px) {
    textarea { font-size: 16px; }
    :global(body:has(details.discussion[open].in-view) #floating-controls) { visibility: hidden; opacity: 0; pointer-events: none; }
  }
  @media (max-width: 560px) {
    .message { margin-inline-start: .2rem; }
    .compose-actions { padding-inline: .18rem; }
    .submit { padding-inline: .72rem; margin-inline-start: auto; }
    .counter { font-size: .71rem; }
    .ordering { gap: .2rem; }
    .with-share summary { max-width: calc(100% - 7rem); }
    summary { gap: .3rem; padding-inline: .3rem; }
    .tools { gap: 0; }
    .reaction { padding-inline: .4rem; }
  }
  @media (max-width: 360px) {
    .counter { display: none; }
    .with-share .hint { display: none; }
  }
  @media (prefers-reduced-motion: reduce) {
    .hint { transition: none; }
  }
</style>
