<script lang="ts">
  import { authStore, initialSession } from "../../stores/auth";
  import { getCurrentLang } from "@i18n/translation";
  import { getPermissionText } from "@i18n/permission";
  import { nextAccessStep } from "@utils/cover-visibility";
  import { focusStyle } from "../../../../shared/cover-focus";
  import { url } from "@utils/url-utils";
  import { accessPasswordLimit } from "../../../../shared/content-access";
  import { postsApi, albumsApi } from "../../services/api";
  import { onDestroy, onMount } from "svelte";
  import LockedPreview from "./LockedPreview.svelte";
  import MarkdownContent from "@components/molecules/MarkdownContent.svelte";
  import { initPostDecryption } from "@utils/post-decryption";
  import { revealReading } from "@utils/reading-view";
  import { prefersReducedMotion } from "@utils/motion";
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
  let passwordField = $state.raw<HTMLInputElement>();
  let verifying = $state(false);
  let checking: Promise<void> | undefined;
  let accessChanged = $state(false);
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
    revealReading(node, "album", postId);
    const hero = node.closest(".album-detail")?.querySelector<HTMLElement>(".album-detail__hero[data-locked]");
    if (!hero) return;
    const image = albumCover ? new Image() : null;
    if (image) {
      image.alt = sourceTitle;
      image.referrerPolicy = "no-referrer";
      image.decoding = "async";
      image.style.objectPosition = focusStyle(albumFocus);
      image.src = url(albumCover);
      hero.prepend(image);
    }
    hero.removeAttribute("data-locked");
    return { destroy() { image?.remove(); hero.setAttribute("data-locked", ""); } };
  }
  let hasMemberBlock = $state(false);
  let authenticated = $state(false);
  let checkedUser = $state<number | null>(null);
  const t = getPermissionText(getCurrentLang());
  let active = true;
  let mounted = $state(false);
  onMount(() => { mounted = true; });
  onDestroy(() => { active = false; });

  const effectiveReason = $derived(nextAccessStep({
    permissionType, lockReason, isAuthenticated: Boolean(authStore.user) || isAuthenticated,
  }));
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
      checking = loadProtected("check");
    }
  });

  async function loadProtected(action: "check" | "password" | "points") {
    if (loading || authStore.reauthorizing || accessChanged) return;
    const field = action === "password" ? passwordField : undefined;
    if (action === "password" && !field) return;
    const viewer = authStore.user?.id;
    const api = itemType === "album" ? albumsApi : postsApi;
    errorMsg = "";
    loading = true;
    try {
      let res;
      if (action === "check") res = await api.recheck(postId, viewer ?? null);
      else if (field) res = await api.verifyPassword(postId, field.value.trim(), viewer ?? null);
      else if (action === "points" && viewer) res = await api.unlock(postId, requiredPoints, viewer);
      else return;
      if (!active || authStore.reauthorizing || viewer !== authStore.user?.id) return;
      const data = res.data ?? res.post ?? res.album ?? res;
      if (data.lockReason) lockReason = data.lockReason;
      if (!res.success) {
        if (res.code === "ACCESS_CHANGED") {
          accessChanged = true;
          return;
        }
        errorMsg = res.code === "INVALID_PASSWORD" ? t.wrongPassword : res.error || t.unavailable;
        return;
      }
      if (field) field.value = "";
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
      if (action !== "check" && !prefersReducedMotion()) {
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

  function passwordForm(form: HTMLFormElement) {
    let pending: AbortController | undefined;
    async function verify(event: Event) {
      event.preventDefault();
      if (verifying || !passwordField) return;
      if (!passwordField.value.trim()) {
        errorMsg = t.enterPassword;
        return;
      }
      const field = passwordField;
      const actor = authStore.user?.id;
      const controller = new AbortController();
      pending = controller;
      const options = { signal: controller.signal, capture: true };
      const cancel = () => controller.abort();
      const timer = window.setTimeout(cancel, 15000);
      verifying = true;
      controller.signal.addEventListener("abort", () => {
        window.clearTimeout(timer);
        if (pending === controller) {
          pending = undefined;
          verifying = false;
        }
      }, { once: true });
      for (const type of ["input", "swup:visit:start", "visibilitychange"]) {
        document.addEventListener(type, cancel, options);
      }
      document.addEventListener("keydown", e => {
        if (e.key === "Escape" || e.key === "Tab") cancel();
      }, options);
      window.addEventListener("pagehide", cancel, options);
      try {
        // The initial session and the access recheck can still be arriving.
        // An early Enter must neither refresh the route nor spend points.
        await initialSession;
        await checking;
        if (controller.signal.aborted || !active || !field.isConnected || field !== passwordField ||
            !field.value.trim() || document.hidden || authStore.reauthorizing || unlocked ||
            (actor && actor !== authStore.user?.id) || effectiveReason !== "password_required") return;
        await loadProtected("password");
      } finally {
        cancel();
      }
    }
    form.addEventListener("submit", verify);
    form.addEventListener("shirine:verify", verify);
    return { destroy() {
      pending?.abort();
      form.removeEventListener("submit", verify);
      form.removeEventListener("shirine:verify", verify);
    } };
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
    <div id="post-cover" class="relative mb-8 rounded-xl overflow-hidden banner-container onload-animation">
      <img class="w-full" src={url(postCover)} alt={sourceTitle} decoding="async" referrerpolicy="no-referrer" />
    </div>
  {/if}
  <div class="my-6 w-full onload-animation prose prose-neutral dark:prose-invert max-w-none text-[var(--on-surface)] leading-relaxed custom-md markdown-content">
    <MarkdownContent content={unlockedContent} canReload onRendered={node => {
      initPostDecryption(node);
      revealReading(node, "post", postId);
    }} />
  </div>
  {#if hasMemberBlock}<MemberContentAccess {authenticated} />{/if}
{:else}
  <div class="unlock-panel" class:unlock-panel--post={itemType === "post"}>
    {#if itemType === "post"}
      <LockedPreview itemType="post" previewId={postId} />
    {/if}
    <div class="unlock-card flex flex-col items-center text-center">
      <div class="unlock-card__symbol" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">
          {#if isAdmin}
            <path d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
          {:else if effectiveReason === "points_required"}
            <path d="m3 9 4-5h10l4 5-9 11L3 9Zm0 0h18m-13 0 4-5 4 5-4 11L8 9Z" />
          {:else}
            <rect x="5" y="10" width="14" height="11" rx="3" />
            <path d="M8 10V7a4 4 0 1 1 8 0v3m-4 4v3" />
          {/if}
        </svg>
      </div>
      {#if accessChanged}
        <p role="status" class="text-sm text-on-surface-variant mb-4">{t.accessChanged}</p>
        <button type="button" onclick={() => location.reload()}
          class="m3-state-layer min-h-11 px-6 rounded-full bg-primary text-on-primary font-medium text-sm">
          {t.reloadFragment}
        </button>
      {:else if isAdmin}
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
        <h3 class="text-xl font-bold text-on-surface mb-2">{t.passwordTitle}</h3>
        <p class="text-sm text-on-surface-variant max-w-md mb-4 leading-relaxed">
          {#if isPurchased && permissionType === "points_required"}
            {t.passwordAfterPurchase}
          {:else}
            {itemType === "album" ? t.albumPassword : t.postPassword}
          {/if}
        </p>

        {#if passwordHint}
          <div class="mb-4 text-xs text-on-secondary-container bg-secondary-container rounded-xl px-4 py-2 w-full max-w-md">
            <span class="font-semibold">{t.passwordHint}</span> · {passwordHint}
          </div>
        {/if}

        <form method="dialog" data-unlock-password use:passwordForm class="w-full max-w-md flex flex-col gap-3">
          <div class="flex flex-col sm:flex-row gap-2">
            <input
              type="password"
              aria-label={t.accessPassword}
              maxlength={accessPasswordLimit}
              bind:this={passwordField}
              placeholder={t.enterPassword}
              class="flex-1 px-4 py-2.5 rounded-full border border-outline/30 bg-surface-container-low text-on-surface text-sm focus:border-primary focus:outline-none"
            />
            <button
              type="submit"
              disabled={verifying}
              class="px-6 py-2.5 rounded-full bg-primary text-on-primary font-medium text-sm shadow-md hover:shadow-lg hover:brightness-105 active:scale-95 transition-all disabled:opacity-50 shrink-0"
            >
              {verifying ? t.verifying : t.verifyPassword}
            </button>
          </div>

        </form>

      {:else if effectiveReason === "login_required"}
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
          {#if !mounted || authStore.registrationEnabled}
            <button
              data-unlock-register
              class:ready={mounted}
              onclick={() => authStore.openAuthModal("register")}
              class="px-6 py-2.5 rounded-full border border-outline/30 text-on-surface hover:bg-surface-container font-medium text-sm transition-all"
            >
              {t.signUp}
            </button>
          {/if}
        </div>
      {:else if effectiveReason === "points_required"}
        <h3 class="text-xl font-bold text-on-surface mb-2">{t.pointsTitle}</h3>
        <p class="text-sm text-on-surface-variant max-w-md mb-4 leading-relaxed">
          {t.pointsNotice}
        </p>

        <!-- Point balance bar -->
        <div class="w-full bg-surface-container-low/70 border border-outline/10 rounded-2xl p-4 mb-6 flex items-center justify-around text-xs md:text-sm">
          <div class="flex flex-col items-center">
            <span class="text-on-surface-variant">{t.pointsCost}</span>
            <span class="font-bold text-primary text-lg mt-0.5">{requiredPoints}</span>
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
            class="px-8 py-3 rounded-full bg-primary text-on-primary font-semibold text-sm shadow-md hover:shadow-lg hover:brightness-105 active:scale-95 transition-all disabled:opacity-50"
          >
            {loading ? t.unlocking : t.spendPoints.replace("{points}", String(requiredPoints))}
          </button>
        {:else}
          <div class="flex flex-col sm:flex-row items-center gap-3">
            <button
              onclick={() => authStore.openUserDrawer()}
              class="px-6 py-2.5 rounded-full bg-primary text-on-primary font-medium text-sm shadow-md hover:shadow-lg active:scale-95 transition-all"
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
  </div>
{/if}

{#if unlocked && hasThread && interaction?.policy !== "off"}
  <div id="comments" data-comment-section>
    <Discussion target={`${itemType}:${postId}`} title={sourceTitle} initial={interaction} />
  </div>
{/if}

<style>
  .unlock-panel {
    position: relative;
    display: grid;
    justify-items: center;
    padding: 1.25rem 0;
    color: var(--on-surface);
    overflow-wrap: anywhere;
  }
  .unlock-panel--post {
    --unlock-surface: color-mix(in srgb, var(--surface) 88%, #a9b6f4);
    overflow: hidden;
    border-radius: var(--shape-corner-l);
    padding: clamp(1.5rem, 5vw, 3.5rem) clamp(0.75rem, 3vw, 2rem);
    margin-block: 0.5rem 1.5rem;
  }
  .unlock-card {
    position: relative;
    width: min(100%, 26rem);
    min-width: 0;
  }
  .unlock-panel--post .unlock-card {
    background: color-mix(in srgb, var(--unlock-surface) 88%, transparent);
    border: 1px solid #ffffff52;
    box-shadow: 0 8px 32px #25284d1c;
    border-radius: var(--shape-corner-l);
    padding: clamp(1.25rem, 3vw, 2rem) clamp(0.875rem, 3vw, 1.75rem);
  }
  .unlock-card__symbol {
    display: grid;
    place-items: center;
    width: 3rem;
    height: 3rem;
    color: var(--on-primary-container);
    background: var(--primary-container);
    border-radius: var(--shape-corner-full);
    margin-bottom: 0.875rem;
  }
  .unlock-card__symbol svg { width: 1.5rem; height: 1.5rem; }
  /* A partial navigation retains the document's registration policy. Use it
     until the account store takes over, so the login button never moves. */
  :global(html[data-registration-enabled="false"]) [data-unlock-register]:not(.ready) { display: none; }
  .unlock-card :is(input, button) { min-height: 44px; min-width: 0; }
  .unlock-card input { font-size: 16px; }
  @media (max-width: 39.99rem) {
    .unlock-panel--post {
      --scene-height: clamp(8.5rem, 36vw, 11rem);
      background: var(--unlock-surface);
      padding: calc(var(--scene-height) - 3.5rem) 1rem 1.5rem;
    }
    .unlock-panel--post :global(.locked-preview) {
      height: var(--scene-height);
      background-position: center bottom;
      mask-image: linear-gradient(to bottom, black 40%, transparent);
    }
    .unlock-panel--post .unlock-card {
      background: transparent;
      border: 0;
      border-radius: 0;
      padding: 0;
      box-shadow: none;
    }
    .unlock-panel--post .unlock-card__symbol {
      box-shadow: 0 0 0 4px color-mix(in srgb, var(--unlock-surface) 60%, transparent);
    }
  }
</style>
