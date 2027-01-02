<script lang="ts">
  import QuickFind from "./QuickFind.svelte";
  import { selectionMotion } from "@utils/selection-motion";
  import { workspaceText } from "@i18n/workspace";
  import { getAdminText } from "@i18n/adminI18n";
  import { editionEntryText } from "@i18n/editionEntry";
  import { adminTabs, type AdminTab } from "./admin-tabs";

  let { currentTab, manager, editor, adminLang, unreadComments, navigate, openHit, select }: {
    openHit:(hit:{kind:string;id:number;title:string;target:string})=>void;
    currentTab: AdminTab;
    manager: boolean;
    editor: boolean;
    adminLang: string;
    unreadComments: number;
    navigate: (event: MouseEvent) => void;
    select: (tab: AdminTab) => void;
  } = $props();

  const at = $derived(getAdminText(adminLang));
  const levels = $derived(workspaceText(adminLang));
  const reviewCount = $derived(at.inbox.unread + " · " + unreadComments);
</script>

<aside use:selectionMotion={currentTab} class="admin-navigation w-full md:w-64 border-r border-[var(--outline-variant)]/20 bg-[var(--surface-container-lowest)] p-4 md:pb-20 flex md:flex-col gap-1 overflow-x-auto shrink-0 md:h-full md:overflow-y-auto relative z-20 pointer-events-auto">
  <QuickFind lang={adminLang} {manager} {editor} {select} open={openHit}/>
  {#each adminTabs as tab (tab.key)}
    {@const key = tab.key}
    {#if manager || (!tab.management && (key!=="editions" || editor))}
      {#if tab.key === "ai"}
        <a data-no-swup onclick={navigate} href={`/admin/ai/?lang=${adminLang}`} class="m3-state-layer flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm font-medium whitespace-nowrap text-[var(--on-surface-variant)]">
          <svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linejoin="round" aria-hidden="true">
            <rect x="3" y="3" width="18" height="18" rx="5"/><path d="m6.5 9 3 3-3 3M12 15h5M14 8h4m-2-2v4"/>
          </svg>
          <span>{levels.ai}</span>
        </a>
      {:else}
        {@const reviews = tab.key === "comments" && unreadComments > 0}
        <button type="button" class="m3-state-layer flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm font-medium text-left whitespace-nowrap {currentTab === tab.key ? 'bg-primary text-on-primary shadow-sm' : 'hover:bg-[var(--surface-container)] text-[var(--on-surface-variant)]'}"
          aria-current={currentTab === tab.key ? "page" : undefined}
          title={reviews ? reviewCount : undefined} aria-describedby={reviews ? "sidebar-review-count" : undefined}
          onclick={() => { if (key !== "ai") select(key); }}>
          <svg class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
            {#each tab.paths as d}<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" {d} />{/each}
          </svg>
          <span>{tab.key === "comments" ? at.inbox.title : tab.key==="editions" ? editionEntryText(adminLang).workspace : at[tab.key]}</span>
          {#if reviews}
            <span aria-hidden="true" class="review-count">{unreadComments > 99 ? "99+" : unreadComments}</span>
            <span hidden id="sidebar-review-count">{reviewCount}</span>
          {/if}
        </button>
      {/if}
    {/if}
  {/each}
</aside>

<style>
  .review-count {
    margin-inline-start: auto;
    padding-inline: .35rem;
    min-width: 1.25rem;
    line-height: 1.25rem;
    font-size: .75rem;
    font-weight: 650;
    text-align: center;
    border-radius: 1rem;
    background: var(--error-container);
    color: var(--on-error-container);
  }
  @media (pointer: coarse), (max-width: 767px) {
    aside > :is(button, a) { min-height: 44px; min-width: 44px; }
  }
  @media (max-width: 767px) {
    .admin-navigation { padding: .45rem .75rem; scroll-padding-inline: .75rem; }
    .admin-navigation > :is(button,a) { flex: 0 0 auto; gap: .4rem; padding-inline: .85rem; }
  }
</style>
