<script module lang="ts">
  import { adminPanel, type PendingDialog } from "@utils/admin-panel.svelte";
  const taxPanel = adminPanel("TaxonomyManager", () => import("./TaxonomyManager.svelte"));
</script>

<script lang="ts">
  import type { Snippet } from "svelte";
  import type { WritingPage } from "../../../../shared/writing";
  import { commentTotal, dayDate, type WritingKind } from "../../../../shared/writing-calendar";
  import { contentTags } from "../../../../shared/content-tags";
  import { audioCaptions, publicExcerpt } from "../../../../shared/content-excerpt";
  import { workspaceText } from "@i18n/workspace";
  import { getAdminText } from "@i18n/adminI18n";
  import { getUserMenuText } from "@i18n/userMenu";
  import { getContentText } from "@i18n/adminContent";
  import { getPermissionText } from "@i18n/permission";
  import { getDiscussionText } from "@i18n/discussion";
  import { filterWriting, type WritingRow } from "@utils/admin-writing-list";
  import type { WritingIndex } from "@utils/writing-index.svelte";
  import type { Taxonomy, TaxonomyPlan } from "@utils/post-taxonomy";
  import AdminProgress from "./AdminProgress.svelte";

  let {
    index, tab, adminLang, editor, manager, locked, errorMsg, successMsg, showMessage,
    tagBusy = $bindable(), tagManagerModalOpen = $bindable(), open, openImport,
    openComments, remove, top, listPager, pendingDialog,
  }: {
    index: WritingIndex; tab: WritingKind; adminLang: string;
    editor: boolean; manager: boolean; locked: boolean;
    errorMsg: string; successMsg: string; tagBusy: boolean; tagManagerModalOpen: boolean;
    showMessage: (message: string, isError?: boolean) => void;
    open: (page: WritingPage, review?: boolean) => void;
    openImport: () => void;
    openComments: (target: string, title: string) => void;
    remove: (tab: WritingKind, id: number) => void;
    top: () => void;
    listPager: Snippet<[number, number, (next: number) => void]>;
    pendingDialog: PendingDialog;
  } = $props();

  const at = $derived(getAdminText(adminLang));
  const copy = $derived(getContentText(adminLang));
  const accessText = $derived(getPermissionText(adminLang));
  const commentsText = $derived(getDiscussionText(adminLang));
  const levels = $derived(workspaceText(adminLang));
  const dateLocale = $derived(adminLang.replace("_", "-"));
  const isPost = $derived(tab === "posts");
  const listBusy = $derived(index.busy);
  const listFailed = $derived(index.failed);
  const rowsLocked = $derived(locked || tagBusy || listBusy || listFailed || index.ready !== tab);
  const query = $derived(isPost ? index.post : index.moment);
  const items = $derived(isPost ? index.posts : index.moments);
  const labels = $derived(isPost ? index.postLabels : index.momentLabels);
  const searchLabel = $derived(isPost ? at.overviewPanel.search : at.overviewPanel.momentSearch);
  const filtersSet = $derived(!!(query.day || query.search || query.status !== "all" ||
    query.category !== "" || query.tag !== "" || query.order));
  const dateField = $derived(query.day
    ? query.day.measure === "updated" ? "updatedAt" : "publishedAt"
    : query.order === "createdAt" || query.order === "updatedAt" ? query.order : "publishedAt");

  const listSize = 30;
  const matching = $derived(filterWriting<WritingRow>(items, query));
  const pages = $derived(Math.max(1, Math.ceil(matching.length / listSize)));
  const page = $derived(Math.min(query.page, pages));
  const visible = $derived(matching.slice((page - 1) * listSize, page * listSize));
  let taxonomy = $state<Taxonomy>("tag");

  function closeTagManager() {
    if (!tagBusy) tagManagerModalOpen = false;
  }

  function focusTaxonomy(name: string | false, kind: Taxonomy) {
    if (tagBusy) return;
    closeTagManager();
    index.reset(tab, { [kind]: name });
    top();
  }

  function appliedTaxonomy(plan: TaxonomyPlan) {
    if (isPost && plan.kind === "tag") {
      index.customTags = contentTags(index.customTags.map(tag => tag === plan.from ? plan.to : tag));
    }
    if (query[plan.kind] === (plan.from || false)) query[plan.kind] = plan.to;
    query.page = 1;
  }
</script>

{#snippet listFeedback(tab: "posts" | "moments")}
  {#if listFailed}
    <div class="flex w-full flex-wrap items-center gap-2 text-sm">
      <span role="alert" class="text-error">{at.overviewPanel.listFailed}</span>
      <button type="button" class="content-filter m3-state-layer" onclick={() => index.load(tab)}>
        {getUserMenuText(adminLang).retry}
      </button>
    </div>
  {:else if listBusy}
    <AdminProgress compact label={at.opening.section.replace("{section}", at[tab])}/>
  {/if}
{/snippet}

<div class="flex flex-wrap gap-3 items-center justify-between mb-4">
  <div>
    <h1 class="text-2xl font-bold">{at[tab]}</h1>
    <p class="text-xs text-[var(--on-surface-variant)] mt-1">{isPost ? at.overviewPanel.postHint : copy.momentHint}</p>
  </div>
  {#if editor}
    <div class="flex flex-wrap items-center gap-3">
      <button
        disabled={rowsLocked} onclick={() => (tagManagerModalOpen = true)}
        class="px-4 py-2.5 rounded-full border border-[var(--outline-variant)]/40 hover:bg-[var(--surface-container)] text-xs font-semibold flex items-center gap-1.5 transition-all"
      >
        <svg class="w-4 h-4 text-primary" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A1.994 1.994 0 013 12V7a4 4 0 014-4z"/></svg>
        <span>{at.composer.taxTitle} ({labels.tag.length + labels.category.length})</span>
      </button>
      {#if isPost}
        <button type="button" class="m3-state-layer content-filter inline-flex items-center gap-2 font-semibold"
          aria-haspopup="dialog" disabled={rowsLocked} onclick={openImport}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round">
            <path d="M5 16v3a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3M12 3v12m-5-5 5 5 5-5"/>
          </svg>
          {at.composer.importMarkdown}
        </button>
      {/if}
      <button
        disabled={locked} onclick={() => open({ kind: isPost ? "post" : "moment", id: 0 })}
        class="px-5 py-2.5 rounded-full bg-primary text-on-primary text-sm font-semibold shadow hover:brightness-105 flex items-center gap-2"
      >
        <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4"/></svg>
        <span>{isPost ? at.composer.post : at.composer.newMoment}</span>
      </button>
    </div>
  {/if}
</div>

<div class="flex items-center flex-wrap gap-3 mb-4">
  <input type="search" bind:value={query.search} oninput={() => query.page = 1}
    class="w-full sm:max-w-sm rounded-xl bg-[var(--surface-container-low)] text-sm px-4 py-3 border border-[var(--outline-variant)]/40"
    aria-label={searchLabel} placeholder={searchLabel} />
  <select class="content-filter" bind:value={query.status} aria-label={isPost ? at.composer.status : at.overviewPanel.allMoments} onchange={() => query.page = 1}>
    <option value="all">{isPost ? at.overviewPanel.allPosts : at.overviewPanel.allMoments}</option>
    {#if isPost && editor}
      <option value="changed">{at.composer.changed}</option>
      <option value="review">{at.overviewPanel.reviewTitle} · {index.posts.filter(p => p.reviewState).length}</option>
      {#if manager}<option value="assigned">{at.overviewPanel.reviewTasks.assigned} · {index.posts.filter(p=>p.reviewTask==="assigned").length}</option>{/if}
      <option value="returned">{at.overviewPanel.reviewTasks.returned} · {index.posts.filter(p=>p.reviewTask==="returned").length}</option>
      <option value="submitted">{at.overviewPanel.reviewTasks.submitted} · {index.posts.filter(p=>p.reviewMine).length}</option>
    {/if}
    <option value="draft">{at.draft}</option><option value="published">{at.inbox.published}</option>
    <option value="pinned">{at.inbox.pinned}</option>
    {#if isPost}<option value="restricted">{at.overviewPanel.restricted}</option>{/if}
  </select>
  <select class="content-filter" bind:value={query.category} aria-label={at.composer.category} onchange={() => query.page = 1}>
    <option value="">{at.overviewPanel.allCategories}</option>
    {#if labels.missing.category || query.category===false}<option value={false}>{at.composer.unclassified} · {labels.missing.category}</option>{/if}
    {#each labels.category as item}<option value={item.name}>{item.name} · {item.count}</option>{/each}
  </select>
  <select class="content-filter" bind:value={query.tag} aria-label={at.composer.tags} onchange={() => query.page = 1}>
    <option value="">{at.overviewPanel.allTags}</option>
    {#if labels.missing.tag || query.tag===false}<option value={false}>{at.composer.untagged} · {labels.missing.tag}</option>{/if}
    {#each labels.tag as item}<option value={item.name}>{item.name} · {item.count}</option>{/each}
  </select>
  <select class="content-filter" bind:value={query.order} aria-label={at.library.order} onchange={() => query.page = 1}>
    <option value="">{at.overviewPanel.default}</option>
    <option value="updatedAt">{at.overviewPanel.updated}</option>
    <option value="publishedAt">{at.overviewPanel.recentPublish}</option>
    <option value="createdAt">{at.overviewPanel.published}</option>
    <option value="comments">{at.overviewPanel.mostComments}</option>
  </select>
  {#if query.day}
    <button type="button" class="content-filter m3-state-layer" data-day-filter title={at.overviewPanel.reset}
      onclick={() => { query.day = null; query.page = 1; }}>
      {dayDate(query.day.day).toLocaleDateString(dateLocale, {timeZone:"UTC"})} · {query.day.measure === "updated" ? at.overviewPanel.oldEdit : at.overviewPanel.firstRelease} ×
    </button>
  {/if}
  {#if filtersSet}<button type="button" class="content-filter m3-state-layer" onclick={() => index.reset(tab)}>{at.overviewPanel.reset}</button>{/if}
  {#if !tagManagerModalOpen}{@render listFeedback(tab)}{/if}
  {#if !listBusy && !listFailed}
    <span role="status" class="text-xs text-[var(--on-surface-variant)]">{(isPost ? copy.count : at.composer.momentCount).replace("{n}", String(matching.length))}</span>
  {/if}
</div>

{#if isPost}
  <div class="bg-[var(--surface)] border border-[var(--outline-variant)]/30 rounded-2xl overflow-x-auto shadow-sm">
    <table class="admin-record-table w-full min-w-[44rem] text-left text-sm" aria-busy={listBusy}>
      <thead class="bg-[var(--surface-container-low)] border-b border-[var(--outline-variant)]/20 text-xs text-[var(--on-surface-variant)] uppercase">
        <tr>
          <th class="px-6 py-3.5">{copy.title}</th>
          <th class="px-4 py-3.5">{at.composer.category} / {at.composer.tags}</th>
          <th class="px-4 py-3.5">{copy.access}</th>
          <th class="px-4 py-3.5">{dateField === "updatedAt" ? at.overviewPanel.updated : dateField === "createdAt" ? at.overviewPanel.published : copy.date}</th>
          <th class="px-6 py-3.5 text-right">{at.actions}</th>
        </tr>
      </thead>
      <tbody class="divide-y divide-[var(--outline-variant)]/10">
        {#each visible.filter(row => row.kind === "post") as post (post.id)}
          <tr class="hover:bg-[var(--surface-container-lowest)] transition-colors">
            <td class="px-6 py-4">
              <div class="font-semibold text-[var(--on-surface)] flex items-center gap-2">
                {#if post.pinned}<span class="text-[10px] px-1.5 py-0.5 rounded bg-primary/10 text-primary">{at.inbox.pinned}</span>{/if}
                {#if post.draft}<span class="text-[10px] px-1.5 py-0.5 rounded bg-[var(--surface-container)]">{at.draft}</span>{/if}
                {#if editor && post.reviewState}
                  <button type="button" disabled={rowsLocked} data-open-post-review={post.id}
                    class="m3-state-layer shrink-0 text-xs rounded-full bg-[var(--primary-container)] text-[var(--on-primary-container)] px-3 py-2"
                    aria-label={at.overviewPanel.reviewTitle+" · "+post.title}
                    onclick={() => open({kind:"post",id:post.id},true)}>
                    {post.reviewTask ? at.overviewPanel.reviewTasks[post.reviewTask] : at.overviewPanel.reviewStatus[post.reviewState]}
                  </button>
                {/if}
                {#if editor && post.unpublishedChanges}<span class="text-[10px] rounded-full bg-[var(--primary-container)] text-[var(--on-primary-container)] px-2 py-1">{at.composer.changed}</span>{/if}
                <span class="break-all">{post.title}</span>
              </div>
              <span class="text-xs text-[var(--on-surface-variant)]">{post.slug}</span>
            </td>
            <td class="px-4 py-4 text-xs">
              {#if post.category?.trim()}
                <button type="button" class="m3-state-layer text-primary bg-primary/10 rounded-full px-3 py-2"
                  onclick={() => focusTaxonomy(post.category.trim(),"category")}>{post.category}</button>
              {:else}
                <button type="button" class="m3-state-layer px-2 py-2 rounded-full text-[var(--on-surface-variant)]"
                  onclick={() => focusTaxonomy(false,"category")}>{at.composer.unclassified}</button>
              {/if}
              {#if post.tags.length}
                <div class="flex flex-wrap mt-1">
                  {#each post.tags as tag (tag)}
                    <button type="button" class="m3-state-layer text-primary rounded-full px-2 py-2"
                      onclick={() => focusTaxonomy(tag,"tag")}>#{tag}</button>
                  {/each}
                </div>
              {/if}
            </td>
            <td class="px-4 py-4 text-xs">
              {#if post.requiresPassword}
                <span class="px-2 py-0.5 rounded bg-[var(--surface-container)] font-medium">{accessText.overlayPasswordRequired}</span>
              {/if}
              {#if post.permissionType === 'login_required'}
                <span class="px-2 py-0.5 rounded bg-amber-500/10 text-amber-500 font-medium">{accessText.loginRequiredBadge}</span>
              {:else if post.permissionType === 'points_required'}
                <span class="px-2 py-0.5 rounded bg-purple-500/10 text-purple-500 font-medium">{accessText.pointsRequiredBadge.replace("{points}", String(post.requiredPoints))}</span>
              {:else if !post.requiresPassword}
                <span class="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-600 font-medium">{copy.open}</span>
              {/if}
            </td>
            <td class="px-4 py-4 text-xs text-[var(--on-surface-variant)]">
              {new Date(post[dateField] || post.createdAt).toLocaleDateString(dateLocale, { timeZone:"Asia/Shanghai" })}
            </td>
            <td class="px-6 py-4 text-right space-x-2">
              <button type="button" class="text-primary hover:underline text-xs font-medium" disabled={rowsLocked}
                title={commentsText.sameContent} onclick={() => openComments("post:" + post.id, post.title)}>{at.overviewPanel.comments} · {commentTotal(post)}</button>
              {#if !editor}
                <a href={`/posts/${(post.slug || String(post.id)).split("/").map(encodeURIComponent).join("/")}/`} target="_blank" rel="noopener" class="text-primary font-medium">{levels.browse}</a>
              {:else}
                <button disabled={rowsLocked} onclick={() => open({ kind: "post", id: post.id })} class="text-primary hover:underline text-xs font-medium disabled:opacity-40">{at.edit}</button>
                {#if manager}
                  <button disabled={rowsLocked} onclick={() => remove("posts", post.id)} class="text-error hover:underline text-xs font-medium disabled:opacity-40">{at.delete}</button>
                {/if}
              {/if}
            </td>
          </tr>
        {/each}
        {#if !matching.length && !listBusy && !listFailed}
          <tr>
            <td colspan="5" class="py-8 text-center text-xs text-[var(--on-surface-variant)]">{filtersSet ? at.overviewPanel.noMatch : copy.emptyPosts}</td>
          </tr>
        {/if}
      </tbody>
    </table>
  </div>
{:else}
  <!-- Moments List -->
  <div class="space-y-4 max-w-2xl" aria-busy={listBusy}>
    {#each visible.filter(row => row.kind === "moment") as moment (moment.id)}
      <div data-moment-id={moment.id} class="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 flex items-start justify-between">
        <div class="flex-1 min-w-0">
          <div class="flex items-center gap-2 mb-2 text-xs flex-wrap">
            <span class="text-base">{moment.mood || "✨"}</span>
            <span class="font-semibold text-[var(--on-surface)]">{new Date(moment[dateField] || moment.createdAt).toLocaleString(dateLocale, {timeZone:"Asia/Shanghai"})}</span>
            {#if moment.location}<span class="text-[var(--on-surface-variant)]">· {moment.location}</span>{/if}
            {#if moment.pinned}<span class="text-[10px] px-1.5 py-0.5 rounded bg-primary/10 text-primary font-bold">{at.inbox.pinned}</span>{/if}
            {#if moment.draft}<span class="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-500 font-bold">{at.draft}</span>{/if}
          </div>
          <p class="text-sm leading-relaxed whitespace-pre-wrap">{audioCaptions(moment.content)}</p>
          {#if moment.category || moment.tags?.length}
            <div class="flex flex-wrap gap-2 mt-2">
              {#if moment.category}
                <button class="m3-state-layer text-xs text-primary bg-primary/10 rounded-full px-3 py-2"
                  onclick={() => focusTaxonomy(moment.category.trim(),"category")}>{moment.category}</button>
              {/if}
              {#each moment.tags as tag (tag)}
                <button class="m3-state-layer text-xs text-primary rounded-full px-2 py-2"
                  onclick={() => focusTaxonomy(tag,"tag")}>#{tag}</button>
              {/each}
            </div>
          {/if}
          {#each moment.videos as video}
            <span class="text-xs text-[var(--primary)] break-all">▷ {video.title || video.id} · {video.provider === "bilibili" ? "Bilibili" : "YouTube"}</span>
          {/each}
          {#if moment.images.length > 0}
            <div class="flex gap-2 mt-3 overflow-x-auto">
              {#each moment.images as img}
                <img loading="lazy" decoding="async" width="48" height="48" src={img.src} alt={img.alt} class="w-12 h-12 rounded-xl object-cover ring-1 ring-primary/20" />
              {/each}
            </div>
          {/if}
        </div>
        <div class="flex flex-wrap gap-2 justify-end ml-2">
          <button type="button" class="text-xs text-primary font-medium hover:underline" disabled={rowsLocked}
            title={commentsText.sameContent} onclick={() => openComments("moment:" + moment.id, publicExcerpt(moment.content.slice(0, 96)))}>{at.overviewPanel.comments} · {commentTotal(moment)}</button>
          {#if editor}
            <button disabled={rowsLocked} onclick={() => open({ kind: "moment", id: moment.id })} class="text-xs text-primary hover:underline font-medium disabled:opacity-40">{at.edit}</button>
          {/if}
          {#if manager}
            <button disabled={rowsLocked} onclick={() => remove("moments", moment.id)} class="text-xs text-error hover:underline font-medium disabled:opacity-40">{at.delete}</button>
          {/if}
        </div>
      </div>
    {/each}
    {#if !matching.length && !listBusy && !listFailed}
      <div class="p-8 text-center text-xs text-[var(--on-surface-variant)] rounded-2xl border border-[var(--outline-variant)]/20 bg-[var(--surface)]">
        {items.length ? at.overviewPanel.noMatch : copy.emptyMoments}
      </div>
    {/if}
  </div>
{/if}

{@render listPager(page, pages, next => query.page = next)}

{#if tagManagerModalOpen && editor}
  {#await taxPanel.open()}
    {@render pendingDialog("panel", at.composer.taxTitle, closeTagManager)}
  {:then { default: TaxonomyManager }}
    <TaxonomyManager {adminLang} taxSource={tab} {items}
      {labels} bind:tagBusy bind:taxonomy
      {rowsLocked} {listBusy} {listFailed} {listFeedback} {errorMsg} {successMsg}
      {showMessage} loadContentList={kind => index.load(kind)} {closeTagManager} {focusTaxonomy} applied={appliedTaxonomy}
      addTag={name => index.customTags = [...index.customTags, name]} />
  {:catch}
    {@render pendingDialog("panel", at.composer.taxTitle, closeTagManager, taxPanel)}
  {/await}
{/if}
