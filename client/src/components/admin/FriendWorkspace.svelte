<script lang="ts">
  import { untrack } from "svelte";
  import { configApi, friendsApi } from "@services/api";
  import type { FriendInfo } from "@utils/admin-records";
  import type { FriendDto } from "../../../../shared/dto";
  import type { RecordProps } from "./record-panel";
  import { dialogExit, showModalDialog } from "@utils/modal-dialog";
  import { getAdminText } from "@i18n/adminI18n";
  import FriendReturn from "./FriendReturn.svelte";

  let {
    adminLang, records, loading, failed, signingOut, savingContent,
    submitContent, errorMsg, showMessage, refresh,
  }: RecordProps<"friends"> = $props();

  const at = $derived(getAdminText(adminLang));
  const ui = $derived(at.records);
  const friends = $derived(records?.rows ?? []);
  const friendSettingsReady = $derived(!!records?.info && !failed && !loading);
  const locked = $derived(failed || loading || signingOut || savingContent);
  let returnPanel = $state<FriendReturn>();
  let editingFriend = $state.raw<FriendDto | null>(null);
  let returning = $state<{id:number;name:string;reviewVersion:number} | null>(null);
  let friendModalOpen = $state(false);
  let friendForm = $state({
    id: 0,
    name: "",
    url: "",
    avatar: "",
    desc: "",
    status: "approved",
  });

  const defaults: FriendInfo = {
    name: "Shirine",
    url: "https://github.com/yiran168/Shirine",
    avatar: "/assets/images/demo-avatar.webp",
    desc: "The rain remembers what the sky forgot to say.",
  };
  let friendApplyInfo = $state({ ...defaults });
  let initial = JSON.stringify(defaults);
  let original = "";
  function infoChanged() { return JSON.stringify(friendApplyInfo) !== initial; }

  export function busy() { return savingContent || !!returnPanel?.busy(); }
  export function changed() {
    return infoChanged() || !!returnPanel?.changed() || (friendModalOpen && original !== JSON.stringify(friendForm));
  }
  $effect(() => {
    const info = records?.info;
    if (!info || untrack(infoChanged)) return;
    friendApplyInfo = { ...defaults, ...info };
    initial = JSON.stringify({ ...defaults, ...info });
  });
  function closeFriend() {
    if (savingContent) return;
    if (original === JSON.stringify(friendForm) || confirm(at.discardEdits)) friendModalOpen = false;
  }
  function returnFriend(friend: FriendDto) {
    if (friend.reviewVersion == null) return;
    returning = { id: friend.id, name: friend.name, reviewVersion: friend.reviewVersion };
  }

  function openNewFriendModal() {
    editingFriend = null;
    friendForm = {
      id: 0,
      name: "",
      url: "",
      avatar: "",
      desc: "",
      status: "approved",
    };
    original = JSON.stringify(friendForm);
    friendModalOpen = true;
  }

  function openEditFriendModal(friend: FriendDto) {
    editingFriend = friend;
    friendForm = {
      id: friend.id,
      name: friend.name,
      url: friend.url,
      avatar: friend.avatar,
      desc: friend.desc || "",
      status: friend.status || (friend.accepted === 1 ? "approved" : "pending"),
    };
    original = JSON.stringify(friendForm);
    friendModalOpen = true;
  }

  async function saveFriend() {
    if (!friendForm.name.trim() || !friendForm.url.trim() || !friendForm.avatar.trim()) {
      showMessage(ui.friendRequired, true);
      return;
    }
    const payload = {
      name: friendForm.name.trim(),
      url: friendForm.url.trim(),
      avatar: friendForm.avatar.trim(),
      desc: friendForm.desc.trim(),
      status: friendForm.status,
      accepted: friendForm.status === "approved" ? 1 : 0,
    };
    try {
      if (editingFriend) {
        const res = await friendsApi.update(editingFriend.id, { ...payload, reviewVersion: editingFriend.reviewVersion });
        if (res.success) {
          showMessage(ui.friendSaved);
          friendModalOpen = false;
          await refresh();
        } else {
          showMessage(res.error || ui.saveFailed, true);
        }
      } else {
        const res = await friendsApi.create(payload);
        if (res.success) {
          showMessage(ui.friendAdded);
          friendModalOpen = false;
          await refresh();
        } else {
          showMessage(res.error || ui.saveFailed, true);
        }
      }
    } catch (err: any) {
      showMessage(err.message, true);
    }
  }

  async function approveFriend(id: number) {
    try {
      const res = await friendsApi.update(id, { status: "approved", accepted: 1, reviewVersion: friends.find(f => f.id === id)?.reviewVersion });
      if (res.success) {
        showMessage(ui.friendApproved);
        await refresh();
      } else {
        showMessage(res.error || ui.actionFailed, true);
      }
    } catch (err: any) {
      showMessage(err.message, true);
    }
  }

  async function deleteFriend(id: number) {
    if (!confirm(ui.friendDeleteConfirm)) return;
    try {
      const res = await friendsApi.delete(id);
      if (res.success) {
        showMessage(ui.friendDeleted);
        await refresh();
      } else {
        showMessage(res.error || ui.deleteFailed, true);
      }
    } catch (err: any) {
      showMessage(err.message, true);
    }
  }

  // --- Friend Apply Info Operation ---
  async function saveFriendApplyInfo() {
    if (!friendSettingsReady) return showMessage(ui.siteLoadFirst, true);
    try {
      const fields = { ...friendApplyInfo };
      const res = await configApi.updateSite({ friendApplyInfo: fields });
      if (res.success) {
        initial = JSON.stringify(fields);
        showMessage(ui.siteSaved);
      } else {
        showMessage(res.error || ui.saveFailed, true);
      }
    } catch (err: any) {
      showMessage(err.message, true);
    }
  }
</script>

<!-- Friends Links Management -->
<div class="record-heading mb-6">
  <div>
    <h1 class="text-2xl font-bold">{ui.friendTitle}</h1>
    <p class="text-xs text-[var(--on-surface-variant)] mt-1">{ui.friendIntro}</p>
  </div>
  <button
    disabled={locked} onclick={openNewFriendModal}
    class="px-4 py-2 rounded-full bg-primary text-on-primary text-xs font-semibold shadow hover:brightness-105 flex items-center gap-1.5 transition-all active:scale-98"
  >
    <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4"/></svg>
    <span>{ui.newFriend}</span>
  </button>
</div>

<!-- Friend Apply Info Configuration -->
<div class="friend-profile p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm mb-6">
  <div class="profile-heading mb-2">
    <h2 class="text-base font-bold">{ui.siteProfile}</h2>
    <button
      type="button"
      disabled={locked || !friendSettingsReady} onclick={() => submitContent(saveFriendApplyInfo)}
      class="px-4 py-1.5 rounded-lg bg-primary text-on-primary text-xs font-semibold hover:brightness-105 transition-all flex items-center gap-1 shadow"
    >
      {ui.saveProfile}
    </button>
  </div>
  <p class="text-xs text-[var(--on-surface-variant)] mb-4">{ui.siteIntro}</p>

  <div inert={!friendSettingsReady || savingContent} class="friend-fields grid gap-3">
    <div>
      <label for="config-site-friend-apply-info-name" class="text-xs text-[var(--on-surface-variant)] block font-medium mb-1.5">{ui.siteName}</label>
      <input id="config-site-friend-apply-info-name"
        type="text"
        bind:value={friendApplyInfo.name}
        placeholder={ui.siteExample}
        class="w-full px-3 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-xs font-bold outline-none"
      />
    </div>
    <div>
      <label for="config-site-friend-apply-info-url" class="text-xs text-[var(--on-surface-variant)] block font-medium mb-1.5">{ui.siteUrl}</label>
      <input id="config-site-friend-apply-info-url"
        type="text"
        bind:value={friendApplyInfo.url}
        placeholder="https://..."
        class="w-full px-3 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-xs outline-none font-mono"
      />
    </div>
    <div>
      <label for="config-site-friend-apply-info-avatar" class="text-xs text-[var(--on-surface-variant)] block font-medium mb-1.5">{ui.siteAvatar}</label>
      <input id="config-site-friend-apply-info-avatar"
        type="text"
        bind:value={friendApplyInfo.avatar}
        placeholder="/assets/images/demo-avatar.webp"
        class="w-full px-3 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-xs outline-none"
      />
    </div>
    <div>
      <label for="config-site-friend-apply-info-desc" class="text-xs text-[var(--on-surface-variant)] block font-medium mb-1.5">{ui.siteDescription}</label>
      <input id="config-site-friend-apply-info-desc"
        type="text"
        bind:value={friendApplyInfo.desc}
        placeholder={ui.siteHint}
        class="w-full px-3 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-xs outline-none"
      />
    </div>
  </div>
</div>

<div class="record-list bg-[var(--surface)] border border-[var(--outline-variant)]/30 rounded-2xl overflow-x-auto shadow-sm">
  <table class="admin-record-table w-full min-w-[40rem] text-left text-sm">
    <thead class="bg-[var(--surface-container-low)] border-b border-[var(--outline-variant)]/20 text-xs text-[var(--on-surface-variant)]">
      <tr>
        <th class="px-6 py-3.5">{ui.friendHeading}</th>
        <th class="px-4 py-3.5">{ui.url}</th>
        <th class="px-4 py-3.5">{at.status}</th>
        <th class="px-6 py-3.5 text-right">{at.actions}</th>
      </tr>
    </thead>
    <tbody class="divide-y divide-[var(--outline-variant)]/10">
      {#each friends as friend (friend.id)}
        <tr class="hover:bg-[var(--surface-container-lowest)] transition-colors">
          <td class="px-6 py-4 flex items-center gap-3">
            <img src={friend.avatar} referrerpolicy="no-referrer" loading="lazy" alt={friend.name} class="w-8 h-8 rounded-full object-cover bg-surface" />
            <div>
              <span class="font-semibold text-[var(--on-surface)] block">{friend.name}</span>
              <span class="text-xs text-[var(--on-surface-variant)]">{friend.desc || ui.noDescription}</span>
            </div>
          </td>
          <td class="px-4 py-4 text-xs">
            <a href={friend.url} target="_blank" rel="noopener noreferrer" class="text-primary hover:underline">{friend.url}</a>
          </td>
          <td class="px-4 py-4 text-xs">
            {#if friend.status === 'approved' || friend.accepted === 1}
              <span class="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-600 font-medium">{ui.approved}</span>
            {:else if friend.status === "returned"}
              <span class="text-primary">{at.composer.friendReturned}</span>
              <details class="mt-1 max-w-56 whitespace-pre-wrap break-words"><summary>{at.composer.friendReason}</summary>{friend.returnReason}</details>
            {:else}
              <span class="px-2 py-0.5 rounded bg-amber-500/10 text-amber-500 font-medium">{at.inbox.pending}</span>
            {/if}
          </td>
          <td class="px-6 py-4 text-right space-x-2">
            {#if friend.status !== "returned"}
              <button disabled={locked} onclick={() => openEditFriendModal(friend)} class="m3-state-layer rounded-xl min-h-11 px-2 text-primary font-medium text-xs">{at.edit}</button>
              {#if friend.status === "pending"}
                <button disabled={locked} onclick={() => submitContent(() => approveFriend(friend.id))} class="m3-state-layer rounded-xl min-h-11 px-2 text-primary font-medium text-xs">{ui.approve}</button>
                {#if friend.canReturn && friend.reviewVersion != null}
                  <button type="button" disabled={locked} onclick={() => returnFriend(friend)} class="m3-state-layer rounded-xl min-h-11 px-2 text-primary font-medium text-xs">{at.composer.friendReturn}</button>
                {/if}
              {/if}
            {/if}
            <button disabled={locked} onclick={() => submitContent(() => deleteFriend(friend.id))} class="text-error font-medium text-xs hover:underline">{at.delete}</button>
          </td>
        </tr>
      {:else}
        {#if !loading && !failed}
          <tr><td colspan="4" class="record-empty">{ui.emptyFriends}</td></tr>
        {/if}
      {/each}
    </tbody>
  </table>
</div>

<!-- Friend Modal -->
{#if returning}
  <FriendReturn bind:this={returnPanel} lang={adminLang} record={returning} close={saved => {
    returning = null;
    if (saved) { showMessage(at.composer.friendReturned); void refresh(); }
  }}/>
{/if}

{#if friendModalOpen}
  <dialog use:showModalDialog out:dialogExit data-record-dialog class="admin-modal" closedby="any"
    oncancel={e => { e.preventDefault(); closeFriend(); }}
    aria-label={editingFriend ? ui.editFriend : ui.newFriend}
  >
    {#if errorMsg}<p class="modal-error" role="alert">{errorMsg}</p>{/if}
    <div class="bg-white dark:bg-zinc-900 bg-[var(--surface)] border border-[var(--outline-variant)]/40 rounded-3xl p-6 w-full max-w-md shadow-2xl">
      <div class="flex items-center justify-between pb-4 border-b border-[var(--outline-variant)]/20">
        <h2 class="text-xl font-bold">{editingFriend ? ui.editFriend : ui.newFriend}</h2>
        <button type="button" aria-label={at.cancel} data-dialog-close disabled={savingContent} onclick={closeFriend} class="inline-flex items-center justify-center min-h-11 min-w-11 rounded-lg hover:bg-[var(--surface-container)] text-[var(--on-surface-variant)]">
          <svg class="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/></svg>
        </button>
      </div>

      <div inert={savingContent} class="py-4 space-y-4">
        <div>
          <label for="config-friend-form-name" class="text-xs font-semibold block mb-1">{ui.friendName} *</label>
          <input id="config-friend-form-name"
            type="text"
            bind:value={friendForm.name}
            placeholder={ui.siteExample}
            class="w-full px-3.5 py-2 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none"
          />
        </div>

        <div>
          <label for="config-friend-form-url" class="text-xs font-semibold block mb-1">{ui.friendUrl} *</label>
          <input id="config-friend-form-url"
            type="text"
            bind:value={friendForm.url}
            placeholder="https://example.com"
            class="w-full px-3.5 py-2 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none font-mono"
          />
        </div>

        <div>
          <label for="config-friend-form-avatar" class="text-xs font-semibold block mb-1">{ui.friendAvatar} *</label>
          <input id="config-friend-form-avatar"
            type="text"
            bind:value={friendForm.avatar}
            placeholder="https://example.com/avatar.png"
            class="w-full px-3.5 py-2 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none font-mono"
          />
        </div>

        <div>
          <label for="config-friend-form-desc" class="text-xs font-semibold block mb-1">{ui.siteDescription}</label>
          <textarea id="config-friend-form-desc"
            bind:value={friendForm.desc}
            rows="2"
            placeholder={ui.siteHint}
            class="w-full p-3 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none"
          ></textarea>
        </div>

        <div>
          <label for="config-friend-form-status" class="text-xs font-semibold block mb-1">{ui.reviewState}</label>
          <select id="config-friend-form-status"
            bind:value={friendForm.status}
            class="w-full px-3.5 py-2 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none"
          >
            <option value="approved">{ui.approved}</option>
            <option value="pending">{at.inbox.pending}</option>
          </select>
        </div>
      </div>

      <div class="record-footer pt-4 border-t border-[var(--outline-variant)]/20 flex items-center justify-end gap-3">
        <button disabled={savingContent} onclick={closeFriend} class="px-5 py-2 rounded-full border border-[var(--outline-variant)]/40 text-xs font-medium hover:bg-[var(--surface-container)]">{at.cancel}</button>
        <button disabled={locked} aria-busy={savingContent} onclick={() => submitContent(saveFriend)} class="px-6 py-2 rounded-full bg-primary text-on-primary text-xs font-semibold shadow hover:brightness-105">{ui.saveFriend}</button>
      </div>
    </div>
  </dialog>
{/if}
