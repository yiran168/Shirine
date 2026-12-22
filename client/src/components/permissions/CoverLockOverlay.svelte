<script lang="ts">
  import { getCurrentLang } from "@i18n/translation";
  import { listenForUnlock } from "@utils/content-unlock";
  import { onMount } from "svelte";
  import LockedPreview from "./LockedPreview.svelte";
  import { getPermissionText } from "../../i18n/permission";

  interface Props {
    previewId?: string | number;
    itemType?: "album" | "post";
    permissionType?: string;
    type?: string;
    requiredPoints?: number;
    points?: number;
    isUnlocked?: boolean;
    isPurchased?: boolean;
    target?: string;
    lang?: string;
    class?: string;
  }

  let {
    previewId = 0,
    itemType = "post",
    permissionType: pType,
    type,
    requiredPoints: rPoints,
    points,
    isUnlocked = false,
    isPurchased = false,
    target,
    lang: propLang,
    class: className = "",
  }: Props = $props();

  const permissionType = $derived(pType || type || "public");
  const requiredPoints = $derived(rPoints ?? points ?? 0);

  let currentLang = $state(getCurrentLang());
  let unlockedLocally = $state(false);
  let purchasedLocally = $state(false);

  onMount(() => listenForUnlock(target, () => { unlockedLocally = true; }, () => { purchasedLocally = true; }));

  onMount(() => {
    if (propLang) return;
    currentLang = getCurrentLang();
    const onStorage = (e: StorageEvent) => {
      if (e.key === "shirine_lang" && e.newValue) currentLang = e.newValue;
    };
    const onLangChange = (e: Event) => {
      const lang = (e as CustomEvent).detail?.lang;
      if (lang) currentLang = lang;
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener("shirine-lang-change", onLangChange);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("shirine-lang-change", onLangChange);
    };
  });

  const t = $derived(getPermissionText(propLang || currentLang));
  const pointsText = $derived(t.overlayPointsRequired.replace("{points}", String(requiredPoints)));
  const showPoints = $derived(permissionType === "points_required" && !isPurchased && !purchasedLocally);
  const label = $derived(permissionType === "login_required"
    ? t.overlayLoginRequired : showPoints ? pointsText : t.overlayPasswordRequired);
</script>

{#if !isUnlocked && !unlockedLocally}
  <div class="cover-lock {className}" class:cover-lock--post={itemType === "post"}>
    <LockedPreview {itemType} {previewId} />
    <span class="cover-lock__badge">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">
        {#if showPoints}
          <path d="m3 9 4-5h10l4 5-9 11L3 9Zm0 0h18m-13 0 4-5 4 5-4 11L8 9Z" />
        {:else}
          <rect x="5" y="10" width="14" height="11" rx="3" />
          <path d="M8 10V7a4 4 0 1 1 8 0v3m-4 4v3" />
        {/if}
      </svg>
      <span class:sr-only={itemType === "post"}>{label}</span>
    </span>
  </div>
{/if}

<style>
  .cover-lock {
    position: absolute;
    inset: 0;
    z-index: 1;
    display: grid;
    place-items: center;
    padding: 0.75rem;
    pointer-events: none;
    user-select: none;
  }
  .cover-lock__badge {
    position: relative;
    display: inline-flex;
    gap: 0.4rem;
    align-items: center;
    padding: 0.58rem 0.96rem;
    border: 1px solid #ffffff61;
    border-radius: var(--shape-corner-full);
    background: color-mix(in srgb, var(--surface) 84%, transparent);
    color: var(--on-surface);
    box-shadow: 0 3px 18px #26274c1c;
    font: var(--m3e-type-label-large);
    text-align: center;
    overflow-wrap: anywhere;
  }
  .cover-lock__badge svg {
    flex-shrink: 0;
    color: var(--primary);
  }
  .cover-lock--post .cover-lock__badge {
    padding: 0.75rem;
    margin-inline-start: var(--locked-badge-offset, 0);
  }
</style>
