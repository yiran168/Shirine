<script lang="ts">
  import { tick, untrack } from "svelte";
  import { userApi } from "../../services/api";
  import { getCurrentLang } from "@i18n/translation";
  import { getUserMenuText, pointUnit } from "@i18n/userMenu";
  import { dialogExit, showModalDialog } from "@utils/modal-dialog";
  import MemberInbox from "./MemberInbox.svelte";
  import AccountSecurity from "./AccountSecurity.svelte";
  import ReadingShelf from "./ReadingShelf.svelte";
  import CommentActivity from "./CommentActivity.svelte";
  import { authStore } from "../../stores/auth";

  const t = getUserMenuText(getCurrentLang());
  let nickname = $state(untrack(() => authStore.user?.nickname || authStore.user?.username || ""));
  let savingName = $state(false);
  let nameError = $state(false);
  let nameSaved = $state(false);
  let nameField = $state<HTMLInputElement>();
  let editButton = $state<HTMLButtonElement>();
  const validName = $derived(nickname.trim().length > 0 && nickname.trim().length <= 64);
  $effect(() => {
    if (authStore.editingNickname && nameField) {
      nameField.focus();
      nameField.select();
    }
  });
  function editName() {
    if (savingName || !authStore.user) return;
    nickname = authStore.user.nickname || authStore.user.username;
    nameError = nameSaved = false;
    authStore.editingNickname = true;
  }
  async function closeEditor() {
    authStore.editingNickname = false;
    nameError = false;
    await tick();
    if (editButton?.isConnected) editButton.focus({ preventScroll: true });
  }
  async function saveName(event: SubmitEvent) {
    event.preventDefault();
    const user = authStore.user;
    if (!user || savingName || !validName) return;
    savingName = true;
    nameError = false;
    try {
      const result = await userApi.updateProfile({ nickname: nickname.trim(), expectedUserId: user.id });
      if (authStore.user !== user) return;
      if (!result.success || result.user?.id !== user.id || !result.user.nickname) {
        nameError = true;
        return;
      }
      // Keep any point, role and avatar changes made during this request.
      user.nickname = result.user.nickname;
      authStore.profileUpdated();
      nameSaved = true;
      if (nameField?.isConnected) await closeEditor();
    } catch {
      nameError = true;
    } finally {
      savingName = false;
    }
  }
  let checkinMsg = $state("");
  let failed = $state(false);
  async function handleCheckin() {
    checkinMsg = "";
    failed = false;
    try {
      const reward = await authStore.checkIn();
      if (reward !== null) checkinMsg = reward === "already"
        ? t.checkedInToday : t.checkinSuccess.replace("{points}", String(reward));
    } catch {
      failed = true;
      checkinMsg = t.checkinFailed;
    }
  }
</script>

{#if authStore.userDrawerOpen && authStore.user}
  <dialog use:showModalDialog out:dialogExit aria-label={t.profile} oncancel={() => authStore.closeUserDrawer()} class="account-modal flex justify-end bg-black/40 backdrop-blur-xs">
    <!-- Click backdrop to close -->
    <button
      type="button"
      class="fixed inset-0 w-full h-full cursor-default"
      onclick={() => authStore.closeUserDrawer()}
      tabindex="-1" aria-hidden="true"
    ></button>

    <!-- Slide Drawer -->
    <div class="account-drawer relative w-full max-w-sm h-full overflow-y-auto bg-surface border-l border-outline/15 shadow-2xl p-6 flex flex-col z-10 transition-transform">
      <!-- Top header with close -->
      <div class="flex items-center justify-between pb-4 border-b border-outline/10">
        <h3 class="text-base font-bold text-on-surface">{t.profile}</h3>
        <button
          onclick={() => authStore.closeUserDrawer()}
          data-dialog-close aria-label={t.close}
          class="w-11 h-11 rounded-full flex items-center justify-center text-on-surface-variant hover:bg-surface-container transition-all"
        >
          <svg class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>

      <!-- User Profile Card -->
      <div class="my-5 flex shrink-0 items-center gap-3">
        <button type="button" aria-label={t.editNickname} title={t.editNickname} onclick={editName}
          class="w-16 h-16 shrink-0 rounded-full cursor-pointer bg-primary/10 border-2 border-primary/30 flex items-center justify-center text-primary text-xl font-bold overflow-hidden shadow-md">
          {#if authStore.user.avatar}
            <img
              src={authStore.user.avatar}
              alt={authStore.user.nickname || authStore.user.username}
              class="w-full h-full object-cover"
              onerror={(e) => {
                const target = e.currentTarget as HTMLImageElement;
                if (target && !target.src.includes('demo-avatar.webp')) {
                  target.src = '/assets/images/demo-avatar.webp';
                }
              }}
            />
          {:else}
            {Array.from(authStore.user.nickname || authStore.user.username)[0]?.toUpperCase()}
          {/if}
        </button>
        <div class="min-w-0 [overflow-wrap:anywhere]">
          <div class="flex flex-wrap items-center gap-2">
            <h4 class="min-w-0 max-w-full text-lg font-bold text-on-surface">{authStore.user.nickname || authStore.user.username}</h4>
            <span class="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider {authStore.user.role === 'superadmin' ? 'bg-purple-500/20 text-purple-600 dark:text-purple-400 border border-purple-500/30' : authStore.user.role === 'admin' ? 'bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 border border-indigo-500/30' : 'bg-surface-container-high text-on-surface-variant'}">
              {authStore.user.role === 'superadmin' ? t.superadmin : authStore.user.role === 'admin' ? t.admin : t.member}
            </span>
          </div>
          <p class="text-xs text-on-surface-variant/80 mt-0.5">@{authStore.user.username}</p>
          {#if !authStore.editingNickname}
            <button type="button" bind:this={editButton} onclick={editName}
              class="m3-state-layer inline-flex items-center min-h-11 gap-1.5 text-sm font-semibold text-primary rounded-lg">
              <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round">
                <path d="m15 5 4 4M4 16 16.5 3.5a2.8 2.8 0 0 1 4 4L8 20l-5 1Z"/>
              </svg>
              {t.editNickname}
            </button>
          {/if}
        </div>
      </div>
      {#if authStore.editingNickname}
        <form class="profile-nickname grid shrink-0 gap-2 pb-5 -mt-2" onsubmit={saveName}>
          <label for="profile-nickname" class="font-semibold text-sm">{t.editNickname}</label>
          <input id="profile-nickname" type="text" autocomplete="nickname" required maxlength="64" dir="auto"
            bind:this={nameField} bind:value={nickname} disabled={savingName} aria-describedby="nickname-public"
            class="min-w-0 w-full text-base min-h-11 px-3 rounded-xl border border-outline/50 bg-surface-container-low focus:outline-primary"
            oninput={() => nameError = false} />
          <p id="nickname-public" class="text-xs text-on-surface-variant">{t.nicknamePublic}</p>
          {#if nameError}<p role="alert" class="text-sm text-error">{t.nicknameFailed}</p>{/if}
          <div class="flex flex-wrap justify-end gap-2">
            <button type="button" onclick={closeEditor} disabled={savingName}
              class="m3-state-layer text-sm min-h-11 px-4 rounded-full">{t.cancel}</button>
            <button type="submit" disabled={savingName || !validName}
              class="m3-state-layer text-sm min-h-11 px-4 bg-primary text-on-primary font-semibold rounded-full disabled:opacity-50">
              {savingName ? t.busy : t.saveNickname}
            </button>
          </div>
        </form>
      {:else if nameSaved}
        <p role="status" class="text-sm mb-5 -mt-3 text-primary">{t.nicknameSaved}</p>
      {/if}

      {#if authStore.user.role === "user"}
      <div class="p-5 rounded-2xl bg-gradient-to-br from-purple-500/10 via-indigo-500/10 to-primary/10 border border-primary/20 shadow-inner mb-6">
        <div class="flex items-center justify-between mb-2">
          <span class="text-xs text-on-surface-variant font-medium">{t.balance}</span>
          <span class="text-xs text-purple-600 dark:text-purple-400 font-semibold">{t.streak.replace("{days}", String(authStore.user.checkinStreak ?? 0))}</span>
        </div>
        <div class="flex items-baseline gap-1">
          <span class="text-3xl font-black text-on-surface tracking-tight">{authStore.user.points}</span>
          <span class="text-xs font-semibold text-on-surface-variant">{pointUnit(getCurrentLang(), authStore.user.points)}</span>
        </div>
      </div>

      <!-- Daily Checkin Action -->
      <div class="mb-6">
        {#if checkinMsg}
          <div role="status" class="mb-3 text-xs text-center font-medium py-2 rounded-xl {failed ? 'text-error bg-error/10' : 'text-primary bg-primary/10'}">
            {checkinMsg}
          </div>
        {/if}

        {#if authStore.user.checkedInToday}
          <button
            disabled
            class="w-full py-3 rounded-2xl bg-surface-container text-on-surface-variant font-medium text-sm border border-outline/10 flex items-center justify-center gap-2 cursor-not-allowed opacity-80"
          >
            <svg class="w-4 h-4 text-emerald-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7" />
            </svg>
            {t.checkedInToday}
          </button>
        {:else}
          <button
            disabled={authStore.checkinLoading}
            onclick={handleCheckin}
            class="w-full py-3 rounded-2xl bg-gradient-to-r from-amber-500 to-orange-500 text-white font-bold text-sm shadow-lg hover:shadow-orange-500/25 active:scale-98 transition-all flex items-center justify-center gap-2"
          >
            <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v13m0-13V6a2 2 0 112 2h-2zm0 0V5.5A2.5 2.5 0 109.5 8H12zm-7 4h14M5 12a2 2 0 110-4h14a2 2 0 110 4M5 12v7a2 2 0 002 2h10a2 2 0 002-2v-7" />
            </svg>
            {authStore.checkinLoading ? t.busy : t.dailyCheckin}
          </button>
        {/if}
      </div>

      {/if}

      {#key authStore.user.id}
        <ReadingShelf uid={authStore.user.id} member={authStore.user.role==="user"} />
        <MemberInbox uid={authStore.user.id} />
        <AccountSecurity userId={authStore.user.id} />
        <CommentActivity />
      {/key}

      <!-- Quick Navigations -->
      <div class="space-y-2 flex-1">
        {#if authStore.user.role === "superadmin" || authStore.user.role === "admin"}
          <a
            href="/admin"
            class="w-full flex items-center justify-between p-3.5 rounded-xl bg-purple-500/10 text-purple-600 dark:text-purple-400 font-semibold text-sm border border-purple-500/20 hover:bg-purple-500/15 transition-all"
          >
            <span class="flex items-center gap-2.5">
              <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
              {t.adminPanel}
            </span>
            <span class="text-xs">→</span>
          </a>
        {/if}
      </div>

      <!-- Logout button -->
      <div class="pt-4 border-t border-outline/10">
        <button
          onclick={() => authStore.logout().catch(err => window.alert(err.message))}
          class="w-full py-2.5 rounded-xl border border-error/20 text-error hover:bg-error/10 font-medium text-sm transition-all flex items-center justify-center gap-2"
        >
          <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
          </svg>
          {t.signOut}
        </button>
      </div>
    </div>
  </dialog>
{/if}
