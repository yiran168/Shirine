<script lang="ts">
  import { authStore } from "@/stores/auth";
  import { getCurrentLang } from "@i18n/translation";
  import { getUserMenuText } from "@i18n/userMenu";
  import { canEdit } from "../../../../shared/workspace-access";
  import { readerEditPath, type WritingKind } from "@utils/writing-page";

  let { kind, id }: { kind: WritingKind; id: number } = $props();
  const locale = $derived(getCurrentLang());
  const t = $derived(getUserMenuText(locale));
  const label = $derived(kind === "post" ? t.editPost : t.editMoment);
</script>

{#if canEdit(authStore.user) && Number.isSafeInteger(id) && id > 0}
  <a class="m3-state-layer" data-no-swup data-pagefind-ignore href={readerEditPath({ kind, id }, locale)}
    title={label} aria-label={label}>
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M10 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7M18 3a2.12 2.12 0 0 1 3 3l-10 10-4 1 1-4Z"/>
    </svg>
  </a>
{/if}

<style>
  a {
    display: inline-grid;
    place-items: center;
    min-width: 44px;
    min-height: 44px;
    vertical-align: middle;
    border-radius: var(--shape-corner-full);
    color: var(--on-surface-variant);
  }
  a:hover, a:focus-visible { color: var(--primary); background: var(--surface-container-high); }
</style>
