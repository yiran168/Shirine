<script lang="ts">
  import { getCurrentLang } from "@i18n/translation";
  import { getUserMenuText } from "@i18n/userMenu";
  import { showModalDialog } from "@utils/modal-dialog";
  import { authStore } from "../../stores/auth";

  const t = getUserMenuText(getCurrentLang());
  // Only the small host is needed until a reader actually opens a panel.
  const panel = $derived(authStore.authModalOpen ? "auth"
    : authStore.user && authStore.avatarModalOpen ? "avatar"
    : authStore.user && authStore.userDrawerOpen ? "profile" : null);
  const loaders = {
    auth: () => import("./AuthModal.svelte"),
    avatar: () => import("./AvatarModal.svelte"),
    profile: () => import("./UserDrawer.svelte"),
  };
  function close() {
    if (panel === "auth") authStore.closeAuthModal();
    else if (panel === "profile") authStore.closeUserDrawer();
    else authStore.avatarModalOpen = false;
  }
</script>

{#snippet notice(failed: boolean)}
  <dialog use:showModalDialog oncancel={close} aria-label={t.userMenu}
    class="account-modal flex items-center justify-center bg-black/30">
    <div class="flex gap-3 items-center rounded-2xl bg-surface text-on-surface text-sm p-4 shadow-xl">
      <span role={failed ? "alert" : "status"}>{failed ? t.networkError : t.loadingPanel}</span>
      <button type="button" data-dialog-close class="min-h-11 px-3 text-primary" onclick={close}>{t.close}</button>
    </div>
  </dialog>
{/snippet}
{#if panel}
  {#await loaders[panel]()}
    {@render notice(false)}
  {:then module}
    <module.default />
  {:catch}
    {@render notice(true)}
  {/await}
{/if}
