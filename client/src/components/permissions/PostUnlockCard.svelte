<script lang="ts">
  import { authStore } from "../../stores/auth";
  import { getCurrentLang } from "@i18n/translation";
  import { getPermissionText } from "@i18n/permission";
  import { focusStyle } from "../../../../shared/cover-focus";
  import { url } from "@utils/url-utils";
  import { accessPasswordLimit } from "../../../../shared/content-access";
  import { postsApi, albumsApi } from "../../services/api";
  import { onDestroy, onMount } from "svelte";
  import MarkdownContent from "@components/molecules/MarkdownContent.svelte";
  import { initPostDecryption } from "@utils/post-decryption";
  import AlbumGallery from "../organisms/AlbumGallery.svelte";
  import Discussion from "../organisms/comment/Discussion.svelte";
  import MemberContentAccess from "../auth/MemberContentAccess.svelte";
  import type { AlbumPhoto, AlbumLayout } from "../../types/album";

  interface Props {
    postId: number | string;
    permissionType: string;
    requiredPoints?: number;
    userPoints?: number;
    isPurchased?: boolean;
    isAuthenticated?: boolean;
    itemType?: "post" | "album";
    commentsEnabled?: boolean;
    lockReason?: string;
    passwordHint?: string;
    layout?: AlbumLayout;
    columns?: 2 | 3 | 4;
  }

  let {
    postId, permissionType, requiredPoints = 0, userPoints = 0,
    isPurchased = false, isAuthenticated = false, commentsEnabled = true,
    itemType = "post", lockReason, passwordHint, layout = "masonry", columns = 3,
  }: Props = $props();

  let loading = $state(false);
  let errorMsg = $state("");
  let inputPassword = $state("");
  let interaction = $state<import("../../../../shared/discussion").Interaction>();
  let sourceTitle = $state("");
  let unlockedContent = $state<string | null>(null);
  let unlockedPhotos = $state<AlbumPhoto[] | null>(null);
  let postCover = $state("");
  let albumCover = $state("");
  let albumFocus = $state("");

  // A locked document contains no photo URL, even in serialized island props.
  // Attach the authorized cover only inside the album that received the grant.
  function revealAlbumCover(node: HTMLElement) {
    const hero = node.closest(".album-detail")?.querySelector<HTMLElement>(".album-detail__hero[data-locked]");
    if (!hero || !albumCover) return;
    const image = new Image();
    image.alt = sourceTitle;
    image.referrerPolicy = "no-referrer";
    image.decoding = "async";
    image.style.objectPosition = focusStyle(albumFocus);
    image.src = url(albumCover);
    hero.prepend(image);
    hero.removeAttribute("data-locked");
    return { destroy() { image.remove(); hero.setAttribute("data-locked", ""); } };
  }
  let hasMemberBlock = $state(false);
  let authenticated = $state(false);
  let checkedUser = $state<number | null>(null);
  const t = getPermissionText(getCurrentLang());
  let active = true;
  let mounted = $state(false);
  onMount(() => { mounted = true; });
  onDestroy(() => { active = false; });

  // Password confirmations belong to the current account. Sign in before
  // collecting a password so the reader only needs to enter it once.
  const loginFirst = $derived(!authStore.user && !isAuthenticated && lockReason === "password_required" &&
    (permissionType === "points_required" || permissionType === "login_required"));
  const effectiveReason = $derived(loginFirst ? "login_required" : lockReason ||
    (permissionType === "public" || permissionType === "password" ? "password_required" : permissionType));
  const isAdmin = $derived(
    authStore.user?.role === "admin" || authStore.user?.role === "superadmin"
  );
  const unlocked = $derived(unlockedContent !== null || unlockedPhotos !== null);
  const hasThread = $derived(commentsEnabled && Number.isSafeInteger(Number(postId)) && Number(postId) > 0);

  // Re-read access on login. A points purchase and a password grant can both
  // be required, so success alone never establishes access to the discussion.
  $effect(() => {
    const uid = authStore.user?.id;
    if (uid && checkedUser !== uid && !loading && !unlocked) {
      checkedUser = uid;
      void loadProtected("check");
    }
  });

  async function loadProtected(action: "check" | "password" | "points") {
    if (loading) return;
    const viewer = authStore.user?.id;
    const api = itemType === "album" ? albumsApi : postsApi;
    errorMsg = "";
    loading = true;
    try {
      const res = action === "check" ? await api.get(postId)
        : action === "password" ? await api.verifyPassword(postId, inputPassword.trim())
        : await api.unlock(postId);
      if (!active || viewer !== authStore.user?.id) return;
      const data = res.data ?? res.post ?? res.album ?? res;
      if (data.lockReason) lockReason = data.lockReason;
      if (!res.success) {
        errorMsg = res.code === "INVALID_PASSWORD" ? t.wrongPassword : res.error || t.unavailable;
        return;
      }
      if (action === "password") inputPassword = "";
      if (authStore.user && typeof res.remainingPoints === "number") {
        authStore.user.points = res.remainingPoints;
        authStore.notify();
      }
      if (data.isUnlocked !== true || data.lockReason) {
        if (permissionType === "points_required" &&
            (data.isPurchased || (action === "points" && data.lockReason === "password_required"))) {
          isPurchased = true;
          window.dispatchEvent(new CustomEvent("shirine-content-purchased", { detail: { postId, itemType } }));
        }
        return;
      }
      if (itemType === "album" && Array.isArray(data.photos)) {
        albumCover = typeof data.cover === "string" ? data.cover : "";
        albumFocus = data.coverFocus || "";
        unlockedPhotos = data.photos;
      } else if (itemType === "post" && typeof data.content === "string") {
        postCover = typeof data.image === "string" ? data.image : "";
        unlockedContent = data.content;
        hasMemberBlock = Boolean(data.hasMemberContent);
        authenticated = Boolean(viewer);
      } else {
        errorMsg = t.loadFailed;
        return;
      }

      interaction = data.interaction;
      sourceTitle = data.title || "";
      // Clear the cover without publishing private content through a global event.
      (window as any).swup?.cache?.clear?.();
      window.dispatchEvent(new CustomEvent("shirine-content-unlocked", { detail: { postId, itemType } }));
      if (action !== "check" && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        void import("canvas-confetti").then(({ default: confetti }) => {
          if (active) confetti({ particleCount: 80, spread: 70, origin: { y: 0.6 } });
        }).catch(() => {});
      }
    } catch {
      errorMsg = t.unavailable;
    } finally {
      loading = false;
    }
  }

  function handleVerifyPassword(event: SubmitEvent) {
    event.preventDefault();
    if (!inputPassword.trim()) {
      errorMsg = t.enterPassword;
      return;
    }
    void loadProtected("password");
  }

  function handleUnlockPoints() {
    if (!authStore.user) return authStore.openAuthModal("login");
    void loadProtected("points");
  }
</script>

{#if unlockedPhotos !== null}
  <span hidden use:revealAlbumCover></span>
  {#if unlockedPhotos.length > 0}
    <div class="my-6 w-full onload-animation">
      <AlbumGallery photos={unlockedPhotos} {layout} {columns} />
    </div>
  {:else}
    <div class="my-8 p-8 rounded-3xl border border-primary/20 bg-primary/5 text-center text-on-surface">
      <div class="w-14 h-14 mx-auto rounded-2xl bg-primary/10 text-primary flex items-center justify-center mb-3">
        <svg class="w-7 h-7" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7" />
        </svg>
      </div>
      <p class="font-bold text-lg">{t.albumUnlocked}</p>
      <p class="text-sm text-on-surface-variant mt-1">{t.emptyAlbum}</p>
    </div>
  {/if}
{:else if unlockedContent !== null}
  {#if postCover}
    <div class="relative mb-8 rounded-xl overflow-hidden banner-container onload-animation">
      <img id="post-cover" class="w-full" src={url(postCover)} alt={sourceTitle} decoding="async" referrerpolicy="no-referrer" />
    </div>
  {/if}
  <div class="my-6 w-full onload-animation prose prose-neutral dark:prose-invert max-w-none text-[var(--on-surface)] leading-relaxed custom-md markdown-content">
    <MarkdownContent content={unlockedContent} canReload onRendered={initPostDecryption} />
  </div>
  {#if hasMemberBlock}<MemberContentAccess {authenticated} />{/if}
{:else}
  <div class="unlock-card my-8 p-8 rounded-3xl border border-amber-500/20 bg-gradient-to-b from-amber-500/5 via-surface/40 to-surface/80 backdrop-blur-xl shadow-xl flex flex-col items-center text-center max-w-xl mx-auto transition-all">
    {#if isAdmin}
      <div class="w-16 h-16 rounded-2xl bg-primary/15 text-primary flex items-center justify-center mb-4 ring-1 ring-primary/30 shadow-inner animate-pulse">
        <svg class="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
        </svg>
      </div>
    <h3 class="text-xl font-bold text-on-surface mb-2">{t.adminAccess}</h3>
    <p class="text-sm text-on-surface-variant max-w-md mb-6 leading-relaxed">
      {t.adminDescription}
    </p>
    <button
      type="button"
      disabled={loading}
      onclick={() => void loadProtected("check")}
      class="px-8 py-3 rounded-full bg-primary text-on-primary font-medium text-sm shadow-md hover:shadow-lg hover:brightness-105 active:scale-95 transition-all disabled:opacity-50"
    >
      {loading ? t.loading : t.viewNow}
    </button>
  {:else if effectiveReason === "password_required"}
    <div class="w-16 h-16 rounded-2xl bg-amber-500/15 text-amber-500 flex items-center justify-center mb-4 ring-1 ring-amber-500/30 shadow-inner">
      <svg class="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
      </svg>
    </div>
    <h3 class="text-xl font-bold text-on-surface mb-2">{t.passwordTitle}</h3>
    <p class="text-sm text-on-surface-variant max-w-md mb-4 leading-relaxed">
      {#if isPurchased && permissionType === "points_required"}
        {t.passwordAfterPurchase}
      {:else}
        {itemType === "album" ? t.albumPassword : t.postPassword}
      {/if}
    </p>

    {#if passwordHint}
      <div class="mb-4 text-xs text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-xl px-4 py-2 w-full max-w-md">
        <span class="font-semibold">{t.passwordHint}</span> · {passwordHint}
      </div>
    {/if}

    <form onsubmit={handleVerifyPassword} class="w-full max-w-md flex flex-col gap-3">
      <div class="flex flex-col sm:flex-row gap-2">
        <input
          type="password"
          aria-label={t.accessPassword}
          maxlength={accessPasswordLimit}
          bind:value={inputPassword}
          placeholder={t.enterPassword}
          class="flex-1 px-4 py-2.5 rounded-full border border-outline/30 bg-surface-container-low text-on-surface text-sm focus:border-primary focus:outline-none"
        />
        <button
          type="submit"
          disabled={loading}
          class="px-6 py-2.5 rounded-full bg-primary text-on-primary font-medium text-sm shadow-md hover:shadow-lg hover:brightness-105 active:scale-95 transition-all disabled:opacity-50 shrink-0"
        >
          {loading ? t.verifying : t.verifyPassword}
        </button>
      </div>

    </form>

  {:else if effectiveReason === "login_required"}
    <div class="w-16 h-16 rounded-2xl bg-amber-500/15 text-amber-500 flex items-center justify-center mb-4 ring-1 ring-amber-500/30 shadow-inner">
      <svg class="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
      </svg>
    </div>
    <h3 class="text-xl font-bold text-on-surface mb-2">{t.membersOnly}</h3>
    <p class="text-sm text-on-surface-variant max-w-md mb-6 leading-relaxed">
      {itemType === "album" ? t.signInAlbum : t.signInPost}
    </p>
    <div class="flex flex-wrap justify-center items-center gap-3">
      <button
        onclick={() => authStore.openAuthModal("login")}
        class="px-6 py-2.5 rounded-full bg-primary text-on-primary font-medium text-sm shadow-md hover:shadow-lg hover:brightness-105 active:scale-95 transition-all"
      >
        {t.signIn}
      </button>
      {#if mounted && authStore.registrationEnabled}
      <button
        onclick={() => authStore.openAuthModal("register")}
        class="px-6 py-2.5 rounded-full border border-outline/30 text-on-surface hover:bg-surface-container font-medium text-sm transition-all"
      >
        {t.signUp}
      </button>
      {/if}
    </div>
  {:else if effectiveReason === "points_required"}
    <div class="w-16 h-16 rounded-2xl bg-purple-500/15 text-purple-500 flex items-center justify-center mb-4 ring-1 ring-purple-500/30 shadow-inner">
      <svg class="w-8 h-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />
      </svg>
    </div>
    <h3 class="text-xl font-bold text-on-surface mb-2">{t.pointsTitle}</h3>
    <p class="text-sm text-on-surface-variant max-w-md mb-4 leading-relaxed">
      {t.pointsNotice}
    </p>

    <!-- Point balance bar -->
    <div class="w-full bg-surface-container-low/70 border border-outline/10 rounded-2xl p-4 mb-6 flex items-center justify-around text-xs md:text-sm">
      <div class="flex flex-col items-center">
        <span class="text-on-surface-variant">{t.pointsCost}</span>
        <span class="font-bold text-purple-600 dark:text-purple-400 text-lg mt-0.5">{requiredPoints}</span>
      </div>
      <div class="h-8 w-px bg-outline/20"></div>
      <div class="flex flex-col items-center">
        <span class="text-on-surface-variant">{t.pointsBalance}</span>
        <span class="font-bold text-on-surface text-lg mt-0.5">{authStore.user?.points ?? userPoints}</span>
      </div>
    </div>

    {#if !authStore.user}
      <button
        onclick={() => authStore.openAuthModal("login")}
        class="px-8 py-3 rounded-full bg-primary text-on-primary font-medium text-sm shadow-md hover:shadow-lg hover:brightness-105 active:scale-95 transition-all"
      >
        {t.loginToUnlock}
      </button>
    {:else if (authStore.user.points ?? 0) >= requiredPoints}
      <button
        disabled={loading}
        onclick={handleUnlockPoints}
        class="px-8 py-3 rounded-full bg-gradient-to-r from-purple-600 to-indigo-600 text-white font-semibold text-sm shadow-md hover:shadow-purple-500/25 hover:brightness-105 active:scale-95 transition-all disabled:opacity-50"
      >
        {loading ? t.unlocking : t.spendPoints.replace("{points}", String(requiredPoints))}
      </button>
    {:else}
      <div class="flex flex-col sm:flex-row items-center gap-3">
        <button
          onclick={() => authStore.openUserDrawer()}
          class="px-6 py-2.5 rounded-full bg-amber-500 text-on-primary font-medium text-sm shadow-md hover:shadow-amber-500/20 active:scale-95 transition-all"
        >
          {t.earnPoints}
        </button>
      </div>
    {/if}
  {/if}
  {#if errorMsg}
    <div role="alert" class="mt-4 text-xs text-error bg-error/10 border border-error/20 rounded-xl px-4 py-2 w-full">
      {errorMsg}
    </div>
  {/if}
</div>
{/if}

{#if unlocked && hasThread && interaction?.policy !== "off"}
  <div id="comments" data-comment-section>
    <Discussion target={`${itemType}:${postId}`} title={sourceTitle} initial={interaction} />
  </div>
{/if}

<style>
  .unlock-card :is(input, button) { min-height: 44px; min-width: 0; }
  .unlock-card input { font-size: 16px; }
</style>
