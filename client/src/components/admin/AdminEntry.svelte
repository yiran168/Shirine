<script lang="ts">
  import "@utils/media-refresh";
  import { canManage, workspaceAccess } from "../../../../shared/workspace-access";
  import { workspaceText } from "@i18n/workspace";
  import { browserStorage } from "@utils/browser-storage";
  import { loginFields } from "@utils/login-form";
  import { onMount, onDestroy, tick } from "svelte";
  import { createWorkspaceSwitch, isWorkbench, workspaceLink } from "@utils/workspace-navigation";
  import { lazyPanel } from "@utils/lazy-panel";
  import type Workbench from "./workbench/Workbench.svelte";
  import { watchGlass } from "@utils/glass";
  import { bindPressFeedback } from "@utils/interaction-feedback";
  import { navigationMenu } from "@utils/navigation-menu";
  import { menuFade } from "@utils/motion";
  import { showModalDialog } from "@utils/modal-dialog";
  import TurnstileGate from "@components/auth/TurnstileGate.svelte";
  import OAuthButtons from "@components/auth/OAuthButtons.svelte";
  import { authStore, initialSession } from "../../stores/auth";
  import { authApi } from "../../services/api";
  import { SUPPORTED_LANGUAGES, getAdminEntryText } from "@i18n/admin-entry";
  import { normalizePermissionLang } from "@i18n/permission";
  import { loadAdminText } from "@i18n/adminI18n";
  import { getUserMenuText } from "@i18n/userMenu";
  import type AdminDashboard from "./AdminDashboard.svelte";
  import AdminProgress from "./AdminProgress.svelte";
  import { writingPage } from "@utils/writing-page";
  import type { CursorLabels } from "@i18n/cursor";

  let { labels }: {
    labels: Record<string, { switchLanguage: string; message: string; reload: string; close: string; cursor: CursorLabels }>;
  } = $props();
  let workbench = $state(typeof location !== "undefined" && isWorkbench(location.pathname));
  let directWriter = $state(typeof location === "undefined" ? null : writingPage(location.pathname));
  let access = $state<"checking" | "slow" | "unavailable" | "ready" | "redirecting">("checking");
  let errorMsg = $state("");
  let successMsg = $state("");

  // Admin Language i18n State
  // The dashboard is client-only. Use the server's cookie selection when
  // browser storage is unavailable, including on the first login screen.
  function initialAdminLang(url?: URL) {
    if (typeof window === "undefined") return "zh_CN";
    return normalizePermissionLang((url ?? new URL(location.href)).searchParams.get("lang")
      || browserStorage.getItem("shirine_admin_lang") || browserStorage.getItem("shirine_lang")
      || document.documentElement.lang);
  }
  let adminLang = $state(initialAdminLang());
  let adminLangOpen = $state(false);
  let languageButton: HTMLButtonElement;
  const at = $derived(getAdminEntryText(adminLang));
  const accountText = $derived(getUserMenuText(adminLang));
  const shared = $derived(labels[adminLang]);
  $effect(() => {
    document.documentElement.lang = adminLang.replace("_", "-");
    document.title = `Shirine ${workbench && canManage(authStore.user) ? workspaceText(adminLang).ai : at.adminConsole}`;
    const recovery = document.querySelector<HTMLScriptElement>("script[data-asset-recovery]");
    if (recovery) {
      recovery.dataset.message = shared.message;
      recovery.dataset.reload = shared.reload;
      recovery.dataset.close = shared.close;
    }
  });
  const currentAdminLangOption = $derived(
    SUPPORTED_LANGUAGES.find((l) => l.code === adminLang) || SUPPORTED_LANGUAGES[0]
  );

  let languageChange = 0;
  let loadingLanguage = $state(false);
  function cancelLanguageChange() {
    languageChange++;
    loadingLanguage = false;
  }

  async function setAdminLanguage(langCode: string) {
    adminLangOpen = false;
    languageButton?.focus({ preventScroll: true });
    if (switching || signingOut) return;
    cancelLanguageChange();
    const next = normalizePermissionLang(langCode);
    const version = languageChange;
    if (adminLang === next) return;
    if (isAdmin && !(workbench && canManage(authStore.user))) {
      loadingLanguage = true;
      try {
        await loadAdminText(next);
      } catch (error) {
        document.dispatchEvent(new CustomEvent("shirine:asset-handled", { detail: error }));
        if (version === languageChange) showMessage(shared.message, true);
        return;
      } finally {
        if (version === languageChange) loadingLanguage = false;
      }
      if (version !== languageChange) return;
    }
    adminLang = next;
    if (typeof window !== "undefined") {
      browserStorage.setItem("shirine_admin_lang", langCode);
      browserStorage.setItem("shirine_lang", langCode);
      document.cookie = `shirine_admin_lang=${langCode}; path=/; max-age=31536000; SameSite=Lax`;
      document.cookie = `shirine_lang=${langCode}; path=/; max-age=31536000; SameSite=Lax`;
      const current = new URL(location.href);
      if (current.searchParams.has("lang")) {
        current.searchParams.set("lang", adminLang);
        history.replaceState(history.state, "", current);
      }
      const selected = SUPPORTED_LANGUAGES.find((l) => l.code === langCode);
      showMessage(`${at.languageSwitched}: ${selected ? selected.name : langCode}`);
    }
  }

  // Auth & Permissions
  let isAdmin = $derived(
    authStore.user && (authStore.user.role === "superadmin" || authStore.user.role === "admin")
  );

  // Quick login state if visitor not admin
  let credentialsRejected = $state(false);
  let loginLoading = $state(false);
  let oauthLoginBusy = $state(false);
  let loginVerificationReady = $state(false);
  let loginVerificationToken = $state("");
  let loginVerificationReset = $state(0);

  // Initial Setup Wizard State
  let needsSetup = $state(false);
  let setupUsername = $state("");
  let setupPassword = $state("");
  let setupConfirmPassword = $state("");
  let setupNickname = $state("");
  let setupToken = $state("");
  let setupLoading = $state(false);

  async function handleSetupAdmin() {
    if (setupLoading) return;
    if (setupPassword !== setupConfirmPassword) {
      showMessage(at.passwordMismatch, true);
      return;
    }
    setupLoading = true;
    errorMsg = "";
    try {
      const res = await authApi.setupAdmin({
        username: setupUsername,
        password: setupPassword,
        nickname: setupNickname,
        setupToken: setupToken ? setupToken : undefined,
      });
      if (res.success && res.user) {
        authStore.setUser(res.user);
        needsSetup = false;
        setupPassword = setupConfirmPassword = setupToken = "";
        showMessage(at.setupSuccess);
      } else {
        showMessage(res.error || at.setupFailure, true);
      }
    } catch (err: any) {
      showMessage(err.message || accountText.networkError, true);
    } finally {
      setupLoading = false;
    }
  }

  let messageTimer: ReturnType<typeof setTimeout>;
  onDestroy(() => clearTimeout(messageTimer));
  function showMessage(msg: string, isError = false) {
    clearTimeout(messageTimer);
    errorMsg = isError ? msg : "";
    successMsg = isError ? "" : msg;
    messageTimer = setTimeout(() => {
      errorMsg = "";
      successMsg = "";
    }, isError ? 5000 : 4000);
  }

  async function handleAdminLogin(form: HTMLFormElement) {
    if (loginLoading || oauthLoginBusy) return;
    if (!loginVerificationReady) { showMessage(accountText.captcha, true); return; }
    loginLoading = true;
    credentialsRejected = false;
    errorMsg = "";
    try {
      const res = await authApi.login({ ...loginFields(form), turnstileToken: loginVerificationToken || undefined });
      if (res.success && res.user) {
        form.reset();
        authStore.setUser(res.user);
        if (!isAdmin) showMessage(at.adminOnly, true);
      } else if (res.httpStatus === 401) {
        credentialsRejected = true;
      } else {
        showMessage(res.error || accountText.loginFailed, true);
      }
    } catch (err: any) {
      showMessage(err.message || accountText.networkError, true);
    } finally {
      loginLoading = false;
      if (!isAdmin) loginVerificationReset++;
    }
  }

  let dashboard = $state<AdminDashboard>();
  let studio = $state<Workbench>();
  // A verified session may arrive long before a slow workspace chunk.
  // Keep the current URL and never fall back to a second credential form.
  let moduleSlow = $state(false);
  $effect(() => {
    if (!isAdmin || dashboard || studio) {
      moduleSlow = false;
      return;
    }
    const timer = window.setTimeout(() => { moduleSlow = true; }, 4000);
    return () => clearTimeout(timer);
  });
  let signingOut = $state(false);
  let switching = $state<"loading" | "slow" | "offline" | "asset" | null>(null);
  let targetAI = $state(false);
  let navigation = 0;
  // Keep the displayed entry separate from history.state. Popstate changes
  // the URL before permission checks and any unsaved-work prompt finish.
  let position = typeof history !== "undefined" ? history.state?.shirineStep ?? 0 : 0;
  function pushWriter(url: string) {
    const next = position + 1;
    history.pushState({ shirineWriter: true, shirineStep: next }, "", url);
    position = next;
  }
  let restoring = false;
  function restoreEntry(step: number) {
    const distance = position - step;
    if (!distance) return;
    restoring = true;
    history.go(distance);
  }
  let focusAfterSwitch = $state(false);
  let previousFocus: HTMLElement | null = null;
  const dashboardModule = lazyPanel("AdminDashboard", () => import("./AdminDashboard.svelte"));
  function openDashboard(lang: string) {
    const module = dashboardModule();
    const text = loadAdminText(lang);
    // Return the same module synchronously for an in-place language change.
    // Resolving another promise here would unmount an open form.
    if (!(text instanceof Promise) && !(module instanceof Promise)) return module;
    return Promise.all([module, text]).then(([ready]) => ready);
  }
  const openStudio = lazyPanel("Workbench", () => import("./workbench/Workbench.svelte"));
  const change = createWorkspaceSwitch(
    signal => authApi.me({ signal: typeof AbortSignal.any === "function"
      ? AbortSignal.any([signal, AbortSignal.timeout(12_000)]) : signal }),
    async ai => {
      try {
        if (!pending) return;
        return await (ai ? openStudio() : openDashboard(pending.lang));
      } catch (error) {
        document.dispatchEvent(new CustomEvent("shirine:asset-handled", { detail: error }));
        throw error;
      }
    },
  );
  function canLeave() {
    if (signingOut) return false;
    if (dashboard) return dashboard.canSignOut();
    const state = studio?.leaveState();
    if (state === "busy") {
      showMessage(at.opening.taskBusy, true);
      return false;
    }
    return state !== "dirty" || window.confirm(at.discardEdits);
  }
  async function signOut() {
    if (!canLeave()) return;
    cancelLanguageChange();
    signingOut = true;
    try {
      await authStore.logout();
    } catch (err) {
      signingOut = false;
      showMessage(err instanceof Error ? err.message : at.signOut, true);
    }
  }

  let pending: { url: URL; step: number; traversal: boolean; lang: typeof adminLang } | null = null;
  let slowNavigation: number | undefined;
  function cancelSwitch(restore = true) {
    navigation++;
    clearTimeout(slowNavigation);
    change.cancel();
    const cancelled = pending;
    pending = null;
    switching = null;
    if (restore && cancelled?.traversal) {
      // Restore the entry we actually displayed, keeping its scroll and inputs.
      restoreEntry(cancelled.step);
    }
    const opener = previousFocus;
    previousFocus = null;
    if (restore) void tick().then(() => {
      if (opener?.isConnected && !switching) opener.focus({ preventScroll: true });
    });
  }
  function beginSwitch(url: URL, step: number, traversal: boolean) {
    if (!canLeave()) {
      if (traversal) restoreEntry(step);
      return;
    }
    previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    cancelLanguageChange();
    pending = { url, step, traversal, lang: initialAdminLang(url) };
    void verifySwitch();
  }
  async function verifySwitch() {
    const user = authStore.user;
    if (!pending || !user) return;
    const { url, step, traversal, lang } = pending;
    const id = ++navigation;
    const ai = targetAI = isWorkbench(url.pathname);
    switching = "loading";
    clearTimeout(slowNavigation);
    slowNavigation = window.setTimeout(() => {
      if (id === navigation && switching === "loading") switching = "slow";
    }, 1800);
    const result = await change.open(user, ai);
    if (id !== navigation || result === "cancelled") return;
    clearTimeout(slowNavigation);
    if (result === "offline" || result === "asset") {
      switching = result;
      return;
    }
    if (result === "changed" || authStore.user !== user) {
      // Never carry an old manager's view across an account or role change.
      access = "redirecting";
      authStore.setUser(null);
      // Unmount unsaved forms before the forced reauthorization.
      await tick();
      location.replace(url.href);
      return;
    }
    if (!traversal) {
      try { history.pushState({ shirineStep: step }, "", url); }
      catch { location.assign(url.href); return; }
    }
    position = step;
    directWriter = writingPage(url.pathname);
    workbench = ai;
    adminLang = lang;
    pending = null;
    previousFocus = null;
    switching = null;
    focusAfterSwitch = true;
  }
  function navigate(event: MouseEvent) {
    const next = workspaceLink(event, new URL(location.href));
    if (!next || !canManage(authStore.user) || switching) return;
    event.preventDefault();
    beginSwitch(next, position + 1, false);
  }

  function handleWorkspaceHistory(event: PopStateEvent) {
    if (switching) cancelSwitch(false);
    const next = isWorkbench(location.pathname);
    const step = event.state?.shirineStep ?? 0;
    const restored = restoring && step === position;
    restoring = false;
    if (restored) return;
    if (next === workbench || !canManage(authStore.user)) {
      // The visible editor can reject back/forward. Go back to the same
      // history entry instead of pushing a copy and deleting forward history.
      if (dashboard?.readLocation() === false) restoreEntry(step);
      else position = step;
      return;
    }
    // Moving between the dashboard and AI requires a fresh manager check.
    event.stopImmediatePropagation();
    beginSwitch(new URL(location.href), step, true);
  }

  $effect(() => {
    if (!focusAfterSwitch || !(workbench ? studio : dashboard)) return;
    focusAfterSwitch = false;
    const panel = document.querySelector<HTMLElement>("[data-admin-root] main[data-admin-scroll]");
    panel?.focus({ preventScroll: true });
  });

  onMount(bindPressFeedback);
  onMount(watchGlass);
  onMount(() => {
    const events = new AbortController();
    if (typeof window !== "undefined") {
      // The Astro integration runs on every page. data-no-swup on the body
      // skips links, but not the native Back/Forward events of the studio.
      const ownHistory = () => {
        if (window.swup) window.swup.options.skipPopStateHandling = () => true;
      };
      ownHistory();
      window.addEventListener("popstate", handleWorkspaceHistory, { capture: true, signal: events.signal });
      window.addEventListener("pagehide", () => cancelSwitch(false), { signal: events.signal });
      window.addEventListener("keydown", event => {
        if (event.key === "Escape" && switching && !event.isComposing) {
          event.preventDefault();
          event.stopImmediatePropagation();
          cancelSwitch();
        }
      }, { capture: true, signal: events.signal });
      document.addEventListener("swup:enable", ownHistory, { once: true, signal: events.signal });
    }

    // The initial user is null even with a valid cookie. Only mount the
    // credential fields after the check, never on a timer. Authenticated
    // admins enter their workspace immediately, without waiting for setup.
    const slow = window.setTimeout(() => {
      if (access === "checking" && !isAdmin) access = "slow";
    }, 3000);
    events.signal.addEventListener("abort", () => clearTimeout(slow), { once: true });
    void Promise.all([initialSession, authApi.getSetupStatus()]).then(([confirmed, setup]) => {
      window.clearTimeout(slow);
      if (events.signal.aborted || access === "ready" || access === "redirecting") return;
      if (!confirmed || !setup.success) {
        access = "unavailable";
        return;
      }
      needsSetup = Boolean(setup.needsSetup && !isAdmin);
      access = "ready";
    });
    return () => { events.abort(); cancelSwitch(false); cancelLanguageChange(); };
  });
</script>

<div data-admin-root inert={!!switching} data-protected-content={isAdmin ? "admin" : undefined}
  class="h-screen supports-[height:100dvh]:h-dvh overflow-hidden bg-[var(--surface-container-lowest)] text-[var(--on-surface)] flex flex-col font-sans transition-colors duration-200">
  <!-- Toast Messages -->
  {#if errorMsg}
    <div transition:menuFade={{ offset: 4 }} role="alert" class="admin-toast fixed top-5 right-5 z-[100] px-5 py-3 rounded-2xl bg-rose-600 text-white shadow-2xl flex items-center gap-3 border border-white/20">
      <svg class="w-5 h-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
      <span class="text-sm font-medium">{errorMsg}</span>
    </div>
  {/if}
  {#if successMsg}
    <div transition:menuFade={{ offset: 4 }} role="status" class="admin-toast fixed top-5 right-5 z-[100] px-5 py-3 rounded-2xl bg-emerald-600 text-white shadow-2xl flex items-center gap-3 border border-white/20">
      <svg class="w-5 h-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/></svg>
      <span class="text-sm font-medium">{successMsg}</span>
    </div>
  {/if}

  <!-- Admin Header -->
  <header data-admin-header class="h-16 shrink-0 px-3 sm:px-6 border-b border-[var(--outline-variant)]/20 bg-[var(--surface)]/80 backdrop-blur-md flex items-center justify-between gap-2 z-30">
    <div class="flex items-center gap-4 min-w-0">
      <a href="/" aria-label={at.adminTitle} class="flex items-center gap-2 whitespace-nowrap text-primary font-bold text-lg hover:opacity-80 transition-opacity">
        <span class="w-8 h-8 shrink-0 rounded-xl bg-primary/10 text-primary flex items-center justify-center font-black">S</span>
        <span class="hidden sm:inline">{at.adminTitle}</span><span class="sm:hidden">Shirine</span>
      </a>
      <span class="text-xs px-2.5 py-0.5 rounded-full bg-primary/10 text-primary font-medium hidden sm:inline-block">
        {at.adminConsole}
      </span>
    </div>

    <div class="flex items-center gap-1 sm:gap-3 shrink-0">
      <!-- Admin Language Switcher -->
      <div use:navigationMenu={() => { adminLangOpen = false; }} id="shirine-admin-lang-container" class="relative inline-block text-left">
        <button
          bind:this={languageButton}
          aria-busy={loadingLanguage}
          type="button"
          onclick={() => { adminLangOpen = !adminLangOpen; }}
          class="text-xs font-medium min-w-11 min-h-11 sm:min-h-0 px-3 py-1.5 rounded-full border border-[var(--outline-variant)]/40 hover:bg-[var(--surface-container)] transition-all flex items-center justify-center gap-1.5"
          title={shared.switchLanguage}
          aria-label={`${shared.switchLanguage} · ${currentAdminLangOption.name}`}
          aria-haspopup="menu"
          aria-expanded={adminLangOpen}
        >
          <svg class="w-3.5 h-3.5 text-primary" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 5h12M9 3v2m1.048 9.5A18.022 18.022 0 016.412 9m6.088 9h7M11 21l5-10 5 10M12.751 5C11.783 10.77 8.07 15.61 3 18.129" />
          </svg>
          <span class="font-semibold hidden sm:inline whitespace-nowrap">{currentAdminLangOption.name}</span>
          <svg class="hidden sm:block w-3 h-3 opacity-60 transition-transform duration-200 {adminLangOpen ? 'rotate-180' : ''}" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7" />
          </svg>
        </button>
        {#if adminLangOpen}
          <div transition:menuFade role="menu" aria-label={shared.switchLanguage} class="absolute right-0 mt-2 w-36 max-h-[calc(100dvh-5rem)] overflow-y-auto rounded-2xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-xl py-1.5 z-50 backdrop-blur-lg">
            {#each SUPPORTED_LANGUAGES as lang}
              <button
                type="button"
                onclick={() => setAdminLanguage(lang.code)}
                lang={lang.code.replace("_", "-")}
                role="menuitemradio" aria-checked={adminLang === lang.code}
                class="w-full flex items-center justify-between px-3 py-2 text-xs font-medium text-left transition-colors {adminLang === lang.code ? 'bg-primary/10 text-primary font-bold' : 'text-[var(--on-surface)] hover:bg-[var(--surface-container)]'}"
              >
                <span>{lang.name}</span>
                {#if adminLang === lang.code}
                  <svg class="w-3.5 h-3.5 text-primary shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M5 13l4 4L19 7" />
                  </svg>
                {/if}
              </button>
            {/each}
          </div>
        {/if}
      </div>

      <a
        href="/"
        aria-label={at.backToSite}
        title={at.backToSite}
        class="text-xs font-medium min-w-11 min-h-11 sm:min-h-0 px-3 sm:px-3.5 py-1.5 rounded-full border border-[var(--outline-variant)]/40 hover:bg-[var(--surface-container)] transition-all flex items-center justify-center gap-1.5"
      >
        <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 19l-7-7m0 0l7-7m-7 7h18"/></svg>
        <span class="hidden sm:inline whitespace-nowrap">{at.backToSite}</span>
      </a>

      {#if authStore.user}
        <div class="flex items-center gap-1 sm:gap-2 pl-1 sm:pl-2 border-l border-[var(--outline-variant)]/20">
          <img src={authStore.user.avatar || "/assets/avatars/frieren.webp"} alt="Admin" class="w-8 h-8 rounded-full ring-2 ring-primary/20 object-cover" />
          <div class="hidden md:flex flex-col text-left">
            <span class="text-xs font-semibold">{authStore.user.nickname || authStore.user.username}</span>
            <span class="text-[10px] text-primary capitalize font-medium">{workspaceText(adminLang)[authStore.user.role === "superadmin" ? "owner" : workspaceAccess(authStore.user) ?? "user"]}</span>
          </div>
          <button
            onclick={signOut} disabled={signingOut}
            class="text-xs text-[var(--on-surface-variant)] hover:text-error sm:ml-2 min-w-11 min-h-11 p-1.5 rounded-lg hover:bg-[var(--surface-container)] flex items-center justify-center"
            title={at.signOut} aria-label={at.signOut}
          >
            <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"/></svg>
          </button>
        </div>
      {/if}
    </div>
  </header>

  <!-- Content Container -->
  {#if !isAdmin && access !== "ready"}
    {@render preparing()}
  {:else if !isAdmin}
    <main data-admin-scroll class="admin-access flex-1 min-h-0 overflow-y-auto flex flex-col items-center p-3 sm:p-6">
    {#if needsSetup}
      <!-- Setup Wizard: Bootstrap Initial SuperAdmin -->
        <div class="w-full max-w-md my-auto shrink-0 p-4 sm:p-8 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-2xl text-center">
          <div class="w-16 h-16 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mx-auto mb-4">
            <svg class="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"/></svg>
          </div>
          <h1 class="text-2xl font-bold mb-2">{at.setupTitle}</h1>
          <p class="text-sm text-[var(--on-surface-variant)] mb-6">
            {at.setupDescription}
          </p>
          <form onsubmit={(e) => { e.preventDefault(); handleSetupAdmin(); }} class="space-y-4 text-left">
            <div>
              <label for="setup-account" class="text-xs font-medium block mb-1.5">{at.setupUsername}</label>
              <input
                id="setup-account"
                autocomplete="username"
                autocapitalize="none"
                spellcheck="false"
                type="text"
                bind:value={setupUsername}
                placeholder={accountText.usernameHint}
                required
                minlength="3"
                maxlength="32"
                class="w-full px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/40 bg-[var(--surface-container-low)] text-sm focus:border-primary outline-none"
              />
            </div>
            <div>
              <label for="setup-nickname" class="text-xs font-medium block mb-1.5">{accountText.nickname}</label>
              <input
                id="setup-nickname"
                maxlength="64"
                autocomplete="nickname"
                type="text"
                bind:value={setupNickname}
                placeholder="Shirine Admin"
                class="w-full px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/40 bg-[var(--surface-container-low)] text-sm focus:border-primary outline-none"
              />
            </div>
            <div>
              <label for="setup-password" class="text-xs font-medium block mb-1.5">{accountText.password}</label>
              <input
                id="setup-password"
                autocomplete="new-password"
                type="password"
                bind:value={setupPassword}
                placeholder={accountText.newPassword}
                required
                minlength="6"
                maxlength="128"
                class="w-full px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/40 bg-[var(--surface-container-low)] text-sm focus:border-primary outline-none"
              />
            </div>
            <div>
              <label for="setup-confirm" class="text-xs font-medium block mb-1.5">{at.confirmPassword}</label>
              <input
                id="setup-confirm"
                autocomplete="new-password"
                type="password"
                bind:value={setupConfirmPassword}
                placeholder={at.confirmPassword}
                required
                minlength="6"
                maxlength="128"
                class="w-full px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/40 bg-[var(--surface-container-low)] text-sm focus:border-primary outline-none"
              />
            </div>
            <div>
              <label for="setup-key" class="text-xs font-medium block mb-1.5">{at.setupKey}</label>
              <input
                id="setup-key"
                type="password"
                autocomplete="off"
                aria-describedby="setup-help"
                bind:value={setupToken}
                placeholder="SETUP_TOKEN"
                class="w-full px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/40 bg-[var(--surface-container-low)] text-sm focus:border-primary outline-none"
              />
              <p id="setup-help" class="mt-1.5 text-xs text-[var(--on-surface-variant)]">{at.setupKeyHelp}</p>
            </div>
            <button
              type="submit" aria-busy={setupLoading}
              disabled={setupLoading}
              class="w-full py-3 rounded-full bg-primary text-on-primary font-semibold text-sm shadow-md hover:brightness-105 active:scale-98 transition-all disabled:opacity-50 mt-4"
            >
              {setupLoading ? accountText.busy : at.setupAction}
            </button>
          </form>
        </div>
    {:else}
      <!-- Auth Gate / Admin Login -->
        <div class="w-full max-w-md my-auto shrink-0 p-4 sm:p-8 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-2xl text-center">
          <div class="w-16 h-16 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mx-auto mb-4">
            <svg class="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"/></svg>
          </div>
          <h1 class="text-2xl font-bold mb-2">{at.loginTitle}</h1>
          <p class="text-sm text-[var(--on-surface-variant)] mb-6">
            {at.adminOnly}
          </p>
          <form method="post" onsubmit={(e) => { e.preventDefault(); handleAdminLogin(e.currentTarget); }} class="space-y-4 text-left">
            <div>
              <label for="admin-account" class="text-xs font-medium block mb-1.5">{accountText.loginName}</label>
              <input
                id="admin-account"
                name="username"
                maxlength="254"
                autocomplete="username"
                autocapitalize="none"
                spellcheck="false"
                type="text"
                placeholder={accountText.loginHint}
                required
                class="w-full px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/40 bg-[var(--surface-container-low)] text-sm focus:border-primary outline-none"
              />
            </div>
            <div>
              <label for="admin-password" class="text-xs font-medium block mb-1.5">{accountText.password}</label>
              <input
                id="admin-password"
                name="password"
                maxlength="128"
                autocomplete="current-password"
                type="password"
                placeholder={accountText.passwordHint}
                required
                class="w-full px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/40 bg-[var(--surface-container-low)] text-sm focus:border-primary outline-none"
              />
            </div>
            {#if credentialsRejected}
              <div role="alert" class="rounded-xl bg-error/10 px-3 py-2 text-sm leading-relaxed">
                <p class="font-medium text-error">{accountText.loginFailed}</p>
                <p class="mt-1 text-xs text-[var(--on-surface-variant)] break-words">{at.managedLoginHint}</p>
              </div>
            {/if}
            <TurnstileGate lang={adminLang} bind:token={loginVerificationToken} bind:ready={loginVerificationReady} refreshKey={loginVerificationReset} />
            <OAuthButtons ready={loginVerificationReady && !loginLoading} token={loginVerificationToken} bind:busy={oauthLoginBusy} onfailure={() => { loginVerificationReset++; }} />
            <button
              type="submit" aria-busy={loginLoading}
              disabled={loginLoading || oauthLoginBusy || !loginVerificationReady}
              class="w-full py-3 rounded-full bg-primary text-on-primary font-semibold text-sm shadow-md hover:brightness-105 active:scale-98 transition-all disabled:opacity-50 mt-4"
            >
              {loginLoading ? at.verifying : at.loginAction}
            </button>

          </form>
        </div>
    {/if}
    </main>
  {:else if workbench && canManage(authStore.user)}
    {#await openStudio()}
      {@render preparing()}
    {:then { default: Workbench }}
      {#key authStore.user?.id}
        <Workbench bind:this={studio} lang={adminLang} {navigate} {signingOut} />
      {/key}
    {:catch}
      <main data-admin-scroll class="flex-1 overflow-y-auto p-4 text-center">
        <p role="alert" class="mt-8 mb-4">{shared.message}</p>
        <button type="button" data-asset-retry class="m3-state-layer min-h-11 rounded-full bg-primary px-5 text-on-primary"
          onclick={() => location.reload()}>{shared.reload}</button>
      </main>
    {/await}
  {:else}
    <!-- Keep the workspace, writing tools and private data requests off the login path. -->
    {#await openDashboard(adminLang)}
      {@render preparing()}
    {:then { default: Dashboard }}
      {#key authStore.user?.id}
        <Dashboard bind:this={dashboard} {navigate} {pushWriter} {adminLang} {signingOut} {errorMsg} {successMsg} {showMessage} assetLabels={shared} />
      {/key}
    {:catch}
      <main data-admin-scroll class="flex-1 overflow-y-auto p-4 text-center">
        <p role="alert" class="mt-8 mb-4">{shared.message}</p>
        <button type="button" data-asset-retry class="m3-state-layer min-h-11 rounded-full bg-primary px-5 text-on-primary"
          onclick={() => location.reload()}>{shared.reload}</button>
      </main>
    {/await}
  {/if}
</div>

{#if switching}
  {@const destination = targetAI ? at.opening.workbench : at.opening.dashboard}
  <dialog use:showModalDialog data-admin-switch class="switch-notice" aria-label={destination}
    oncancel={event => { event.preventDefault(); cancelSwitch(); }}>
    <div>
      {#if switching === "offline" || switching === "asset"}
        <p role="alert">{switching === "offline" ? at.opening.sessionError : shared.message}</p>
        <button type="button" class="m3-state-layer" data-asset-retry={switching === "asset" ? "" : undefined} onclick={() => {
          if (switching === "asset" && pending) location.assign(pending.url.href);
          else void verifySwitch();
        }}>{switching === "offline" ? accountText.retry : shared.reload}</button>
      {:else}
        <AdminProgress kind={targetAI ? "workbench" : "panel"} label={destination} />
        {#if switching === "slow"}<p role="status">{at.opening.slow}</p>{/if}
      {/if}
      <button type="button" class="m3-state-layer" data-dialog-close onclick={() => cancelSwitch()}>{at.cancel}</button>
    </div>
  </dialog>
{/if}

{#snippet preparing()}
  <main data-admin-opening class="flex-1 grid place-items-center overflow-y-auto p-4">
    <div class="flex flex-col items-center gap-4 max-w-sm text-center">
      {#if !isAdmin && access === "unavailable"}
        <p role="alert">{at.opening.sessionError}</p>
      {:else}
        <AdminProgress kind={workbench ? "workbench" : directWriter?.kind || "panel"}
          label={workbench ? at.opening.workbench : directWriter ? at.opening.editor : at.opening.dashboard}/>
        {#if !isAdmin && access === "slow"}
          <p role="status" class="text-sm text-[var(--on-surface-variant)]">{at.opening.sessionSlow}</p>
        {/if}
      {/if}
      {#if isAdmin && moduleSlow}
        <p role="status" class="text-sm text-[var(--on-surface-variant)]">{at.opening.slow}</p>
        <div class="flex flex-wrap justify-center gap-2">
          <button type="button" class="m3-state-layer min-h-11 rounded-full bg-primary px-5 text-on-primary"
            onclick={() => location.reload()}>{shared.reload}</button>
          <a href="/" data-no-swup class="m3-state-layer inline-flex items-center min-h-11 rounded-full px-4 text-primary">{at.backToSite}</a>
        </div>
      {:else if !isAdmin && (access === "slow" || access === "unavailable")}
        <div class="flex flex-wrap gap-2 justify-center">
          <button type="button" class="m3-state-layer min-h-11 rounded-full bg-primary px-5 text-on-primary"
            onclick={() => location.reload()}>{accountText.retry}</button>
          <button type="button" class="m3-state-layer min-h-11 rounded-full border border-[var(--outline-variant)] px-5 text-primary"
            onclick={() => access = "ready"}>{accountText.signIn}</button>
        </div>
      {/if}
    </div>
  </main>
{/snippet}

<style>
  [data-protected-content="admin"]:has(:global([data-writing-page])) > header,
  [data-protected-content="admin"]:has(:global([data-writing-page])) > .admin-toast { display: none; }
  .switch-notice {
    position: fixed;
    inset: auto 0 max(1rem, env(safe-area-inset-bottom));
    margin-inline: auto;
    padding: 0;
    border: 1px solid color-mix(in srgb, var(--outline-variant) 60%, transparent);
    border-radius: 1.55rem;
    background: var(--surface);
    color: var(--on-surface);
    width: fit-content;
    max-width: min(calc(100vw - 1.6rem),32rem);
    max-height: calc(100dvh - 2rem);
    box-shadow: 0 .7rem 2.75rem color-mix(in srgb,var(--on-surface) 14%,transparent);
    font-size: .9rem;
    overflow-wrap: anywhere;
  }
  .switch-notice::backdrop { background: color-mix(in srgb, var(--surface) 32%, transparent); }
  .switch-notice > div {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: .65rem;
    padding: .65rem .8rem;
  }
  .switch-notice button {
    min-width: 2.75rem;
    min-height: 2.75rem;
    padding-inline: .85rem;
    border-radius: 2rem;
    color: var(--primary);
    font-weight: 600;
  }
  .switch-notice button:first-of-type { margin-inline-start:auto; }
  .switch-notice p { width: 100%; padding: .4rem .7rem; color:var(--on-surface-variant); }
  .switch-notice p[role="alert"] { color:var(--error); }
  @media (prefers-reduced-motion: no-preference) {
    :global(html:not(.motion-reduced)) .switch-notice[open] {
      animation: switch-in 160ms var(--m3e-easing-standard, ease-out) 110ms both;
    }
    :global(html:not(.motion-reduced)) .switch-notice[open]::backdrop {
      animation: switch-tint 160ms ease-out 110ms both;
    }
  }
  @keyframes switch-tint { from { opacity:0; } }
  @keyframes switch-in { from { opacity: 0; transform:translateY(.4rem); } }
  .admin-access {
    padding-bottom: max(clamp(.75rem, 3vw, 1.5rem), env(safe-area-inset-bottom));
    scroll-padding-block: 1rem;
    overflow-wrap: anywhere;
  }
  /* Leave enough scroll room for the last button to clear the fixed character
     and its three touch targets when the login card fills the screen. */
  @media (max-width: 920px) {
    :global(body:has(#shirine-mascot[aria-hidden="false"])) .admin-access {
      padding-bottom: max(156px, min(190px, 26vh));
      scroll-padding-bottom: max(156px, min(190px, 26vh));
    }
  }
  .admin-access input:focus-visible,
  #shirine-admin-lang-container button:focus-visible,
  .admin-access button:focus-visible {
    outline: 2px solid var(--primary);
    outline-offset: 3px;
  }
  @media (pointer: coarse), (max-width: 767px) {
    .admin-access input { min-height: 44px; font-size: 16px; }
    #shirine-admin-lang-container button { min-height: 44px; }
  }
  .admin-toast {
    pointer-events: none;
    top: 4.5rem;
    max-width: min(30rem, 100vw - 2.5rem);
    overflow-wrap: anywhere;
  }
  @media (max-width: 767px) {
    .admin-toast { top: auto; bottom: max(.8rem, env(safe-area-inset-bottom)); left: .75rem; right: auto; max-width: calc(100% - 1.5rem); }
  }
</style>
