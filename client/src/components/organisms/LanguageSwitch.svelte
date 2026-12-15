<script lang="ts">
  import { browserStorage } from "@utils/browser-storage";
  import { onMount } from "svelte";
  import { navigationMenu } from "@utils/navigation-menu";
  import { SUPPORTED_LANGUAGES, type LanguageOption } from "../../i18n/adminI18n";
  import { getCurrentLang, i18n, setSiteLang } from "../../i18n/translation";
  import I18nKey from "@i18n/i18nKey";
  import { normalizePermissionLang } from "@i18n/permission";

  let open = $state(false);
  let currentLang = $state("zh_CN");

  onMount(() => {
    if (typeof window !== "undefined") {
      currentLang = normalizePermissionLang(getCurrentLang());
      setSiteLang(currentLang);

      const onLangChange = (e: Event) => {
        const detail = (e as CustomEvent).detail;
        if (detail?.lang && detail.lang !== currentLang) {
          currentLang = detail.lang;
        }
      };
      window.addEventListener("shirine-lang-change", onLangChange);
      return () => {
        window.removeEventListener("shirine-lang-change", onLangChange);
      };
    }
  });

  const currentOption = $derived(
    SUPPORTED_LANGUAGES.find((l) => l.code === currentLang) || SUPPORTED_LANGUAGES[0]
  );

  function toggleDropdown() {
    open = !open;
  }

  function selectLanguage(option: LanguageOption) {
    currentLang = option.code;
    open = false;

    if (typeof window !== "undefined") {
      // 1. LocalStorage persistence
      browserStorage.setItem("shirine_lang", option.code);

      // 2. Cookie persistence for SSR
      document.cookie = `shirine_lang=${option.code}; path=/; max-age=31536000; SameSite=Lax`;

      // 3. Document attribute
      document.documentElement.lang = option.code.replace("_", "-");
      document.documentElement.dataset.uiLang = option.code;

      // 4. Update memory runtime
      setSiteLang(option.code);

      // 5. Custom event for client-side components
      window.dispatchEvent(
        new CustomEvent("shirine-lang-change", { detail: { lang: option.code } })
      );

      // 6. Reload to update SSR and static components smoothly
      const url = new URL(window.location.href);
      url.searchParams.set("lang", option.code);
      window.location.href = url.toString();
    }
  }
</script>

<div use:navigationMenu={() => { open = false; }} id="shirine-lang-switch-container" class="relative inline-block text-left shrink-0">
  <button
    type="button"
    onclick={toggleDropdown}
    class="flex items-center gap-1.5 h-10 px-3 rounded-full text-xs font-semibold text-[var(--on-surface)] hover:bg-[var(--surface-container)] hover:text-primary transition-all border border-[var(--outline-variant)]/30 hover:border-primary/40 shadow-xs active:scale-95"
    title={i18n(I18nKey.switchLanguage)}
    aria-label={i18n(I18nKey.switchLanguage) + " · " + currentOption.name}
    aria-expanded={open}
    aria-haspopup="menu"
  >
    <!-- Language / Translate Icon -->
    <svg class="w-4 h-4 text-primary shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 5h12M9 3v2m1.048 9.5A18.022 18.022 0 016.412 9m6.088 9h7M11 21l5-10 5 10M12.751 5C11.783 10.77 8.07 15.61 3 18.129" />
    </svg>
    <span class="tracking-wide">{currentOption.label}</span>
    <svg class="w-3.5 h-3.5 opacity-60 transition-transform duration-200 {open ? 'rotate-180' : ''}" fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7" />
    </svg>
  </button>

  {#if open}
    <div
      class="shirine-dropdown absolute right-0 mt-2 w-44 rounded-2xl bg-[var(--surface-container-highest)] border border-[var(--outline-variant)]/30 shadow-2xl p-1.5 z-[100] animate-fade-in backdrop-blur-xl text-zinc-900 dark:text-zinc-100"
      role="menu"
      aria-label={i18n(I18nKey.switchLanguage)}
    >
      <div class="px-3 py-1.5 text-[11px] font-bold text-zinc-600 dark:text-zinc-400 uppercase tracking-wider border-b border-[var(--outline-variant)]/15 mb-1">
        {i18n(I18nKey.switchLanguage)}
      </div>
      {#each SUPPORTED_LANGUAGES as lang}
        <button
          type="button"
          role="menuitem"
          data-active={currentLang === lang.code ? "true" : undefined}
          onclick={() => selectLanguage(lang)}
          class="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-medium text-left transition-colors !border-0 !shadow-none {currentLang === lang.code ? '!bg-primary/15 !text-primary font-bold' : '!text-zinc-900 dark:!text-zinc-100 hover:!bg-[var(--surface-container)] hover:!text-primary'}"
        >
          <span>{lang.name}</span>
          {#if currentLang === lang.code}
            <svg class="w-4 h-4 text-primary shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M5 13l4 4L19 7" />
            </svg>
          {/if}
        </button>
      {/each}
    </div>
  {/if}
</div>

<style>
  .shirine-dropdown { max-height: calc(100dvh - 5rem); overflow-y: auto; overscroll-behavior: contain; }
  .shirine-dropdown button { min-height: 44px; }
  @media (max-width: 479px) {
    #shirine-lang-switch-container > button { justify-content: center; padding-inline: 0; border: none; box-shadow: none; }
    #shirine-lang-switch-container > button > :is(span, svg:last-child) { display: none; }
    #shirine-lang-switch-container > button > svg:first-child { width: 18px; height: 18px; }
    .shirine-dropdown { right: 50%; translate: 50% 0; }
  }
  @keyframes fadeIn {
    from {
      opacity: 0;
      transform: translateY(-4px) scale(0.98);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }
  .animate-fade-in {
    animation: fadeIn 0.15s cubic-bezier(0.2, 0, 0, 1) forwards;
  }
</style>
