<script lang="ts">
  import { authStore } from "@/stores/auth";
  import { onMount } from "svelte";

  let { authenticated }: { authenticated: boolean } = $props();

  onMount(() => {
    let previousUser = authStore.user?.id;
    let refreshing = false;
    function refresh() {
      if (refreshing) return;
      refreshing = true;
      // Don't keep member-only text on screen while rechecking the session.
      if (authenticated) document.querySelector("[data-member-post]")?.remove();
      window.location.reload();
    }

    // Refresh only on a real login transition, never on initial /auth/me.
    const unsubscribe = authStore.subscribe(() => {
      const currentUser = authStore.user?.id;
      if (!authenticated && !previousUser && currentUser && authStore.authModalOpen) refresh();
      previousUser = currentUser;
    });
    function onRestore(event: PageTransitionEvent) {
      if (event.persisted) refresh();
    }
    window.addEventListener("pageshow", onRestore);
    return () => {
      unsubscribe();
      window.removeEventListener("pageshow", onRestore);
    };
  });
</script>

{#if !authenticated}
  <aside>
    🔒 本文有部分内容仅登录后可见。
    <button type="button" onclick={() => authStore.user ? window.location.reload() : authStore.openAuthModal("login")}>
      {authStore.user ? "刷新查看" : "登录查看"}
    </button>
  </aside>
{/if}

<style>
  aside { padding:1rem; margin-block:1rem; border-radius:16px; background:var(--surface-container); font-size:.9rem }
  button { color:var(--primary); padding:.5rem; min-height:44px }
</style>
