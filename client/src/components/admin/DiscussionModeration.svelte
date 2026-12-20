<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import Icon from "@components/atoms/display/Icon.svelte";
  import TurnstileGate from "@components/auth/TurnstileGate.svelte";
  import { getAdminText } from "@i18n/adminI18n";
  import { getDiscussionText } from "@i18n/discussion";
  import { commentLink } from "../../../../shared/discussion";
  import { request } from "@/services/api";
  import { authStore } from "@/stores/auth";
  import DiscussionPolicy from "./DiscussionPolicy.svelte";
  import WritingAssistant from "./WritingAssistant.svelte";

  type Policy = "public" | "login_required" | "off";
  type Mode = "direct" | "guests" | "all";
  type View = "all" | "published" | "pending" | "unanswered" | "answered" | "handled" | "pinned" | "deleted" | "muted";
  type Action = "approve" | "reject" | "handled" | "reopen" | "remove";
  type Kind = "post" | "moment" | "album";
  type Muted = { userId: number; name: string; mutedUntil: number };
  type Stats = Record<"pending" | "published" | "unanswered" | "pinned" | "muted", number> & { mode: Mode };
  interface Row {
    id: number; name: string; title: string; target: string; createdAt: number;
    slug: string | null; userId: number | null; role: string; mutedUntil: number | null;
    content: string; images: string[]; replyTo: string | null; parentText: string | null;
    deleted: boolean; parentDeleted: boolean; pinned: boolean; pending: boolean; handled: boolean;
    answered: boolean; likes: number; policy: Policy;
  }

  let { lang, manager, editor, sourceFilter = $bindable(), initial = "published", drafts = $bindable({}), sending = $bindable(false), onpending }: {
    lang: string; initial?: View; drafts?: Record<number,string>; sending?: boolean;
    manager: boolean; editor: boolean;
    sourceFilter?: { target: string; title: string };
    onpending: (total: number) => void;
  } = $props();
  const labels = $derived(getDiscussionText(lang));
  const tr = $derived(getAdminText(lang).inbox);
  const mainViews = $derived((["published", "unanswered", "pending", "pinned", "muted"] as const).filter(view => manager || view !== "muted"));
  const extraViews = ["all", "answered", "handled", "deleted"] as const;
  const base = "/discussions/moderation";
  let stats = $state<Stats>();
  let view = $state<View>(untrack(() => initial));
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
  let ready = $state(false);
  let token = $state("");
  let reset = $state(0);
  let verificationRevision = $state(0);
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
  const source = (row: Row) => tr[row.target.split(":")[0] as Kind];
  const date = (stamp: number) => new Date(stamp * 1000).toLocaleString(lang.replace("_", "-"), {
    year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
  });
  async function narrow(row?: Row) {
    if (busy) return;
    sourceFilter = row ? { target: row.target, title: row.title || row.target } : undefined;
    query = search = "";
    kind = "all";
    await load(1);
  }

  async function load(next = page, keep = false, result = "") {
    const retained = keep ? current : undefined;
    loading = true;
    error = "";
    notice = result;
    chosen = [];
    const queryString = new URLSearchParams({ view, kind, q: search, page: String(next) });
    if (sourceFilter) queryString.set("target", sourceFilter.target);
    const [counts, response] = await Promise.all([
      request(base + "/summary"),
      view === "muted" ? request<Muted[]>(base + "/mutes?page=" + next) : request<Row[]>(base + "?" + queryString),
    ]);
    if (counts.success) {
      stats = counts.summary;
      onpending(counts.summary.pending);
    }
    if (!response.success || !counts.success) error = response.error || counts.error || tr.failed;
    const data = response.success ? response.data ?? [] : [];
    if (!data.length && next > 1 && response.success) return load(next - 1, false, result);
    page = next;
    hasMore = !!response.hasMore;
    rows = view === "muted" ? [] : data as Row[];
    mutes = view === "muted" ? data as Muted[] : [];
    const exists = rows.some(row => row.id === retained);
    current = exists ? retained : rows[0]?.id;
    if (!exists) {
      opened = false;
      if (feed) feed.scrollTop = 0;
    }
    loading = false;
  }

  async function filter(to: View, group = kind) {
    if (busy) return;
    search = query.trim();
    if (kind !== group || to === "muted") sourceFilter = undefined;
    kind = group;
    view = to;
    await load(1);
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
        if (res.code === "VERIFICATION_REQUIRED") verificationRevision++;
        error = res.error || tr.failed;
        return;
      }
      await load(page, true, res.skipped ? `${tr.skipped} · ${res.skipped}` : success);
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
  async function review(el: HTMLSelectElement) {
    const mode = el.value;
    if (stats) el.value = stats.mode;
    await act(base + "/settings", { mode });
  }
  async function reply(row: Row) {
    const content = drafts[row.id]?.trim();
    if (!ready || !content || content.length > 2000 || busy || row.deleted || row.pending || !authStore.user) return;
    const previousVerification = verificationRevision;
    const accepted = await act("/discussions/" + encodeURIComponent(row.target), {
      parentId: row.id, content, images: [], turnstileToken: token || undefined, expectedAuthor: authStore.user.id,
    }, "POST", tr.sent);
    if (verificationRevision === previousVerification) reset++;
    if (accepted) delete drafts[row.id];
  }
  onMount(() => { void load(); });
</script>

<section class="inbox" aria-busy={busy}>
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

  <div class="filters">
    {#each mainViews as item}
      <button type="button" class="m3-state-layer" aria-pressed={view === item} disabled={busy} onclick={() => filter(item)}>
        {tr[item]}<b>{stats?.[item] ?? "–"}</b>
      </button>
    {/each}
    <select aria-label={tr.title} value={view} disabled={busy} onchange={e => filter(e.currentTarget.value as View)}>
      {#each [...extraViews, ...mainViews] as item}<option value={item}>{tr[item]}</option>{/each}
    </select>
    <button type="button" class="m3-state-layer refresh" disabled={busy} aria-label={tr.refresh} title={tr.refresh}
      onclick={() => load(page, true)}><Icon icon="material-symbols:refresh-rounded" width="20"/></button>
  </div>
  {#if error}<p role="alert">{error}</p>{:else if busy}<p role="status">{tr.loading}</p>
  {:else if notice}<p role="status">{notice}</p>{/if}
  {#if view === "muted"}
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
        <form onsubmit={e => { e.preventDefault(); void filter(view); }}>
          <select aria-label={tr.kind} value={kind} disabled={busy} onchange={e => filter(view, e.currentTarget.value)}>
            <option value="all">{tr.kinds}</option><option value="post">{tr.post}</option>
            <option value="moment">{tr.moment}</option><option value="album">{tr.album}</option>
          </select>
          <input type="search" bind:value={query} maxlength="100" placeholder={tr.placeholder} aria-label={tr.placeholder}
            oninput={e => { if (search && !e.currentTarget.value) { query = ""; void filter(view); } }} disabled={busy}/>
          <button type="submit" class="m3-state-layer" aria-label={tr.search} disabled={busy}><Icon icon="material-symbols:search-rounded" width="20"/></button>
        </form>
        {#if sourceFilter}
          <button class="source-filter m3-state-layer" type="button" aria-label={labels.clearThread} title={labels.clearThread}
            disabled={busy} onclick={() => narrow()}>
            <span>{labels.source} · {sourceFilter.title}</span><Icon icon="material-symbols:close-rounded" width="17"/>
          </button>
        {/if}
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
                  {#if row.pinned}<Icon icon="material-symbols:keep-rounded" width="15"/>{/if}
                  {#if !row.pending && drafts[row.id]?.trim()}<em>{tr.unsent}</em>{/if}
                  <time>{date(row.createdAt)}</time>
                </span>
                <span class="excerpt">{row.content || (row.images.length ? tr.images : "—")}</span>
                <span class="line meta"><span>{source(row)} · {row.title || row.target}</span>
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
            <button type="button" class="back m3-state-layer" onclick={() => {
              opened = false; tick().then(() => list?.scrollIntoView({ block: "nearest" }));
            }}><Icon icon="material-symbols:arrow-back-rounded" width="18"/>{tr.back}</button>
            <div class="line author">
              <strong>{row.deleted ? tr.deleted : row.name || tr.guest}</strong>
              {#if staff(row)}<em>{tr.staff}</em>{/if}
              <small>#{row.id}</small><time>{date(row.createdAt)}</time>
            </div>
            <a class="source" href={commentLink(row)} target="_blank" rel="noopener noreferrer" title={tr.original}>
              {source(row)} · {row.title || row.target} <Icon icon="material-symbols:open-in-new-rounded" width="15"/>
            </a>
            {#if !sourceFilter}
              <button type="button" class="narrow m3-state-layer" disabled={busy} onclick={() => narrow(row)}>{labels.sameThread}</button>
            {/if}
            {#if row.parentDeleted}
              <blockquote>{labels.deleted}</blockquote>
            {:else if row.replyTo != null}
              <blockquote>{tr.replyTo} @{row.replyTo || tr.guest} {row.parentText || ""}</blockquote>
            {/if}
            {#if !row.deleted}
              <p class="body">{row.content}</p>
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
                    <button type="button" class="primary m3-state-layer" disabled={busy || !ready || !drafts[row.id]?.trim() || drafts[row.id].length > 2000}
                      onclick={() => reply(row)}><Icon icon="material-symbols:send-rounded" width="17"/>{tr.send}</button>
                  </div>
                  <TurnstileGate scope="comment" {lang} bind:token bind:ready resetKey={reset} refreshKey={verificationRevision}/>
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
      <button type="button" class="m3-state-layer" disabled={busy || page === 1} onclick={() => load(page - 1)}>{tr.previous}</button>
      <span>{page}</span>
      <button type="button" class="m3-state-layer" disabled={busy || !hasMore} onclick={() => load(page + 1)}>{tr.next}</button>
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
  .filters button { border-radius: 22px; }
  .filters button[aria-pressed="true"], .active { background: var(--primary-container); color: var(--on-primary-container); }
  .filters b { font-size: .78rem; min-width: 1.36rem; padding: .1rem .25rem; background: color-mix(in srgb,currentColor 9%,transparent); border-radius: 12px; }
  .refresh { margin-inline-start: auto; }
  .danger, [role="alert"] { color: var(--error); }
  [role="status"] { color: var(--primary); }
  [role] { margin-bottom: .7rem; }
  .columns { display: grid; grid-template-columns: minmax(315px, .9fr) minmax(360px, 1.25fr); gap: 1rem; align-items: start; }
  .list, article, .mute-row { min-width: 0; border-radius: 22px; border: 1px solid var(--outline-variant); background: var(--surface-container-low); }
  .list { padding: .8rem; }
  .feed { max-height: max(24rem, calc(100dvh - 24rem)); overflow: auto; scrollbar-width: thin; }
  form input { flex: 1; min-width: 0; }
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
  .source-filter { width: 100%; min-width: 0; display: flex; align-items: center; justify-content: space-between; gap: .5rem; margin-bottom: .4rem; }
  .source-filter span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .meta small { flex-shrink: 0; color: var(--on-surface-variant); }
  .narrow { font-size: .8rem; color: var(--primary); margin-block: .3rem; }
  .source { display: inline-flex; align-items: center; gap: .3rem; font-size: .85rem; }
  .source:hover { text-decoration: underline; }
  blockquote { border-inline-start: 3px solid var(--primary); padding: .55rem .85rem; background: var(--surface-container); border-radius: 0 12px 12px 0; }
  .body { font-size: 1rem; line-height: 1.8; margin: .8rem 0 1rem; white-space: pre-wrap; }
  .pictures img { max-width: min(100%, 220px); max-height: 230px; border-radius: 12px; object-fit: contain; }
  .reply, .mute, article > details:last-child { margin-top: 1rem; border-top: 1px solid var(--outline-variant); padding-top: 1rem; }
  .reply textarea { width: 100%; resize: vertical; line-height: 1.65; margin-bottom: .5rem; background: var(--surface); }
  .mute-row { padding: .8rem 1rem; margin-bottom: .7rem; }
  nav { justify-content: center; margin-top: .8rem; }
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
