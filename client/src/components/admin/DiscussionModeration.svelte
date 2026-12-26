<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import Icon from "@components/atoms/display/Icon.svelte";
  import { getAdminText } from "@i18n/adminI18n";
  import { getDiscussionText } from "@i18n/discussion";
  import { commentLink } from "../../../../shared/discussion";
  import { request } from "@/services/api";
  import { authStore } from "@/stores/auth";
  import { workText } from "@i18n/workbench";
  import type { WorkReason } from "../../../../shared/workbench";
  import CommentReview from "./CommentReview.svelte";
  import DiscussionPolicy from "./DiscussionPolicy.svelte";
  import WritingAssistant from "./WritingAssistant.svelte";

  type Policy = "public" | "login_required" | "off";
  type Mode = "direct" | "guests" | "all";
  type View = "all" | "published" | "pending" | "unanswered" | "answered" | "handled" | "pinned" | "deleted" | "muted";
  type Focus = "" | "unread" | "flagged";
  type Listing = View | "sources" | "unread";
  type Badge = { unread: number; published: number; pending: number };
  type Group = { target: string; title: string; latest: number; published: number; pending: number;
    unread: number; unreadQueue: number; flagged?: number; excerpt: string; name: string };
  type Action = "approve" | "reject" | "handled" | "reopen" | "remove";
  type Kind = "post" | "moment" | "album";
  type Muted = { userId: number; name: string; mutedUntil: number };
  type Stats = Record<"pending" | "published" | "unanswered" | "pinned" | "muted", number> & { mode: Mode };
  interface Row {
    id: number; name: string; title: string; target: string; createdAt: number;
    slug: string | null; userId: number | null; role: string; mutedUntil: number | null;
    content: string; images: string[]; replyTo: string | null; parentText: string | null;
    deleted: boolean; parentDeleted: boolean; pinned: boolean; pending: boolean; handled: boolean;
    aiAction?: "keep" | "remove"; aiReason?: WorkReason; aiConfidence?: number;
    answered: boolean; unread: boolean; likes: number; policy: Policy;
  }

  let { lang, manager, editor, sourceFilter = $bindable(), initial = "sources", drafts = $bindable({}), sending = $bindable(false), unread, onunread, navigate }: {
    lang: string; initial?: Listing; drafts?: Record<number,string>; sending?: boolean;
    manager: boolean; editor: boolean;
    sourceFilter?: { target: string; title: string; locate?: number };
    navigate: (event: MouseEvent) => void;
    unread: number; onunread: (total: number) => void;
  } = $props();
  const labels = $derived(getDiscussionText(lang));
  const tr = $derived(getAdminText(lang).inbox);
  const ai = $derived(workText(lang));
  const mainViews = $derived((["published", "unanswered", "pending", "pinned", "muted"] as const)
    .filter(view => (manager && !sourceFilter) || view !== "muted"));
  const extraViews = ["all", "answered", "handled", "deleted"] as const;
  const base = "/discussions/moderation";
  const icons = {
    post: "material-symbols:article-outline-rounded", moment: "material-symbols:chat-bubble-outline-rounded",
    album: "material-symbols:photo-library-outline-rounded",
  };
  let stats = $state<Stats>();
  let badge = $state<Badge>();
  let reviewPanel = $state<CommentReview>();
  let reviewStats = $state<{eligible:number; flagged:number}>();
  let focus = $state<Focus>("");
  let thread = $state<Pick<Stats, "published"|"pending"|"pinned"|"unanswered"> & { unreadQueue: number; unreadPublished: number }>();
  const threadUnread = $derived((thread?.unreadPublished ?? 0) + (thread?.unreadQueue ?? 0));
  let view = $state<Listing>(untrack(() => initial));
  let groups = $state<Group[]>([]);
  const grouped = $derived(view !== "muted" && !sourceFilter);
  let previous: { target: string; view: Listing; focus: Focus; kind: string; search: string; page: number; top: number } | undefined;
  let kind = $state("all");
  let query = $state("");
  let search = $state("");
  let page = $state(1);
  let hasMore = $state(false);
  let rows = $state<Row[]>([]);
  let mutes = $state<Muted[]>([]);
  let chosen = $state<number[]>([]);
  let current = $state<number>();
  let opened = $state(false);
  let picturePanel = $state<HTMLDetailsElement>();
  let expandedPanel = $state<HTMLDetailsElement>();
  let loading = $state(true);
  let error = $state("");
  let notice = $state("");
  let assistant = $state(false);
  let days = $state(7);
  let panel = $state<HTMLElement>();
  let list = $state<HTMLDivElement>();
  let feed = $state<HTMLDivElement>();
  const busy = $derived(loading || sending);
  const selected = $derived(rows.find(row => row.id === current));
  const eligible = $derived(rows.filter(r => !r.deleted).map(r => r.id));
  const canResolve = $derived(rows.some(r => chosen.includes(r.id) && needsReply(r)));
  const canReopen = $derived(rows.some(r => chosen.includes(r.id) && r.handled));

  const staff = (row: Row) => row.role === "admin" || row.role === "superadmin";
  const needsReply = (row: Row) => !staff(row) && !row.handled && !row.answered && !row.pending && !row.deleted;
  const source = (row: Pick<Row,"target">) => tr[row.target.split(":")[0] as Kind];
  const date = (stamp: number) => new Date(stamp * 1000).toLocaleString(lang.replace("_", "-"), {
    year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
  });
  async function openSource(group: Group) {
    if (busy) return;
    previous = { target: group.target, view, focus, kind, search, page, top: scrollArea()?.scrollTop ?? 0 };
    sourceFilter = { target: group.target, title: group.title || group.target };
    if (view === "sources" || view === "unread") {
      focus = view === "unread" ? "unread" : "";
      const queueFirst = group.unread === group.unreadQueue && (group.unread > 0 || !!group.flagged);
      view = !group.published || queueFirst ? "pending" : "published";
    }
    kind = "all";
    query = search;
    await load(1);
    jumpToTop();
  }

  let inbox = $state<HTMLElement>();
  const scrollArea = () => inbox?.closest<HTMLElement>("[data-admin-scroll]");
  function jumpToTop() {
    void tick().then(() => inbox?.scrollIntoView({ block:"start", behavior:"instant" }));
  }
  async function backToGroups() {
    if (busy) return;
    sourceFilter = undefined;
    kind = previous?.kind ?? "all";
    query = search = previous?.search ?? "";
    view = previous?.view ?? "sources";
    focus = previous?.focus ?? "";
    await load(previous?.page ?? 1);
    await tick();
    if (previous) {
      scrollArea()?.scrollTo({ top: previous.top, behavior:"instant" });
      const opener = Array.from(inbox?.querySelectorAll<HTMLButtonElement>(".group-open") ?? [])
        .find(button => button.dataset.thread === previous?.target);
      opener?.focus({ preventScroll:true });
    } else jumpToTop();
    previous = undefined;
  }

  async function markRead(scope: string) {
    // "Read group" covers both tabs, up to the last loaded checkpoint only.
    const snapshot = badge;
    if (!snapshot || busy) return;
    await act(base + "/read", {scope, published:snapshot.published, pending:snapshot.pending}, "PUT", tr.marked);
  }

  async function load(next = page, keep = false, result = "") {
    const retained = keep ? current : undefined;
    loading = true;
    error = "";
    notice = result;
    chosen = [];
    const queryString = new URLSearchParams({ view, kind, q: search, page: String(next) });
    if (sourceFilter) queryString.set("target", sourceFilter.target);
    const locate=sourceFilter?.locate;
    if (locate) queryString.set("locate",String(locate));
    if (focus) queryString.set("focus", focus);
    const [counts, response] = await Promise.all([
      request(base + "/summary" + (sourceFilter ? "?target=" + encodeURIComponent(sourceFilter.target) : "")),
      view === "muted" ? request<Muted[]>(base + "/mutes?page=" + next)
        : grouped ? request<Group[]>(base + "/groups?" + queryString) : request<Row[]>(base + "?" + queryString),
    ]);
    if (counts.success) {
      stats = counts.summary;
      badge = counts.badge;
      thread = counts.thread;
      reviewStats = counts.review;
      onunread(counts.badge?.unread ?? 0);
    } else {
      stats = badge = thread = reviewStats = undefined;
    }
    if (!response.success || !counts.success) error = response.error || counts.error || tr.failed;
    const data = response.success ? response.data ?? [] : [];
    if (!data.length && next > 1 && response.success && counts.success)
      return load(keep ? next - 1 : 1, false, result);
    page = locate && response.success ? response.page : next;
    hasMore = !!response.hasMore;
    groups = grouped ? data as Group[] : [];
    rows = sourceFilter ? data as Row[] : [];
    mutes = view === "muted" ? data as Muted[] : [];
    const exists = rows.some(row => row.id === retained);
    current = exists ? retained : (rows.find(row => row.unread) ?? rows[0])?.id;
    if (!exists) {
      opened = false;
      if (feed) feed.scrollTop = 0;
    }
    loading = false;
    if (locate && sourceFilter) {
      const requested=rows.find(row=>row.id===locate && row.target===sourceFilter?.target);
      sourceFilter={target:sourceFilter.target,title:requested?.title || sourceFilter.title};
      if (requested) {
        select(requested);
        await tick();
        feed?.querySelector(".row-action[aria-pressed=true]")?.scrollIntoView({block:"nearest"});
        panel?.scrollIntoView({block:"nearest"});
      } else if (response.success) error=tr.deleted;
    }
  }

  async function filter(to: Listing, group = kind, scope: Focus = to === view ? focus : "") {
    if (busy) return;
    search = query.trim();
    if (kind !== group || to === "muted") sourceFilter = undefined;
    kind = group;
    focus = scope;
    view = to;
    await load(1);
  }

  function toggleUnread() {
    if (focus === "unread") return filter(view, kind, "");
    const queue = thread?.unreadQueue && (view === "pending" || !thread.unreadPublished);
    return filter(queue ? "pending" : "published", kind, "unread");
  }

  function tabCount(item: typeof mainViews[number]) {
    if (thread && item !== "muted") {
      if (focus === "unread" && item === "published") return thread.unreadPublished;
      if (focus === "unread" && item === "pending") return thread.unreadQueue;
      return thread[item];
    }
    return stats?.[item] ?? "–";
  }

  async function refreshInbox() {
    if (!busy) await Promise.all([load(page, true), reviewPanel?.refresh()]);
  }

  async function turnPage(next:number) {
    if (busy) return;
    await load(next);
    await tick();
    const first = inbox?.querySelector<HTMLButtonElement>(".group-open, .row-action, .mute-row button");
    first?.focus({preventScroll:true});
    (list ?? first ?? inbox)?.scrollIntoView({block:"start",behavior:"instant"});
  }

  async function returnToList() {
    opened = false;
    await tick();
    const row = feed?.querySelector<HTMLButtonElement>(".row-action[aria-pressed=true]");
    row?.focus({preventScroll:true});
    (row ?? list)?.scrollIntoView({block:"center",behavior:"instant"});
  }

  function select(row: Row) {
    current = row.id;
    opened = true;
    days = 7;
    error = "";
    notice = "";
    tick().then(() => {
      if (panel && list && !list.getClientRects().length) panel.scrollIntoView({ block: "start" });
    });
  }

  async function act(path: string, body: object, method = "PUT", success = tr.saved as string) {
    if (busy) return;
    error = notice = "";
    sending = true;
    try {
      const res = await request(path, { method, body: JSON.stringify(body) });
      if (!res.success) {
        error = res.error || tr.failed;
        return;
      }
      const leaveUnread = path === base + "/read" && focus === "unread";
      if (leaveUnread) focus = "";
      await load(leaveUnread ? 1 : page, !leaveUnread, res.skipped ? `${tr.skipped} · ${res.skipped}` : success);
      return true;
    } finally { sending = false; }
  }

  async function batch(action: Action, ids: number[] = chosen) {
    if (!ids.length || busy) return;
    if ((action === "remove" || action === "reject") && !confirm((action === "remove" ? tr.confirmRemove : tr.confirmReject) + " (" + ids.length + ")")) return;
    if (await act(base + "/batch", { action, ids }, "POST") && action === "remove") {
      for (const id of ids) delete drafts[id];
    }
  }
  function mute(id: number, duration: number) {
    if (!duration || confirm(tr.confirmMute)) void act(base + "/mutes/" + id, { days: duration });
  }
  async function reviewFinished(hasAdvice: boolean) {
    if (hasAdvice) {
      focus = "";
      view = "pending";
      query = search = "";
      kind = "all";
      await load(1);
    } else await load(page, true);
  }
  async function review(el: HTMLSelectElement) {
    const mode = el.value;
    if (stats) el.value = stats.mode;
    await act(base + "/settings", { mode });
  }
  async function reply(row: Row) {
    const content = drafts[row.id]?.trim();
    if (!content || content.length > 2000 || busy || row.deleted || row.pending || !authStore.user) return;
    const accepted = await act(base + "/reply/" + encodeURIComponent(row.target), {
      parentId: row.id, content, images: [], expectedAuthor: authStore.user.id,
    }, "POST", tr.sent);
    if (accepted) delete drafts[row.id];
  }
  onMount(() => { void load(); });
  $effect(() => {
    if (grouped && !busy && !error && badge && badge.unread !== unread) {
      untrack(() => { void load(); });
    }
  });
</script>

<section class="inbox" aria-busy={busy} bind:this={inbox}>
  <header>
    <div><h2>{tr.title}</h2><p>{tr.description}</p></div>
    {#if manager}
      <div class="review">
        <label>{tr.mode}
          <select value={stats?.mode} disabled={busy || !stats} onchange={e => review(e.currentTarget)}>
            <option value="direct">{tr.direct}</option><option value="guests">{tr.guests}</option><option value="all">{tr.allReview}</option>
          </select>
        </label>
        <p>{tr.modeHelp}</p>
      </div>
    {/if}
  </header>

  {#if sourceFilter}
    <div class="thread-bar">
      <button type="button" class="source-filter m3-state-layer" disabled={busy} onclick={backToGroups}
        title={tr.backSources}>
        <Icon icon="material-symbols:arrow-back-rounded" width="18"/>{tr.backSources}
      </button>
      <h3>{source(sourceFilter)} · {sourceFilter.title}</h3>
      {#if threadUnread}
        <button type="button" class="mark m3-state-layer" disabled={busy || !badge}
          onclick={() => sourceFilter && markRead(sourceFilter.target)}>{tr.markSource} · {threadUnread}</button>
      {/if}
    </div>
  {/if}
  {#if manager && view !== "muted"}
    <CommentReview bind:this={reviewPanel} {lang} {busy} {navigate} target={sourceFilter?.target} through={badge?.pending ?? 0}
      eligible={reviewStats?.eligible ?? 0} waiting={thread?.pending ?? stats?.pending ?? 0} bind:running={sending} onfinish={reviewFinished}/>
  {/if}
  <div class="filters">
    {#if !sourceFilter}
      <button type="button" class="m3-state-layer" aria-pressed={view === "sources"} disabled={busy}
        onclick={() => filter("sources")}>{tr.sources}</button>
      <button type="button" class="m3-state-layer" aria-pressed={view === "unread"} disabled={busy}
        onclick={() => filter("unread")}>{tr.unread}<b>{unread}</b></button>
    {/if}
    {#each mainViews as item}
      <button type="button" class="m3-state-layer" aria-pressed={view === item} disabled={busy}
        onclick={() => filter(item, kind, focus === "unread" && (item === "pending" || item === "published") ? "unread" : "")}>
        {tr[item]}<b>{tabCount(item)}</b>
      </button>
    {/each}
    <select aria-label={tr.moreFilters} value={extraViews.some(item => item === view) ? view : ""} disabled={busy}
      onchange={e => filter(e.currentTarget.value as Listing)}>
      <option value="" disabled>{tr.moreFilters}</option>
      {#each extraViews as item}<option value={item}>{tr[item]}</option>{/each}
    </select>
    <button type="button" class="m3-state-layer refresh" disabled={busy} aria-label={tr.refresh} title={tr.refresh}
      onclick={refreshInbox}><Icon icon="material-symbols:refresh-rounded" width="20"/></button>
  </div>
  {#if view !== "muted" && ((sourceFilter && threadUnread) || (manager && reviewStats?.flagged) || focus)}
    <div class="focus-tools">
      {#if sourceFilter && (threadUnread || focus === "unread")}
        <button type="button" class="m3-state-layer only-unread" disabled={busy} aria-pressed={focus === "unread"}
          onclick={toggleUnread}>{tr.onlyUnread} · {threadUnread}</button>
      {/if}
      {#if manager && (reviewStats?.flagged || focus === "flagged")}
        <button type="button" class="m3-state-layer only-flagged" disabled={busy} aria-pressed={focus === "flagged"}
          onclick={() => filter("pending", kind, focus === "flagged" ? "" : "flagged")}>AI · {tr.suggestRemove} · {reviewStats?.flagged ?? 0}</button>
      {/if}
    </div>
  {/if}
  {#if sourceFilter && !busy && badge && badge.unread !== unread}
    <button type="button" class="mark m3-state-layer" onclick={refreshInbox}>{tr.changed}</button>
  {/if}
  {#if error}<p role="alert">{error}</p>{:else if busy}<p role="status">{tr.loading}</p>
  {:else if notice}<p role="status">{notice}</p>{/if}
  {#snippet searchForm()}
    <form onsubmit={e => { e.preventDefault(); void filter(view); }}>
      {#if grouped}
        <select aria-label={tr.kind} value={kind} disabled={busy} onchange={e => filter(view, e.currentTarget.value)}>
          <option value="all">{tr.kinds}</option><option value="post">{tr.post}</option>
          <option value="moment">{tr.moment}</option><option value="album">{tr.album}</option>
        </select>
      {/if}
      <input type="search" bind:value={query} maxlength="100" placeholder={tr.placeholder} aria-label={tr.placeholder}
        oninput={e => { if (search && !e.currentTarget.value) { query = ""; void filter(view); } }} disabled={busy}/>
      <button type="submit" class="m3-state-layer" aria-label={tr.search} disabled={busy}><Icon icon="material-symbols:search-rounded" width="20"/></button>
    </form>
  {/snippet}
  {#if grouped}
    <div class="sources">
      <div class="group-tools">
        {@render searchForm()}
        <button type="button" class="mark m3-state-layer" disabled={busy || !badge || !unread} onclick={() => markRead("*")}>
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="m2 13 5 5L18 6m-6 11 1 1 9-10"/>
          </svg>
          {tr.markAll}
        </button>
      </div>
      {#each groups as group (group.target)}
        <div class="group" class:fresh={group.unread > 0}>
          <button type="button" class="group-open m3-state-layer" data-thread={group.target} onclick={() => openSource(group)} disabled={busy}>
            <span class="group-icon"><Icon icon={icons[group.target.split(":")[0] as Kind]} width="21"/></span>
            <span class="group-text">
              <span class="group-name"><small>{source(group)}</small><strong>{group.title || group.target}</strong>
                {#if group.unread}<b class="badge">{tr.unread} {group.unread}</b>{/if}
              </span>
              <span class="preview">{group.name || tr.guest} · {group.excerpt || (view === "deleted" ? tr.deleted : tr.images)}</span>
              <span class="group-meta">
                {#if group.published}
                  <span>{view === "sources" || view === "unread" ? tr.published : tr[view]} {group.published}</span>
                {/if}
                {#if group.pending}<em>{tr.pending} {group.pending}</em>{/if}
                {#if manager && group.flagged}<em class="danger">AI · {tr.suggestRemove} {group.flagged}</em>{/if}
                <time>{date(group.latest)}</time>
              </span>
            </span>
            <Icon icon="material-symbols:chevron-right-rounded" width="19"/>
          </button>
          {#if group.unread}
            <button class="mark m3-state-layer" type="button" disabled={busy || !badge} title={group.title}
              onclick={() => markRead(group.target)}>
              {tr.markSource}
            </button>
          {/if}
        </div>
      {:else}
        {#if !busy && !error}<p class="empty">{tr.empty}</p>{/if}
      {/each}
    </div>
  {:else if view === "muted"}
    {#each mutes as user (user.userId)}
      <div class="mute-row">
        <strong>{user.name}</strong><small>{tr.until} {date(user.mutedUntil)}</small>
        <button type="button" class="m3-state-layer" disabled={busy} onclick={() => mute(user.userId,0)}>{tr.unmute}</button>
      </div>
    {:else}
      {#if !busy && !error}<p class="empty">{tr.noMutes}</p>{/if}
    {/each}
  {:else}
    <div class="columns" class:opened>
      <div class="list" bind:this={list}>
        {@render searchForm()}
        {#if manager && eligible.length}
          <div class="bulk">
            <label><input type="checkbox" checked={chosen.length === eligible.length} indeterminate={chosen.length > 0 && chosen.length < eligible.length}
              disabled={busy} onchange={e => chosen = e.currentTarget.checked ? [...eligible] : []}/>
              {chosen.length ? tr.selected + " " + chosen.length : tr.allPage}
            </label>
            {#if chosen.length}
              {#if view === "pending"}
                <button type="button" class="m3-state-layer" disabled={busy} onclick={() => batch("approve")}>{tr.approve}</button>
                <button type="button" class="danger m3-state-layer" disabled={busy} onclick={() => batch("reject")}>{tr.reject}</button>
              {:else}
                {#if canResolve}<button type="button" class="m3-state-layer" disabled={busy} onclick={() => batch("handled")}>{tr.resolve}</button>{/if}
                {#if canReopen}<button type="button" class="m3-state-layer" disabled={busy} onclick={() => batch("reopen")}>{tr.reopen}</button>{/if}
                <button type="button" class="danger m3-state-layer" disabled={busy} onclick={() => batch("remove")}>{tr.remove}</button>
              {/if}
            {/if}
          </div>
        {/if}
        <div class="feed" bind:this={feed}>
          {#each rows as row ((row.pending ? "q" : "c") + row.id)}
            <div class="row" class:active={current === row.id}>
              {#if manager && !row.deleted}
                <label><input type="checkbox" aria-label={tr.choose + " #" + row.id} value={row.id} bind:group={chosen} disabled={busy}/></label>
              {/if}
              <button class="row-action m3-state-layer" disabled={busy} type="button" onclick={() => select(row)} aria-pressed={row.id === current}>
                <span class="line">
                  <strong>{row.deleted ? tr.deleted : row.name || tr.guest}</strong>
                  {#if row.unread}<em class="badge">{tr.unread}</em>{/if}
                  {#if row.pinned}<Icon icon="material-symbols:keep-rounded" width="15"/>{/if}
                  {#if !row.pending && drafts[row.id]?.trim()}<em>{tr.unsent}</em>{/if}
                  <time>{date(row.createdAt)}</time>
                </span>
                <span class="excerpt">{row.content || (row.images.length ? tr.images : "—")}</span>
                <span class="line meta"><span>{source(row)} · {row.title || row.target}</span>
                  {#if manager && row.pending && row.aiReason}<em class:danger={row.aiAction === "remove"}>AI · {ai[row.aiReason]}</em>{/if}
                  {#if row.likes}<small>♡ {row.likes}</small>{/if}
                  {#if row.answered}<em>{tr.answered}</em>{:else if row.handled}<em>{tr.handled}</em>{:else if needsReply(row)}<em>{tr.unanswered}</em>{/if}
                </span>
              </button>
            </div>
          {:else}
            {#if !busy && !error}<p class="empty">{tr.empty}</p>{/if}
          {/each}
        </div>
      </div>

      {#if selected}
        {@const row = selected}
        {#key (row.pending ? "q" : "c") + row.id}
          <article bind:this={panel}>
            <button type="button" class="back m3-state-layer" onclick={returnToList}><Icon icon="material-symbols:arrow-back-rounded" width="18"/>{tr.back}</button>
            <div class="line author">
              <strong>{row.deleted ? tr.deleted : row.name || tr.guest}</strong>
              {#if staff(row)}<em>{tr.staff}</em>{/if}
              <small>#{row.id}</small><time>{date(row.createdAt)}</time>
            </div>
            <a class="source" href={commentLink(row)} target="_blank" rel="noopener noreferrer" title={tr.original}>
              {source(row)} · {row.title || row.target} <Icon icon="material-symbols:open-in-new-rounded" width="15"/>
            </a>
            {#if row.parentDeleted}
              <blockquote>{labels.deleted}</blockquote>
            {:else if row.replyTo != null}
              <blockquote>{tr.replyTo} @{row.replyTo || tr.guest} {row.parentText || ""}</blockquote>
            {/if}
            {#if !row.deleted}
              <p class="body">{row.content}</p>
              {#if manager && row.pending && row.aiReason}
                <p class="suggestion" class:danger={row.aiAction === "remove"}>
                  <Icon icon="material-symbols:auto-awesome-rounded" width="17"/>
                  {ai[row.aiReason]} · {row.aiConfidence}%
                  {#if row.aiAction === "remove"} · {tr.suggestRemove}{/if}
                </p>
              {/if}
              {#if row.images.length}
                <details ontoggle={e => {
                  const el = e.currentTarget;
                  expandedPanel = el.open && el.isConnected ? el : undefined;
                }} bind:this={picturePanel}>
                  <summary>{tr.images} · {row.images.length}</summary>
                  {#if expandedPanel && expandedPanel === picturePanel}
                    <div class="pictures">
                      {#each row.images as src}<img {src} alt={tr.images} loading="lazy" referrerpolicy="no-referrer" />{/each}
                    </div>
                  {/if}
                </details>
              {/if}
              <div class="actions">
                {#if manager && row.pending}
                  <button type="button" class="primary m3-state-layer" disabled={busy} onclick={() => batch("approve",[row.id])}>{tr.approve}</button>
                  <button type="button" class="danger m3-state-layer" disabled={busy} onclick={() => batch("reject",[row.id])}>{tr.reject}</button>
                {:else if !row.pending}
                  <small>{row.likes} {tr.like}</small>
                  {#if manager}
                    <button type="button" class="m3-state-layer" disabled={busy} onclick={() => act(base + "/" + row.id, { pinned: !row.pinned })}>
                      {row.pinned ? tr.unpin : tr.pin}
                    </button>
                    {#if needsReply(row) || row.handled}
                      <button type="button" class="m3-state-layer" disabled={busy}
                        onclick={() => batch(row.handled ? "reopen" : "handled",[row.id])}>{row.handled ? tr.reopen : tr.resolve}</button>
                    {/if}
                    <button type="button" class="danger m3-state-layer" disabled={busy} onclick={() => batch("remove",[row.id])}>{tr.remove}</button>
                  {/if}
                {/if}
              </div>

              {#if editor && !row.pending && row.policy !== "off"}
                <div class="reply">
                  <textarea aria-label={tr.reply} placeholder={tr.reply} maxlength="2000" rows="4"
                    disabled={busy} value={drafts[row.id] || ""} oninput={e => drafts[row.id] = e.currentTarget.value}
                    onkeydown={e => { if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && !e.isComposing) { e.preventDefault(); void reply(row); } }}></textarea>
                  <div class="actions">
                    {#if row.content}
                      <button type="button" disabled={busy} class="m3-state-layer" onclick={() => assistant = true}>
                        <Icon icon="material-symbols:auto-awesome-rounded" width="17"/>{tr.ai}
                      </button>
                    {/if}
                    <small class:danger={(drafts[row.id]?.length || 0) > 2000}>{drafts[row.id]?.length || 0}/2000</small>
                    <button type="button" class="primary m3-state-layer" disabled={busy || !drafts[row.id]?.trim() || drafts[row.id].length > 2000}
                      onclick={() => reply(row)}><Icon icon="material-symbols:send-rounded" width="17"/>{tr.send}</button>
                  </div>
                </div>
                {#if assistant}
                  <WritingAssistant {lang} surface="comment" source={row.content}
                    onapply={value => {
                      if (drafts[row.id]?.trim() && !confirm(tr.replace)) return false;
                      drafts[row.id] = value.text;
                      return true;
                    }} onclose={() => assistant = false}/>
                {/if}
              {/if}
              {#if manager && row.userId && row.role === "user"}
                <div class="actions mute">
                  {#if row.mutedUntil}
                    <small>{tr.until} {date(row.mutedUntil)}</small>
                    <button type="button" class="m3-state-layer" disabled={busy} onclick={() => mute(row.userId!,0)}>{tr.unmute}</button>
                  {:else}
                    <label>{tr.mute}<select bind:value={days} disabled={busy}>
                      {#each [1, 7, 30] as d}<option value={d}>{d} {tr.days}</option>{/each}
                    </select></label>
                    <button type="button" class="m3-state-layer" disabled={busy} onclick={() => mute(row.userId!, days)}>{tr.mute}</button>
                  {/if}
                </div>
              {/if}
            {/if}
            {#if editor}
              <details>
                <summary>{tr.permissions} · {tr[row.policy]}</summary>
                <DiscussionPolicy {lang} target={row.target} initialPolicy={row.policy}
                  onsaved={policy => { for (const r of rows) if (r.target === row.target) r.policy = policy; }}/>
              </details>
            {/if}
          </article>
        {/key}
      {/if}
    </div>
  {/if}
  {#if page > 1 || hasMore}
    <nav class:opened aria-label={tr.title}>
      <button type="button" class="m3-state-layer" disabled={busy || page === 1} onclick={() => turnPage(page - 1)}>{tr.previous}</button>
      <span>{page}</span>
      <button type="button" class="m3-state-layer" disabled={busy || !hasMore} onclick={() => turnPage(page + 1)}>{tr.next}</button>
    </nav>
  {/if}
</section>

<style>
  .inbox { container-type: inline-size; color: var(--on-surface); overflow-wrap: anywhere; font-size: .89rem; }
  h2 { font-size: 1.45rem; font-weight: 700; margin-bottom: .25rem; }
  header, form, .filters, .line, .bulk, label, .actions, .mute-row, nav, .pictures { display: flex; align-items: center; gap: .55rem; }
  header, .bulk, label, .actions, .mute-row, nav, .pictures { flex-wrap: wrap; }
  header { justify-content: space-between; gap: 1rem; }
  header p, small, time, .meta, .empty { color: var(--on-surface-variant); }
  .review p, small, time, .meta { font-size: .8rem; }
  .review p { margin-top: .3rem; }
  button, select, input[type="search"], textarea { background: var(--surface-container); min-height: 40px; border-radius: 12px; padding: .55rem .8rem; color: inherit; }
  button { display: inline-flex; align-items: center; justify-content: center; gap: .4rem; font-weight: 550; }
  button:disabled { opacity: .55; cursor: default; }
  button.primary { color: var(--on-primary); background: var(--primary); }
  .filters { padding-block: 1.4rem 1rem; overflow-x: auto; scrollbar-width: thin; }
  .filters > * { white-space: nowrap; flex-shrink: 0; }
  .focus-tools { display: flex; flex-wrap: wrap; gap: .45rem; margin: -.15rem 0 .7rem; font-size: .83rem; }
  .focus-tools button { border: 1px solid var(--outline-variant); background: transparent; }
  .focus-tools button[aria-pressed="true"] { border-color: var(--primary); }
  .filters button, .focus-tools button { border-radius: 22px; }
  .filters button[aria-pressed="true"], .focus-tools button[aria-pressed="true"], .active { background: var(--primary-container); color: var(--on-primary-container); }
  .filters b { font-size: .78rem; min-width: 1.36rem; padding: .1rem .25rem; background: color-mix(in srgb,currentColor 9%,transparent); border-radius: 12px; }
  .refresh { margin-inline-start: auto; }
  .danger, [role="alert"] { color: var(--error); }
  [role="status"] { color: var(--primary); }
  [role] { margin-bottom: .7rem; }
  .columns { display: grid; grid-template-columns: minmax(315px, .9fr) minmax(360px, 1.25fr); gap: 1rem; align-items: start; }
  .list, article, .mute-row { min-width: 0; border-radius: 22px; border: 1px solid var(--outline-variant); background: var(--surface-container-low); }
  .list { padding: .8rem; }
  .feed { max-height: max(24rem, calc(100dvh - 24rem)); overflow: auto; scrollbar-width: thin; }
  form input { flex: 1; width: 0; min-width: 0; }
  form select { max-width: 44%; }
  form { gap: .35rem; margin-bottom: .6rem; }
  form button, form select { padding-inline: .55rem; }
  input[type="checkbox"] { width: 17px; height: 17px; accent-color: var(--primary); }
  .bulk { gap: .25rem; font-size: .82rem; margin-block: .2rem .4rem; }
  .bulk label { min-height: 44px; padding-inline: .6rem; }
  .bulk button { padding-inline: .6rem; }
  .row { display: flex; border-radius: 15px; margin-block: .2rem; }
  .row label { align-items: start; padding: 1.07rem .6rem; cursor: pointer; }
  .row-action { display: block; min-width: 0; flex: 1; background: transparent; color: inherit; font-weight: 400; text-align: start; padding: .85rem .6rem; }
  .row label + button { padding-left: 0; }
  .row time { font-size: .73rem; }
  .row .meta em { max-width: 70%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  time, .mute-row button, .reply small { margin-left: auto; }
  em, time { flex-shrink: 0; }
  em { font-style: normal; font-size: .75rem; color: var(--primary); font-weight: 600; }
  .line strong, .meta span { white-space: nowrap; text-overflow: ellipsis; overflow: hidden; }
  .meta { justify-content: space-between; }
  .excerpt { display: -webkit-box; line-height: 1.55; margin-block: .35rem; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .empty { text-align: center; padding: 2.2rem 1rem; }
  article { padding: clamp(.8rem,2cqi,1.6rem); }
  .back { display: none; }
  .author { margin: .35rem 0; flex-wrap: wrap; }
  .author strong { font-size: 1.12rem; }
  .source, summary { color: var(--primary); padding-block: .65rem; cursor: pointer; }
  .suggestion { display: flex; align-items: center; gap: .4rem; font-size: .88rem; padding: .65rem .8rem;
    border-radius: 14px; background: var(--surface-container); margin-bottom: .8rem; }
  .sources { border: 1px solid var(--outline-variant); background: var(--surface-container-low); border-radius: 22px; padding: .85rem; }
  .thread-bar, .group-tools, .group, .group-meta, .group-name { display: flex; align-items: center; gap: .65rem; }
  .thread-bar, .group-tools, .group-meta { flex-wrap: wrap; }
  .thread-bar { margin-top: 1rem; }
  .thread-bar h3 { flex: 1 1 12rem; font-size: 1rem; font-weight: 650; }
  .group-tools { justify-content: space-between; padding-bottom: .7rem; }
  .group-tools form { min-width: 0; width: 100%; flex: 1 1 16rem; max-width: 38rem; margin: 0; }
  .mark, .source-filter { font-size: .83rem; color: var(--primary); }
  .group { padding: .45rem 0; border-top: 1px solid var(--outline-variant); }
  .group-open { flex: 1; min-width: 0; text-align: start; padding: .8rem; gap: .95rem; font-weight: 400; background: transparent; }
  .group-icon { display: grid; place-items: center; border-radius: 14px; width: 42px; height: 42px; background: var(--surface-container); color: var(--on-surface-variant); flex-shrink: 0; }
  .fresh .group-icon { background: var(--primary-container); color: var(--on-primary-container); }
  .group-text { min-width: 0; flex: 1; display: grid; gap: .32rem; }
  .group-text > * { min-width: 0; }
  .group-name small, .badge { flex-shrink: 0; }
  .group-name strong, .preview { text-overflow: ellipsis; overflow: hidden; white-space: nowrap; }
  .group-name strong { font-size: 1rem; font-weight: 650; }
  .badge { font-size: .73rem; padding: .08rem .45rem; border-radius: 12px; background: var(--primary); color: var(--on-primary); font-weight: 600; }
  .group-meta, .preview { color: var(--on-surface-variant); }
  .group-meta { font-size: .78rem; }
  .group-meta time { margin-left: 0; font-size: inherit; }
  .inbox, .group-open, .list, .mute-row button { scroll-margin-top: 5rem; }
  @container (max-width: 620px) {
    header { gap: .65rem; }
    .filters { padding-block: .8rem; }
    .sources { padding: .65rem; }
    .group { gap: .25rem; flex-wrap: wrap; }
    .group-open { flex-basis: 100%; padding-inline: .4rem; gap: .35rem; }
    .group-icon { display: none; }
    .group-meta { gap: .4rem; }
    .group-name { gap: .35rem; }
    .group-tools form { flex-basis: 100%; }
    .group-tools .mark, .group > .mark { margin-inline-start: .25rem; }
    .thread-bar .mark { margin-inline-start: auto; }
    .thread-bar h3 { order: 1; flex-basis: 100%; }
  }
  .source { display: inline-flex; align-items: center; gap: .3rem; font-size: .85rem; }
  .source:hover { text-decoration: underline; }
  blockquote { border-inline-start: 3px solid var(--primary); padding: .55rem .85rem; background: var(--surface-container); border-radius: 0 12px 12px 0; }
  .body { font-size: 1rem; line-height: 1.8; margin: .8rem 0 1rem; white-space: pre-wrap; }
  .pictures img { max-width: min(100%, 220px); max-height: 230px; border-radius: 12px; object-fit: contain; }
  .reply, .mute, article > details:last-child { margin-top: 1rem; border-top: 1px solid var(--outline-variant); padding-top: 1rem; }
  .reply textarea { width: 100%; resize: vertical; line-height: 1.65; margin-bottom: .5rem; background: var(--surface); }
  .mute-row { padding: .8rem 1rem; margin-bottom: .7rem; }
  nav { justify-content: center; margin-top: .8rem; }
  /* Let the last row and pager scroll above the floating controls. */
  @media (max-width: 767px) {
    :global(body:has(#shirine-mascot[aria-hidden="false"])) .inbox {
      padding-block-end: calc(9rem + env(safe-area-inset-bottom, 0px));
    }
  }
  @container (max-width: 775px) {
    .columns { display: block; }
    .columns:not(.opened) article, .opened .list, nav.opened { display: none; }
    .feed { max-height: none; }
    .back { display: inline-flex; margin-bottom: .6rem; }
    button, select, input[type="search"] { min-height: 44px; }
    .list { padding: .5rem; }
    .row time { max-width: 8rem; }
    .row-action { padding-right: .35rem; }
    .row .line { gap: .25rem; }
    .reply .actions { gap: .25rem; }
    .reply { scroll-margin-bottom: 10rem; }
    article { padding-bottom: 2rem; }
    .reply button { padding-inline: .5rem; }
    textarea, input[type="search"] { font-size: 16px; }
  }
</style>
