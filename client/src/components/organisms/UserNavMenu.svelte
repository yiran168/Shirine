<script lang="ts">
  import { canEdit } from "../../../../shared/workspace-access";
  import { readerEditPath } from "@utils/writing-page";
  import { getCurrentLang } from "@i18n/current-language";
  import { onMount } from "svelte";
  import { menuFade } from "@utils/motion";
  import { navigationMenu } from "@utils/navigation-menu";
  import { authStore } from "../../stores/auth";
  import { configApi } from "../../services/api";
  import { readingText } from "@i18n/reading";
  import { getUserMenuText, pointUnit } from "../../i18n/userMenu";

  let menuOpen = $state(false);
  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  let checkinToast = $state<{ show: boolean; msg: string }>({ show: false, msg: "" });
  let currentLang = $state(getCurrentLang());

  onMount(() => {
    if (typeof window !== "undefined") {
      currentLang = getCurrentLang();
      const onLangChange = (e: Event) => {
        const detail = (e as CustomEvent).detail;
        if (detail?.lang) {
          currentLang = detail.lang;
        }
      };
      window.addEventListener("shirine-lang-change", onLangChange);
      return () => {
        clearTimeout(toastTimer);
        window.removeEventListener("shirine-lang-change", onLangChange);
      };
    }
  });

  const t = $derived(getUserMenuText(currentLang));

  // Determine user identity
  // 1: guest (not logged in), 2: normal user, 3: admin
  const isGuest = $derived(!authStore.user);
  const isAdmin = $derived(authStore.user && (authStore.user.role === "superadmin" || authStore.user.role === "admin"));
  const isNormalUser = $derived(authStore.user && authStore.user.role !== "superadmin" && authStore.user.role !== "admin");

  $effect(() => {
    if (!authStore.user?.id) return;
    const refresh = () => { if (!document.hidden) {void authStore.refreshReplies();void authStore.refreshUpdates();} };
    const timer = setTimeout(refresh, 250);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("pageshow", refresh);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("pageshow", refresh);
    };
  });
  function toggleMenu() {
    menuOpen = !menuOpen;
    if (menuOpen && !isGuest) { void authStore.refreshReplies();void authStore.refreshUpdates(); }
  }

  // A tab can stay open while the owner changes registration settings.
  // Keep the initial render free of extra requests and discard stale replies.
  $effect(() => {
    if (!menuOpen || !isGuest) return;
    let current = true;
    void configApi.getSystem().then(result => {
      if (current && result.success) {
        const config = result.data || result.config;
        if (typeof config?.registrationEnabled === "boolean") authStore.registrationEnabled = config.registrationEnabled;
      }
    });
    return () => { current = false; };
  });

  function dismissForDialog() {
    document.querySelector<HTMLButtonElement>("#shirine-user-nav-container > button")?.focus({ preventScroll: true });
    menuOpen = false;
  }

  function openProfile() {
    dismissForDialog();
    authStore.openUserDrawer();
  }

  function handleLogin() {
    dismissForDialog();
    authStore.openAuthModal("login");
  }

  function handleRegister() {
    dismissForDialog();
    authStore.openAuthModal("register");
  }

  function handleChangeAvatar() {
    dismissForDialog();
    authStore.avatarModalOpen = true;
  }

  async function handleCheckin() {
    const user = authStore.user;
    try {
      const reward = await authStore.checkIn();
      if (reward === null || user !== authStore.user) return;
      showToast(reward === "already" ? t.checkedInToday : t.checkinSuccess.replace("{points}", String(reward)));
    } catch {
      if (user === authStore.user) showToast(t.checkinFailed);
    }
  }

  function showToast(msg: string) {
    checkinToast = { show: true, msg };
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      checkinToast = { show: false, msg: "" };
    }, 3500);
  }

  async function handleLogout() {
    menuOpen = false;
    try {
      await authStore.logout();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.signOutFailed);
    }
  }
</script>

<div use:navigationMenu={() => { menuOpen = false; }} id="shirine-user-nav-container" class="relative inline-flex items-center select-none shrink-0">
  <!-- Avatar Button -->
  <button
    type="button"
    onclick={toggleMenu}
    class="relative w-11 h-11 rounded-full overflow-hidden flex items-center justify-center border border-[var(--outline-variant)]/30 hover:border-primary/50 shadow-xs hover:shadow-md transition-all duration-200 active:scale-95 focus:outline-none focus:ring-2 focus:ring-primary/40 group bg-transparent text-[var(--on-surface)]"
    aria-label={[t.userMenu,authStore.unreadReplies && t.unreadReplies,authStore.unreadUpdates && readingText(currentLang).alert].filter(Boolean).join(" · ")}
    aria-haspopup="menu"
    aria-expanded={menuOpen}
  >
    {#if isGuest}
      <!-- Guest default icon -->
      <div class="w-full h-full flex items-center justify-center text-[var(--on-surface)] group-hover:text-primary transition-colors bg-transparent">
        <svg class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
        </svg>
      </div>
    {:else}
      <!-- Logged in Avatar -->
      {#if authStore.user?.avatar}
        <img
          src={authStore.user.avatar}
          alt={authStore.user.nickname || authStore.user.username}
          class="w-full h-full object-cover transition-transform duration-200 group-hover:scale-105"
        />
      {:else}
        <div class="w-full h-full flex items-center justify-center bg-primary/20 text-primary text-sm font-bold">
          {Array.from(authStore.user?.nickname || authStore.user?.username || "")[0]?.toUpperCase()}
        </div>
      {/if}
    {/if}
  </button>

  {#if (authStore.unreadReplies || authStore.unreadUpdates) && !isGuest}
    <span aria-hidden="true" data-unread-replies class="pointer-events-none absolute right-0 top-0 w-3 h-3 rounded-full bg-error border-2 border-surface"></span>
  {/if}

  <!-- Dropdown Menu -->
  {#if menuOpen}
    <div
      transition:menuFade
      class="shirine-dropdown absolute right-0 top-full mt-2 w-52 rounded-2xl bg-[var(--surface-container-highest)] border border-[var(--outline-variant)]/30 shadow-2xl backdrop-blur-xl p-1.5 z-[100] text-sm font-medium text-zinc-900 dark:text-zinc-100"
      role="menu"
      aria-label={t.userMenu}
    >
      <!-- STATE 1: GUEST / NOT LOGGED IN -->
      {#if isGuest}
        <button
          type="button"
          onclick={handleLogin}
          class="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-zinc-900 dark:text-zinc-100 hover:!bg-[var(--surface-container)] hover:!text-primary transition-colors text-left !border-0 !shadow-none !bg-transparent group cursor-pointer"
          role="menuitem"
        >
          <svg class="w-4 h-4 text-zinc-600 dark:text-zinc-400 group-hover:text-primary transition-colors shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 16l-4-4m0 0l4-4m-4 4h14m-5 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h7a3 3 0 013 3v1" />
          </svg>
          <span class="font-bold text-xs">{t.signIn}</span>
        </button>

        {#if authStore.registrationEnabled}
        <button
          type="button"
          onclick={handleRegister}
          class="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-zinc-900 dark:text-zinc-100 hover:!bg-[var(--surface-container)] hover:!text-primary transition-colors text-left !border-0 !shadow-none !bg-transparent group cursor-pointer"
          role="menuitem"
        >
          <svg class="w-4 h-4 text-zinc-600 dark:text-zinc-400 group-hover:text-primary transition-colors shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M18 9v3m0 0v3m0-3h3m-3 0h-3m-2-5a4 4 0 11-8 0 4 4 0 018 0zM3 20a6 6 0 0112 0v1H3v-1z" />
          </svg>
          <span class="font-bold text-xs">{t.signUp}</span>
        </button>
        {/if}
      {/if}

      <!-- STATE 2: NORMAL LOGGED-IN USER -->
      {#if isNormalUser}
        <!-- User summary header -->
        <button type="button" role="menuitem" onclick={openProfile} title={t.profile}
          class="m3-state-layer relative text-left block w-full px-3.5 pr-8 py-2 rounded-xl bg-[var(--surface-container)]/40 mb-1">
          <span class="block text-xs font-bold text-zinc-900 dark:text-zinc-100 truncate">{authStore.user?.nickname || authStore.user?.username}</span>
          <span class="block text-[11px] text-purple-600 dark:text-purple-400 font-semibold">{authStore.user?.points ?? 0} {pointUnit(currentLang, authStore.user?.points ?? 0)}</span>
          <span class="absolute right-3 top-1/2 -translate-y-1/2" aria-hidden="true">›</span>
          <span class="sr-only">{t.profile}</span>
          {#if authStore.unreadUpdates}<span class="block text-xs font-semibold text-primary">● {readingText(currentLang).alert}</span>{/if}
        </button>

        <!-- ① Daily checkin -->
        <button
          type="button"
          disabled={authStore.user?.checkedInToday || authStore.checkinLoading}
          onclick={handleCheckin}
          class="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-left transition-colors !border-0 !shadow-none !bg-transparent group cursor-pointer {authStore.user?.checkedInToday ? 'opacity-50 text-zinc-500 cursor-not-allowed' : 'text-zinc-900 dark:text-zinc-100 hover:!bg-amber-500/10 hover:!text-amber-500'}"
          role="menuitem"
        >
          <span class="flex items-center gap-2.5">
            <svg class="w-4 h-4 {authStore.user?.checkedInToday ? 'text-emerald-500' : 'text-amber-500'}" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              {#if authStore.user?.checkedInToday}
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M5 13l4 4L19 7" />
              {:else}
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v13m0-13V6a2 2 0 112 2h-2zm0 0V5.5A2.5 2.5 0 109.5 8H12zm-7 4h14M5 12a2 2 0 110-4h14a2 2 0 110 4M5 12v7a2 2 0 002 2h10a2 2 0 002-2v-7" />
              {/if}
            </svg>
            <span class="text-xs font-semibold">{authStore.user?.checkedInToday ? t.checkedInToday : t.dailyCheckin}</span>
          </span>
          {#if !authStore.user?.checkedInToday}
            <span class="w-2 h-2 rounded-full bg-amber-500 animate-pulse"></span>
          {/if}
        </button>

        <!-- ② Change avatar -->
        <button
          type="button"
          onclick={handleChangeAvatar}
          class="w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-zinc-900 dark:text-zinc-100 hover:!bg-[var(--surface-container)] hover:!text-primary transition-colors text-left !border-0 !shadow-none !bg-transparent group cursor-pointer"
          role="menuitem"
        >
          <svg class="w-4 h-4 text-zinc-600 dark:text-zinc-400 group-hover:text-primary transition-colors shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
          </svg>
          <span class="text-xs font-semibold">{t.changeAvatar}</span>
        </button>

        <div class="h-px bg-[var(--outline-variant)]/15 my-1"></div>

        <!-- ③ Sign out -->
        <button
          type="button"
          onclick={handleLogout}
          class="w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-error hover:!bg-error/10 hover:!text-error transition-colors text-left !border-0 !shadow-none !bg-transparent group cursor-pointer"
          role="menuitem"
        >
          <svg class="w-4 h-4 text-error/80 group-hover:text-error transition-colors shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
          </svg>
          <span class="text-xs font-semibold">{t.signOut}</span>
        </button>
      {/if}

      <!-- STATE 3: ADMIN LOGGED-IN -->
      {#if isAdmin}
        <!-- Admin summary header -->
        <button type="button" role="menuitem" onclick={openProfile} title={t.profile}
          class="m3-state-layer relative text-left block w-full px-3.5 pr-8 py-2 rounded-xl bg-[var(--surface-container)]/40 mb-1">
          <span class="block text-xs font-bold text-zinc-900 dark:text-zinc-100 truncate">{authStore.user?.nickname || authStore.user?.username}</span>
          <span class="block text-[10px] font-bold text-purple-600 dark:text-purple-400 uppercase tracking-wider">{authStore.user?.role === "superadmin" ? t.superadmin : t.admin}</span>
          <span class="absolute right-3 top-1/2 -translate-y-1/2" aria-hidden="true">›</span>
          <span class="sr-only">{t.profile}</span>
          {#if authStore.unreadUpdates}<span class="block text-xs font-semibold text-primary">● {readingText(currentLang).alert}</span>{/if}
        </button>

        <!-- ① Admin panel -->
        <a
          href="/admin"
          data-no-swup
          class="w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-zinc-900 dark:text-zinc-100 hover:!bg-purple-500/10 hover:!text-purple-600 dark:hover:!text-purple-400 transition-colors text-left !border-0 !shadow-none !bg-transparent group cursor-pointer"
          role="menuitem"
        >
          <svg class="w-4 h-4 text-zinc-600 dark:text-zinc-400 group-hover:text-purple-600 dark:group-hover:text-purple-400 transition-colors shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
          </svg>
          <span class="text-xs font-semibold">{t.adminPanel}</span>
        </a>
        {#if canEdit(authStore.user)}
          {#each ["post", "moment"] as kind}
            <a role="menuitem" data-no-swup href={readerEditPath({kind: kind === "post" ? "post" : "moment", id: 0}, currentLang)}
              class="m3-state-layer flex items-center gap-2.5 px-3.5 min-h-11 rounded-xl text-xs font-semibold text-[var(--on-surface)] hover:text-primary">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                {#if kind === "post"}
                  <path d="M12 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7M18 3a2.12 2.12 0 0 1 3 3l-10 10-4 1 1-4Z"/>
                {:else}
                  <path d="M20 15a3 3 0 0 1-3 3H8l-5 3V6a3 3 0 0 1 3-3h11a3 3 0 0 1 3 3ZM9 10.5h5m-2.5-2.5v5"/>
                {/if}
              </svg>
              {kind === "post" ? t.newPost : t.newMoment}
            </a>
          {/each}
        {/if}

        <!-- ② Change avatar -->
        <button
          type="button"
          onclick={handleChangeAvatar}
          class="w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-zinc-900 dark:text-zinc-100 hover:!bg-[var(--surface-container)] hover:!text-primary transition-colors text-left !border-0 !shadow-none !bg-transparent group cursor-pointer"
          role="menuitem"
        >
          <svg class="w-4 h-4 text-zinc-600 dark:text-zinc-400 group-hover:text-primary transition-colors shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
          </svg>
          <span class="text-xs font-semibold">{t.changeAvatar}</span>
        </button>

        <div class="h-px bg-[var(--outline-variant)]/15 my-1"></div>

        <!-- ③ Sign out -->
        <button
          type="button"
          onclick={handleLogout}
          class="w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-error hover:!bg-error/10 hover:!text-error transition-colors text-left !border-0 !shadow-none !bg-transparent group cursor-pointer"
          role="menuitem"
        >
          <svg class="w-4 h-4 text-error/80 group-hover:text-error transition-colors shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
          </svg>
          <span class="text-xs font-semibold">{t.signOut}</span>
        </button>
      {/if}
    </div>
  {/if}
</div>

<!-- Toast popup for checkin -->
{#if checkinToast.show}
  <div transition:menuFade role="status" class="fixed top-20 right-5 z-[99999] px-4 py-2.5 rounded-2xl bg-surface border border-primary/30 shadow-xl text-xs font-semibold text-primary flex items-center gap-2 backdrop-blur-md pointer-events-none">
    <span>✨</span>
    <span>{checkinToast.msg}</span>
  </div>
{/if}

<style>
  .shirine-dropdown { max-width: calc(100vw - 2rem); max-height: calc(100dvh - 5rem); overflow-y: auto; overscroll-behavior: contain; }
  .shirine-dropdown button, .shirine-dropdown a { min-height: 44px; }
</style>
