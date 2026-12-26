<script lang="ts">
  import { canManage, workspaceAccess, type WorkspaceAccess } from "../../../../shared/workspace-access";
  import { adminApi } from "@services/api";
  import type { MemberProps, RecordPage } from "./record-panel";
  import { workspaceText } from "@i18n/workspace";
  import { getAdminText } from "@i18n/adminI18n";
  import { dialogExit, showModalDialog } from "@utils/modal-dialog";

  let {
    adminLang, records, loading, failed, signingOut, errorMsg, showMessage, refresh,
    manager, owner, savingContent, submitContent, search = $bindable(), query, loadUsers, listPager,
  }: MemberProps = $props();

  const at = $derived(getAdminText(adminLang));
  const ui = $derived(at.records);

  type Member = RecordPage<"users">["rows"][number];
  const result = $derived(records?.search === query ? records : undefined);
  const users = $derived(result?.rows ?? []);
  const listBusy = $derived(loading || savingContent || signingOut);
  const rowsLocked = $derived(!manager || listBusy || failed || !result);
  export function changed() { return userPointsModalOpen && !!adjustPointsDelta; }
  export function busy() { return savingContent; }

  const levels = $derived(workspaceText(adminLang));
  let userPointsModalOpen = $state(false);
  let targetUser = $state.raw<Member | null>(null);
  let adjustPointsDelta = $state(0);

  function openAdjustPoints(user: Member) {
    targetUser = user;
    adjustPointsDelta = 0;
    userPointsModalOpen = true;
  }

  async function saveAdjustPoints() {
    const member = targetUser;
    if (!member) return;
    try {
      const res = await adminApi.updateUserPoints(member.id, { delta: adjustPointsDelta });
      if (res.success) {
        showMessage(ui.pointsUpdated.replace("{user}", () => member.username));
        userPointsModalOpen = false;
        await refresh();
      } else {
        showMessage(res.error || ui.pointsFailed, true);
      }
    } catch (err: any) {
      showMessage(err.message, true);
    }
  }

  function levelFor(user: Member): WorkspaceAccess | "owner" | "user" {
    return user.role === "superadmin" ? "owner" : workspaceAccess(user) ?? "user";
  }

  async function changeAccess(user: Member, select: HTMLSelectElement) {
    const next = select.value as WorkspaceAccess | "user";
    const previous = levelFor(user);
    select.value = previous;
    if (previous === "owner" || previous === next || !manager) return;
    if (!confirm(user.username + " · " + levels[previous] + " → " + levels[next] + "\n" + levels.confirm)) return;
    try {
      const res = await adminApi.updateUserRole(user.id, next, previous);
      showMessage(res.success ? levels.done : levels.failed, !res.success);
      await refresh();
    } catch { showMessage(levels.failed, true); }
  }

  async function toggleUserStatus(user: Member) {
    const newStatus = user.status === "banned" ? "active" : "banned";
    const message = newStatus === "banned" ? ui.banConfirm : ui.unbanConfirm;
    if (!confirm(message.replace("{user}", () => user.username))) return;
    try {
      const res = await adminApi.updateUserStatus(user.id, newStatus);
      if (res.success) {
        showMessage(newStatus === "banned" ? ui.banDone : ui.unbanDone);
        await refresh();
      } else {
        showMessage(res.error || ui.actionFailed, true);
      }
    } catch (err: any) {
      showMessage(err.message, true);
    }
  }

  // --- User Deletion Operation ---
  async function handleDeleteUser(user: Member) {
    const message = ui.deleteMemberConfirm.replace("{id}", String(user.id))
      .replace("{user}", () => user.nickname || user.username);
    if (!confirm(message)) return;
    try {
      const res = await adminApi.deleteUser(user.id);
      if (res.success) {
        showMessage(ui.memberDeleted.replace("{user}", () => user.username));
        await refresh();
      } else {
        showMessage(res.error || ui.deleteFailed, true);
      }
    } catch (err: any) {
      showMessage(err.message || ui.requestFailed, true);
    }
  }
</script>

<!-- Users Management -->
<div class="mb-6">
  <h1 class="text-2xl font-bold">{ui.membersTitle}</h1>
  <p class="text-sm text-[var(--on-surface-variant)] mt-2">{levels.hint}</p>
</div>
<form class="member-search flex items-center gap-2 mb-4" onsubmit={event => { event.preventDefault(); if (!savingContent) void loadUsers(1, search.trim()); }}>
  <input type="search" aria-label={ui.memberSearch} placeholder={ui.memberHint} bind:value={search}
    class="min-w-0 flex-1 max-w-sm rounded-xl bg-[var(--surface-container-low)] text-sm px-4 py-3 border border-[var(--outline-variant)]/40" />
  <button type="submit" class="rounded-full bg-primary text-on-primary px-4 py-2.5 text-sm disabled:opacity-60" disabled={listBusy}>
    {listBusy ? ui.loading : ui.search}
  </button>
  {#if query}
    <button type="button" class="text-sm text-primary px-2 py-2.5" disabled={savingContent} onclick={() => { search = ""; void loadUsers(1, ""); }}>{ui.clear}</button>
  {/if}
</form>
<div class="record-list bg-[var(--surface)] border border-[var(--outline-variant)]/30 rounded-2xl overflow-x-auto shadow-sm">
  <table class="admin-record-table w-full min-w-[48rem] text-left text-sm" aria-busy={listBusy}>
    <thead class="bg-[var(--surface-container-low)] border-b border-[var(--outline-variant)]/20 text-xs text-[var(--on-surface-variant)]">
      <tr>
        <th class="px-6 py-3.5">{ui.member}</th>
        <th class="px-4 py-3.5">{levels.access}</th>
        <th class="px-4 py-3.5">{ui.balance}</th>
        <th class="px-4 py-3.5">{ui.streak}</th>
        <th class="px-4 py-3.5">{at.status}</th>
        <th class="px-6 py-3.5 text-right">{at.actions}</th>
      </tr>
    </thead>
    <tbody class="divide-y divide-[var(--outline-variant)]/10">
      {#each users as user (user.id)}
        <tr class="hover:bg-[var(--surface-container-lowest)] transition-colors">
          <td class="px-6 py-4 flex items-center gap-3">
            <img src={user.avatar || "/assets/avatars/frieren.webp"} alt={user.username} class="w-8 h-8 rounded-full object-cover" />
            <div>
              <span class="font-semibold block">{user.nickname || user.username}</span>
              <span class="text-xs text-[var(--on-surface-variant)]">{user.email || user.username}</span>
            </div>
          </td>
          <td class="px-4 py-4 text-xs">
            <span class="px-2 py-0.5 rounded-full font-bold {user.role === 'superadmin' ? 'bg-purple-500/15 text-purple-600' : user.role === 'admin' ? 'bg-primary/15 text-primary' : 'bg-[var(--surface-container)] text-[var(--on-surface-variant)]'}">
              {levels[levelFor(user)]}
            </span>
          </td>
          <td data-label={ui.points} class="px-4 py-4 text-xs font-bold text-purple-600 dark:text-purple-400">
            {user.role === "user" ? ui.memberPoints.replace("{count}", String(user.points)) : ui.notApplicable}
          </td>
          <td data-label={ui.streak} class="px-4 py-4 text-xs text-[var(--on-surface-variant)]">
            {user.role === "user" ? ui.days.replace("{count}", String(user.checkinStreak ?? user.checkinCount ?? 0)) : ui.notApplicable}
          </td>
          <td class="px-4 py-4 text-xs">
            {#if user.status === 'banned'}
              <span class="px-2 py-0.5 rounded bg-error/10 text-error font-medium">{ui.banned}</span>
            {:else}
              <span class="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-600 font-medium">{ui.active}</span>
            {/if}
          </td>
          <td class="px-6 py-4 text-right space-x-2">
            {#if user.role === 'user'}
              <button disabled={rowsLocked} onclick={() => openAdjustPoints(user)} class="text-primary font-medium text-xs hover:underline">{ui.adjustPoints}</button>
            {/if}
            {#if user.role !== 'superadmin' && (owner || !canManage(user))}
              <select aria-label={levels.access + " · " + user.username} disabled={rowsLocked}
                class="min-h-11 max-w-full rounded-lg border border-[var(--outline-variant)] px-2 bg-[var(--surface)] text-sm"
                value={levelFor(user)} onchange={event => { const select = event.currentTarget; void submitContent(() => changeAccess(user, select)); }}>
                <option value="user">{levels.user}</option>
                <option value="read">{levels.read}</option>
                <option value="edit">{levels.edit}</option>
                {#if owner}<option value="manage">{levels.manage}</option>{/if}
              </select>
            {/if}
            {#if user.role !== 'superadmin' && (owner || user.role !== 'admin')}
              <button disabled={rowsLocked} onclick={() => submitContent(() => toggleUserStatus(user))} class="text-error font-medium text-xs hover:underline">
                {user.status === 'banned' ? ui.unban : ui.ban}
              </button>
            {/if}
            {#if user.status === 'banned' && user.role !== 'superadmin' && (owner || user.role !== 'admin')}
              <button disabled={rowsLocked} onclick={() => submitContent(() => handleDeleteUser(user))} class="text-rose-600 font-bold text-xs hover:underline">
                {ui.deleteMember}
              </button>
            {/if}
          </td>
        </tr>
      {:else}
        {#if !listBusy && !failed}
          <tr><td colspan="6" class="py-8 text-center text-sm text-[var(--on-surface-variant)]">{query ? ui.noMembersMatch : ui.noMembers}</td></tr>
        {/if}
      {/each}
    </tbody>
  </table>
</div>
{@render listPager(result?.page ?? 1, result?.pages ?? 1, page => loadUsers(page, query))}

<!-- Adjust Points Modal -->
{#if userPointsModalOpen && targetUser}
  <dialog use:showModalDialog out:dialogExit data-record-dialog class="admin-modal" closedby="any"
    oncancel={e => { e.preventDefault(); if (!listBusy) userPointsModalOpen = false; }}
    aria-label={ui.adjustTitle}
  >
    {#if errorMsg}<p class="modal-error" role="alert">{errorMsg}</p>{/if}
    <div class="bg-white dark:bg-zinc-900 bg-[var(--surface)] border border-[var(--outline-variant)]/40 rounded-3xl p-6 w-full max-w-sm shadow-2xl">
      <h3 class="text-lg font-bold mb-1">{ui.adjustTitle}</h3>
      <p class="text-xs text-[var(--on-surface-variant)] mb-4">
        <strong class="text-[var(--on-surface)]">{targetUser.username}</strong> · {ui.balance} {targetUser.points}
      </p>
      <div class="mb-4">
        <label for="config-adjust-points-delta" class="text-xs font-semibold block mb-1">{ui.adjustHint}</label>
        <input id="config-adjust-points-delta"
          type="number"
          bind:value={adjustPointsDelta} disabled={listBusy}
          placeholder={ui.adjustExample}
          class="w-full px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm font-bold outline-none"
        />
      </div>
      <div class="record-footer flex items-center justify-end gap-2">
        <button data-dialog-close disabled={listBusy} onclick={() => (userPointsModalOpen = false)} class="px-4 py-2 rounded-full border border-[var(--outline-variant)]/40 text-xs hover:bg-[var(--surface-container)]">{at.cancel}</button>
        <button disabled={listBusy || !Number.isSafeInteger(adjustPointsDelta) || !adjustPointsDelta} aria-busy={savingContent} onclick={() => submitContent(saveAdjustPoints)} class="px-5 py-2 rounded-full bg-primary text-on-primary text-xs font-semibold">{ui.adjustConfirm}</button>
      </div>
    </div>
  </dialog>
{/if}
