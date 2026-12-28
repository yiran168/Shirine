<script lang="ts">
  import { getCurrentLang } from "@i18n/current-language";
  import { getUserMenuText } from "@i18n/userMenu";
  import { lazyPanel } from "@utils/lazy-panel";
  import { showModalDialog } from "@utils/modal-dialog";
  import { authStore } from "../../stores/auth";

  const t = getUserMenuText(getCurrentLang());
  // Only the small host is needed until a reader actually opens a panel.
  const panel = $derived(authStore.authModalOpen ? "auth"
    : authStore.user && authStore.avatarModalOpen ? "avatar"
    : authStore.user && authStore.userDrawerOpen ? "profile" : null);
  const recovery = typeof document !== "undefined"
    ? document.querySelector<HTMLElement>("[data-asset-recovery]")?.dataset : undefined;
  let attempt = $state(0);
  function handled(error: unknown) {
    // The user may already have closed the dialog. Only acknowledge this
    // failed import, leaving any unrelated page errors to the global handler.
    document.dispatchEvent(new CustomEvent("shirine:asset-handled", { detail: error }));
  }
  const loaders = {
    auth: lazyPanel("AuthModal", () => import("./AuthModal.svelte"), handled),
    avatar: lazyPanel("AvatarModal", () => import("./AvatarModal.svelte"), handled),
    profile: lazyPanel("UserDrawer", () => import("./UserDrawer.svelte"), handled),
  };
  function close() {
    attempt = 0;
    if (panel === "auth") authStore.closeAuthModal();
    else if (panel === "profile") authStore.closeUserDrawer();
    else authStore.avatarModalOpen = false;
  }
</script>

{#snippet notice(failed: boolean)}
  <dialog use:showModalDialog oncancel={close} aria-label={t.userMenu}
    class="account-modal flex items-center justify-center bg-black/30 p-3">
    <div class="flex max-h-full min-w-0 max-w-sm flex-wrap items-center gap-2 overflow-auto rounded-2xl bg-surface p-4 text-sm text-on-surface shadow-xl">
      {#if failed}
        <span role="alert" class="w-full break-words text-pretty text-[14px] leading-relaxed">
          {attempt && recovery?.message ? recovery.message : t.networkError}
        </span>
      {:else}
        <span role="status">{t.loadingPanel}</span>
      {/if}
      <div class="ml-auto flex flex-wrap items-center justify-end gap-1 text-[14px]">
        <button type="button" data-dialog-close class="m3-state-layer min-h-[44px] min-w-[44px] rounded-full px-3 text-primary" onclick={close}>{t.close}</button>
        {#if failed}
          {#if attempt && recovery?.reload}
            <button type="button" class="m3-state-layer min-h-[44px] min-w-[44px] rounded-full px-3 text-primary"
              onclick={() => location.reload()}>{recovery.reload}</button>
          {/if}
          <button type="button" data-asset-retry class="m3-state-layer min-h-[44px] min-w-[44px] rounded-full bg-primary px-4 text-on-primary"
            onclick={() => attempt++}>{t.retryPanel}</button>
        {/if}
      </div>
    </div>
  </dialog>
{/snippet}
{#if panel}
  {#key attempt}
    {#await loaders[panel]()}
      {@render notice(false)}
    {:then module}
      <module.default />
    {:catch}
      {@render notice(true)}
    {/await}
  {/key}
{/if}
