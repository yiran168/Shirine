<script lang="ts">
  import { authStore } from "@/stores/auth";
  import { keepTappable } from "@utils/mascot-avoidance";
  import { onMount } from "svelte";

  let { authenticated }: { authenticated: boolean } = $props();

  onMount(() => {
    let previousUser = authStore.user?.id;
    let refreshing = false;
    // Refresh only on a real login transition, never on initial /auth/me.
    const unsubscribe = authStore.subscribe(() => {
      const currentUser = authStore.user?.id;
      if (!refreshing && !authenticated && !previousUser && currentUser && authStore.authModalOpen) {
        refreshing = true;
        window.location.reload();
      }
      previousUser = currentUser;
    });
    return () => { unsubscribe(); };
  });
</script>

{#if !authenticated}
  <aside use:keepTappable>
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
