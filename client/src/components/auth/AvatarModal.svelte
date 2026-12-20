<script lang="ts">
  import { getCurrentLang } from "@i18n/translation";
  import { dialogExit, showModalDialog } from "@utils/modal-dialog";
  import { onMount } from "svelte";
  import presetAvatars from "../../data/avatar-presets.json";
  import { authStore } from "../../stores/auth";
  import { userApi } from "../../services/api";
  import { getUserMenuText } from "../../i18n/userMenu";

  const open = $derived(authStore.avatarModalOpen);
  function onClose() { authStore.avatarModalOpen = false; }

  const avatars = presetAvatars;
  let selectedUrl = $state("");
  let saving = $state(false);
  let error = $state("");
  let currentLang = $state(getCurrentLang());
  onMount(() => {
    const sync = () => { currentLang = getCurrentLang(); };
    sync();
    window.addEventListener("shirine-lang-change", sync);
    return () => window.removeEventListener("shirine-lang-change", sync);
  });

  $effect(() => {
    if (open && authStore.user) {
      selectedUrl = authStore.user.avatar || "";
    } else {
      error = "";
    }
  });

  const t = $derived(getUserMenuText(currentLang));
  const selectedAvatar = $derived(avatars.find(avatar => avatar.url === selectedUrl));

  async function handleSelect(url: string) {
    if (saving || url === selectedUrl || !authStore.user) return;
    const userId = authStore.user.id;
    error = "";
    saving = true;
    try {
      const res = await userApi.updateProfile({ avatar: url, expectedUserId: userId });
      if (!res.success) throw new Error(res.error || t.avatarError);
      if (authStore.user?.id === userId) {
        selectedUrl = url;
        authStore.user.avatar = url;
        authStore.profileUpdated();
      }
    } catch (err) {
      if (open && authStore.user?.id === userId) error = err instanceof Error ? err.message : t.avatarError;
    } finally {
      saving = false;
    }
  }

</script>

{#if open}
  <dialog use:showModalDialog out:dialogExit aria-label={t.selectAvatar} oncancel={onClose}
    class="account-modal flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
    <!-- Click backdrop to close -->
    <button
      type="button"
      tabindex="-1"
      aria-hidden="true"
      class="fixed inset-0 w-full h-full cursor-default"
      onclick={onClose}
    ></button>

    <!-- Modal Box: Semi-transparent frosted glass centered in viewport -->
    <div class="relative w-full max-w-2xl max-h-[85dvh] bg-white/85 dark:bg-zinc-900/90 backdrop-blur-xl border border-white/20 dark:border-white/10 rounded-3xl shadow-2xl p-6 md:p-8 flex flex-col z-10 overflow-hidden">
      <!-- Header -->
      <div class="flex items-center justify-between pb-4 border-b border-outline/10">
        <div>
          <h3 class="text-lg font-bold text-on-surface">{t.selectAvatar}</h3>
          <p class="text-xs text-on-surface-variant mt-0.5">{t.avatarHint}</p>
        </div>
        <button
          data-dialog-close
          onclick={onClose}
          aria-label={t.close}
          class="w-[44px] h-[44px] shrink-0 rounded-full flex items-center justify-center text-on-surface-variant hover:bg-surface-container transition-all"
        >
          <svg class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>

      {#if error}<p role="alert" class="text-error text-sm mt-3">{error}</p>{/if}
      <!-- Avatar Grid -->
      <div aria-busy={saving} class="flex-1 overflow-y-auto py-5 pr-1 grid grid-cols-3 sm:grid-cols-5 gap-2 sm:gap-3.5 custom-scrollbar">
        {#each avatars as av}
          {@const isSelected = selectedUrl === av.url}
          <button
            type="button"
            aria-disabled={saving}
            aria-pressed={isSelected}
            title={`${av.name} · ${av.series}`}
            onclick={() => handleSelect(av.url)}
            class="group relative flex flex-col items-center p-1.5 sm:p-2 rounded-2xl border transition-all duration-200 {isSelected ? 'border-primary bg-primary/10 shadow-md ring-2 ring-primary/30' : 'border-outline/15 hover:border-outline/40 hover:bg-surface-container'}"
          >
            <div class="relative w-14 h-14 sm:w-20 sm:h-20 rounded-full overflow-hidden shadow-sm bg-surface-container-high transition-transform duration-200 group-hover:scale-105">
              <img
                src={av.thumbUrl || av.url}
                alt=""
                class="w-full h-full object-cover"
                loading="lazy"
                onerror={(e) => {
                  const target = e.currentTarget as HTMLImageElement;
                  if (target && !target.src.includes('demo-avatar.webp')) {
                    target.src = '/assets/images/demo-avatar.webp';
                  }
                }}
              />
              {#if isSelected}
                <div class="absolute inset-0 bg-primary/25 flex items-center justify-center backdrop-blur-[1px]">
                  <div class="w-6 h-6 rounded-full bg-primary text-white flex items-center justify-center shadow">
                    <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M5 13l4 4L19 7" />
                    </svg>
                  </div>
                </div>
              {/if}
            </div>
            <span class="text-[11px] font-medium text-on-surface mt-2 text-center line-clamp-1 group-hover:text-primary transition-colors">
              {av.name}
            </span>
            <span class="text-[10px] text-on-surface-variant text-center line-clamp-1">{av.series}</span>
          </button>
        {/each}
      </div>

      <!-- Footer -->
      <div class="pt-4 border-t border-outline/10 flex items-center justify-between">
        <span role="status" class="text-xs text-on-surface-variant">
          {#if saving}
            <span class="inline-flex items-center gap-1.5 text-primary">
              <svg class="animate-spin w-3.5 h-3.5" fill="none" viewBox="0 0 24 24">
                <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
                <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
              </svg>
              {t.avatarSaving}
            </span>
          {:else}
            {#if selectedAvatar}{t.currentAvatar} · {selectedAvatar.name}{/if}
          {/if}
        </span>
        <button
          onclick={onClose}
          disabled={saving}
          class="px-5 py-2 min-h-[44px] shrink-0 rounded-xl bg-primary text-on-primary font-semibold text-xs shadow hover:brightness-105 active:scale-95 transition-all"
        >
          {t.confirm}
        </button>
      </div>
    </div>
  </dialog>
{/if}
