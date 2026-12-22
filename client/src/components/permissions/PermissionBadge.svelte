<script lang="ts">
  import { getCurrentLang } from "@i18n/translation";
  import { listenForUnlock } from "@utils/content-unlock";
  import { onMount } from "svelte";
  import { getPermissionText } from "../../i18n/permission";

  interface Props {
    permissionType?: string;
    type?: string;
    requiredPoints?: number;
    points?: number;
    isUnlocked?: boolean;
    isPurchased?: boolean;
    target?: string;
    class?: string;
    lang?: string;
  }

  let {
    permissionType: pType,
    type,
    requiredPoints: rPoints,
    points,
    isUnlocked = false,
    isPurchased = false,
    target,
    class: className = "",
    lang: propLang
  }: Props = $props();

  const permissionType = $derived(pType || type || "public");
  const requiredPoints = $derived(rPoints ?? points ?? 0);

  let currentLang = $state(getCurrentLang());
  let unlockedLocally = $state(false);
  let purchasedLocally = $state(false);

  onMount(() => listenForUnlock(target, () => { unlockedLocally = true; }, () => { purchasedLocally = true; }));

  onMount(() => {
    if (propLang) return;
    if (typeof window !== "undefined") {
      currentLang = getCurrentLang();
      const onStorage = (e: StorageEvent) => {
        if (e.key === "shirine_lang" && e.newValue) {
          currentLang = e.newValue;
        }
      };
      const onLangChange = (e: Event) => {
        const detail = (e as CustomEvent).detail;
        if (detail?.lang) {
          currentLang = detail.lang;
        }
      };
      window.addEventListener("storage", onStorage);
      window.addEventListener("shirine-lang-change", onLangChange);
      return () => {
        window.removeEventListener("storage", onStorage);
        window.removeEventListener("shirine-lang-change", onLangChange);
      };
    }
  });

  const t = $derived(getPermissionText(propLang || currentLang));
  const pointsBadgeText = $derived(t.badgePointsRequired.replace("{points}", String(requiredPoints)));
</script>

{#if permissionType === "login_required"}
  <span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-primary-container text-on-primary-container {className}">
    <svg aria-hidden="true" class="w-3 h-3 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
    </svg>
    {t.badgeLoginRequired}
  </span>
{:else if permissionType === "points_required"}
  {#if isUnlocked || unlockedLocally || isPurchased || purchasedLocally}
    <span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-tertiary-container text-on-tertiary-container {className}">
      <svg aria-hidden="true" class="w-3 h-3 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7" />
      </svg>
      {isUnlocked || unlockedLocally ? t.badgeUnlocked : t.badgePurchased}
    </span>
  {:else}
    <span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-secondary-container text-on-secondary-container {className}">
      <svg aria-hidden="true" class="w-3 h-3 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="m3 9 4-5h10l4 5-9 11L3 9Zm0 0h18m-13 0 4-5 4 5-4 11L8 9Z" />
      </svg>
      {pointsBadgeText}
    </span>
  {/if}
{/if}
