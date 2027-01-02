<script lang="ts">
  import RecordResume from "./RecordResume.svelte";
  let recovery = $state<RecordResume>();
  import { publicationCheck } from "./editions/preflight";
  const check=publicationCheck();
  import { onDestroy, onMount } from "svelte";
  import type { AlbumDetailDto, AlbumPhotoDto, AlbumIndexDto } from "../../../../shared/dto";
  import type { AlbumProps } from "./record-panel";
  import { albumsApi } from "@services/api";
  import { editorMediaPath } from "@utils/media-library";
  import { workspaceText } from "@i18n/workspace";
  import { dialogExit, showModalDialog } from "@utils/modal-dialog";
  import UploadReview from "./UploadReview.svelte";
  import { editingUploads,type RecentUpload } from "@services/session-uploads";
  import CoverFocus from "./CoverFocus.svelte";
  import AdminProgress from "./AdminProgress.svelte";
  import { hasAccessPassword, validPointCost } from "../../../../shared/content-access";
  import ContentAccessFields from "./ContentAccessFields.svelte";
  import { albumPath } from "@utils/album-path";
  import StoragePicker from "./StoragePicker.svelte";
  import DiscussionPolicy from "./DiscussionPolicy.svelte";
  import InitialCommentPolicy from "./InitialCommentPolicy.svelte";
  import { getDiscussionText } from "@i18n/discussion";
  import { editionEntryText } from "@i18n/editionEntry";
  import { getAdminText } from "@i18n/adminI18n";

  let {
    records, adminLang, loading, failed, errorMsg, signingOut, savingContent, showMessage,
    submitContent, refresh, editor, manager, mediaStorage = $bindable(), changeMediaStorage,
    pendingUploads = $bindable(), pendingDialog, openComments, copyToClipboard, uploadFile,
    handleGenericUpload, quickClose,
  }: AlbumProps & { quickClose?: (saved: boolean) => void } = $props();

  const at = $derived(getAdminText(adminLang));
  const ui = $derived(at.records);
  const levels = $derived(workspaceText(adminLang));
  const commentsText = $derived(getDiscussionText(adminLang));
  let albumCommentPolicy = $state("public");
  const albums = $derived(records?.rows ?? []);
  const editorBusy = $derived(savingContent || pendingUploads > 0 || signingOut);
  const rowsLocked = $derived(editorBusy || loading || failed);
  let albumModalOpen = $state(false);
  let editingAlbum = $state.raw<AlbumDetailDto | null>(null);
  function emptyAlbum() {
    return {
      id: 0,
      draft: false,
      hidden: false,
      tagsText: "",
      title: "",
      slug: "",
      description: "",
      cover: "",
      coverFocus: "",
      layout: "masonry",
      columns: 3,
      permissionType: "public",
      requiredPoints: 0,
      passwordEnabled: false,
      password: "",
      passwordHint: "",
      photosText: "",
    };
  }
  let albumForm = $state(emptyAlbum());
  let lastUploadedAlbumPhotoUrl = $state("");

  let original = "";
  const snapshot = () => JSON.stringify([albumForm, albumCommentPolicy]);
  export function changed() { return albumModalOpen && original !== snapshot(); }
  export function busy() { return editorBusy; }

  const uploads=editingUploads();
  let review=$state.raw<RecentUpload[]>([]);
  onDestroy(()=>{uploads.end();});
  function beginEditor() {
    if(manager) uploads.start();
    original = snapshot();
    albumModalOpen = true;
  }
  function finishEditor(saved = false) {
    recovery?.clear(saved);
    const files=uploads.end();
    if (!saved && manager) review=files;
    albumForm.password = "";
    editingAlbum = null;
    albumModalOpen = false;
    original = "";
    if(!review.length)quickClose?.(saved);
  }
  function closeEditor() {
    if (editorBusy) return showMessage(at.waitForTransfer, true);
    if (!changed() || confirm(at.discardEdits)) finishEditor();
  }

  onMount(() => { if (quickClose && editor) openNewAlbumModal(); });
  function openNewAlbumModal() {
    if (!editor || editorBusy || albumRead) return;
    albumForm = emptyAlbum();
    albumCommentPolicy = "public";
    editingAlbum = null;
    lastUploadedAlbumPhotoUrl = "";
    beginEditor();
  }

  function photoUrl(photo: AlbumPhotoDto | string) {
    return editorMediaPath(typeof photo === "string" ? photo : photo.src || photo.url || "");
  }

  let albumRead = $state.raw<AbortController>();
  function cancelAlbumRead() {
    albumRead?.abort();
    albumRead = undefined;
  }
  onDestroy(cancelAlbumRead);
  async function openEditAlbumModal(album: AlbumIndexDto) {
    if (!editor || albumRead || albumModalOpen || rowsLocked) return;
    const controller = new AbortController();
    albumRead = controller;
    lastUploadedAlbumPhotoUrl = "";
    try {
      const res = await albumsApi.get(album.id, controller.signal);
      if (controller.signal.aborted || albumRead !== controller || signingOut) return;
      const a: AlbumDetailDto = res.data || res.album;
      if (!res.success || a?.id !== album.id || !Array.isArray(a.photos) || !a.isUnlocked) {
        return showMessage(res.error || at.opening.readError, true);
      }
      editingAlbum = a;
      albumForm = {
        id: a.id,
        draft: Boolean(a.draft),
        hidden: Boolean(a.hidden),
        tagsText: Array.isArray(a.tags) ? a.tags.join(", ") : "",
        title: a.title || "",
        slug: a.slug || "",
        description: a.description || "",
        cover: editorMediaPath(a.cover || ""),
        coverFocus: a.coverFocus || "",
        layout: a.layout || "masonry",
        columns: a.columns || 3,
        permissionType: a.permissionType === "public" && a.requiresPassword ? "password" : a.permissionType || "public",
        requiredPoints: a.requiredPoints || 0,
        passwordEnabled: Boolean(a.requiresPassword),
        password: "",
        passwordHint: a.passwordHint || "",
        photosText: a.photos.map(photoUrl).join("\n"),
      };
      beginEditor();
    } catch {
      if (!controller.signal.aborted && albumRead === controller) showMessage(at.opening.readError, true);
    } finally {
      if (albumRead === controller) albumRead = undefined;
    }
  }

  async function saveAlbum() {
    if (!albumForm.title.trim()) return showMessage(ui.albumTitleRequired, true);
    const { photosText, tagsText, passwordEnabled, ...details } = albumForm;
    const hasPassword = hasAccessPassword(albumForm.permissionType, passwordEnabled);
    if (hasPassword && !albumForm.password.trim() && !editingAlbum?.requiresPassword) {
      return showMessage(ui.albumPasswordRequired, true);
    }
    if (albumForm.permissionType === "points_required" && !validPointCost(albumForm.requiredPoints)) {
      return showMessage(ui.albumPointsRequired, true);
    }
    const originalPhotos = editingAlbum?.photos ?? [];
    const previousPhotos = new Map(originalPhotos.map(photo => [photoUrl(photo), photo]));
    const photos = photosText
      .split("\n")
      .map((line) => editorMediaPath(line.trim()))
      .filter(Boolean)
      .map((url) => ({ ...previousPhotos.get(url), src: url, url }));
    if (new Set(photos.map(photo => photo.url)).size !== photos.length) {
      return showMessage(ui.albumDuplicate, true);
    }
    // Renaming, publishing or tagging an album must not overwrite newer photo changes.
    const photosChanged = !editingAlbum || originalPhotos.length !== photos.length ||
      photos.some((photo, index) => photo.url !== photoUrl(originalPhotos[index]));

    const payload = {
      ...details,
      tags: editingAlbum?.tags?.join(", ") === tagsText ? undefined : tagsText.split(/[,，]/).map(tag => tag.trim()).filter(Boolean),
      photos: photosChanged ? photos : undefined,
      requiredPoints: Number(albumForm.requiredPoints) || 0,
      password: hasPassword ? albumForm.password.trim() || undefined : editingAlbum?.requiresPassword ? "" : undefined,
      passwordHint: hasPassword ? albumForm.passwordHint.trim() : "",
    };

    try {
      const current = albumForm;
      if (!payload.draft && !await check({kind:"album",id:payload.id,content:"",title:payload.title,
        cover:payload.cover,description:payload.description,media:photos.map(p=>p.url),restricted:hasPassword || payload.permissionType!=="public"})) return;
      const res = payload.id
        ? await albumsApi.update(payload.id, payload)
        : await albumsApi.create({ ...payload, commentPolicy: albumCommentPolicy });
      if (res.success) {
        showMessage(ui.albumSaved);
        if (current === albumForm) finishEditor(true);
        if (!quickClose) await refresh();
      } else {
        showMessage(res.error || ui.saveFailed, true);
      }
    } catch (err: any) {
      showMessage(err.message, true);
    }
  }

  async function deleteAlbum(id: number) {
    if (!confirm(editionEntryText(adminLang).confirmTrash)) return;
    try {
      const res = await albumsApi.delete(id);
      if (res.success) {
        showMessage(ui.albumDeleted);
        await refresh();
      } else {
        showMessage(res.error || ui.deleteFailed, true);
      }
    } catch (err: any) {
      showMessage(err.message, true);
    }
  }

  // --- Image Upload Helper ---
  async function handleAlbumCoverUpload(e: Event) {
    const album = albumForm;
    await handleGenericUpload(e, url => {
      if (album === albumForm) { album.cover = url; album.coverFocus = ""; }
    });
  }

  async function handleAlbumPhotoUpload(e: Event) {
    const input = e.target as HTMLInputElement;
    if (!input.files || input.files.length === 0) return;
    const destination = mediaStorage;
    const album = albumForm;
    const files = Array.from(input.files);
    showMessage(ui.albumUploading.replace("{count}", String(files.length)));
    let count = 0;
    pendingUploads++;
    try {
      for (const file of files) {
        const res = await uploadFile(file, destination).catch(() => null);
        if (res?.success && res.url) {
          count++;
          if (album !== albumForm) return showMessage(ui.albumMediaSaved);
          lastUploadedAlbumPhotoUrl = editorMediaPath(res.url);
          if (albumForm.photosText && albumForm.photosText.trim()) {
            albumForm.photosText += "\n" + editorMediaPath(res.url);
          } else {
            albumForm.photosText = editorMediaPath(res.url);
          }
        }
      }
      if (count > 0) {
        const partial = count < files.length;
        const summary = partial ? ui.albumUploadPartial : ui.albumUploadSuccess;
        showMessage(summary.replace("{count}", String(count)).replace("{failed}", String(files.length - count)), partial);
      } else {
        showMessage(ui.uploadFailed, true);
      }
    } catch (err: any) {
      showMessage(err.message || ui.uploadFailed, true);
    } finally {
      pendingUploads--;
      input.value = "";
    }
  }
</script>

{#if !quickClose}
  <!-- Albums Management -->
  <div class="record-heading mb-6">
    <div>
      <h1 class="text-2xl font-bold">{at.albums}</h1>
      <p class="text-xs text-[var(--on-surface-variant)] mt-1">{ui.albumIntro}</p>
    </div>
    {#if editor}
      <button
        onclick={openNewAlbumModal}
        class="px-5 py-2.5 rounded-full bg-primary text-on-primary text-sm font-semibold shadow hover:brightness-105 flex items-center gap-2"
      >
        <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4"/></svg>
        <span>{at.overviewPanel.newAlbum}</span>
      </button>
    {/if}
  </div>

  <div class="album-grid grid grid-cols-1 gap-6">
    {#if loading && !albums.length}
      <AdminProgress compact label={at.opening.section.replace("{section}", at.albums)}/>
    {/if}
    {#each albums as album (album.id)}
      <div tabindex="-1" data-find-record={"album-"+album.id} class="rounded-2xl border border-[var(--outline-variant)]/30 bg-[var(--surface)] overflow-hidden shadow-sm flex flex-col">
        <div class="h-40 bg-[var(--surface-container)] relative overflow-hidden">
          {#if album.cover}
            <img src={album.cover} alt={album.title} class="w-full h-full object-cover" />
          {:else}
            <div class="w-full h-full flex items-center justify-center text-[var(--on-surface-variant)] text-xs">{ui.albumNoCover}</div>
          {/if}
          <div class="album-labels">
            {#if album.draft || album.hidden}
              <span class="px-2 py-1 rounded-full text-xs font-medium bg-[var(--surface)] text-[var(--on-surface)]">
                {album.draft ? at.draft : ui.albumUnlisted}
              </span>
            {/if}
            {#if album.requiresPassword || album.permissionType !== 'public'}
              <span class="ms-auto px-2 py-1 rounded-xl text-xs font-semibold bg-[var(--primary-container)] text-[var(--on-primary-container)]">
                {[
                  album.permissionType === "points_required" ? ui.pointCount.replace("{count}", String(album.requiredPoints))
                    : album.permissionType === "login_required" ? ui.loginRequired : "",
                  album.requiresPassword || album.permissionType === "password" ? ui.passwordRequired : "",
                ].filter(Boolean).join(" + ")}
              </span>
            {/if}
          </div>
        </div>
        <div class="p-4 flex-1 flex flex-col justify-between">
          <div>
            <h3 class="font-bold text-base mb-1">{album.title}</h3>
            <p class="text-xs text-[var(--on-surface-variant)] line-clamp-2">{album.description || ui.noDescription}</p>
          </div>
          <div class="album-actions mt-4 pt-3 border-t border-[var(--outline-variant)]/10 flex items-center justify-between text-xs">
            <span class="text-[var(--on-surface-variant)]">{ui.photoCount.replace("{count}", String(album.photoCount ?? (Array.isArray(album.photos) ? album.photos.length : 0)))}</span>
            <div class="flex flex-wrap gap-2 justify-end">
              <button type="button" class="text-primary font-medium hover:underline" disabled={rowsLocked}
                title={commentsText.sameContent} onclick={() => openComments("album:" + album.id, album.title)}>{at.overviewPanel.comments}</button>
              {#if !editor}<a class="text-primary font-medium" href={albumPath(album)} target="_blank" rel="noopener">{levels.browse}</a>{/if}
              {#if !album.draft}
                <button type="button" class="text-primary font-medium hover:underline" onclick={() => copyToClipboard(new URL(albumPath(album), window.location.origin).href)}>{ui.copyLink}</button>
              {/if}
              {#if editor}
                <button disabled={rowsLocked} onclick={() => openEditAlbumModal(album)} class="text-primary font-medium hover:underline">{at.edit}</button>
              {/if}
              {#if manager}
                <button disabled={rowsLocked} onclick={() => submitContent(() => deleteAlbum(album.id))} class="text-error font-medium hover:underline">{at.delete}</button>
              {/if}
            </div>
          </div>
        </div>
      </div>
    {:else}
      {#if !loading && !failed}
        <p class="record-empty">{ui.albumEmpty}</p>
      {/if}
    {/each}
  </div>

{/if}

{#if review.length && manager}
  <UploadReview files={review} lang={adminLang} onclose={()=>{review=[];quickClose?.(false);}}/>
{/if}
<!-- Album Modal -->
{#if albumRead}
  {@render pendingDialog("album", at.opening.album, cancelAlbumRead)}
{:else if albumModalOpen}
  <dialog use:showModalDialog out:dialogExit data-record-dialog class="admin-modal" closedby="any"
    oncancel={e => { e.preventDefault(); closeEditor(); }}
    aria-labelledby="album-editor-title" data-content-editor="album"
  >
    {#if errorMsg}<p class="modal-error" role="alert">{errorMsg}</p>{/if}
    <div inert={savingContent || signingOut} class="bg-white dark:bg-zinc-900 bg-[var(--surface)] border border-[var(--outline-variant)]/40 rounded-3xl p-6 w-full max-w-2xl max-h-[90vh] flex flex-col shadow-2xl">
      <div class="flex items-center justify-between pb-4 border-b border-[var(--outline-variant)]/20">
        <h2 id="album-editor-title" class="text-xl font-bold">{editingAlbum ? ui.editAlbum : at.overviewPanel.newAlbum}</h2>
        <button type="button" data-dialog-close onclick={closeEditor} disabled={editorBusy} aria-label={at.cancel} class="inline-flex min-w-11 min-h-11 items-center justify-center p-1 rounded-lg hover:bg-[var(--surface-container)] text-[var(--on-surface-variant)]">
          <svg class="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/></svg>
        </button>
      </div>

      <div class="flex-1 overflow-y-auto py-4 space-y-4 pr-2">
          <RecordResume bind:this={recovery} kind="album" lang={adminLang} form={albumForm} enabled={!editorBusy}
            restore={data=>{ albumForm={...albumForm,...data}; }} />
        {#if albumForm.id}
          <DiscussionPolicy lang={adminLang} target={`album:${albumForm.id}`} />
        {:else}
          <InitialCommentPolicy lang={adminLang} bind:value={albumCommentPolicy} />
        {/if}
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label for="album-title" class="text-xs font-semibold block mb-1">{ui.albumName} *</label>
            <input id="album-title" type="text" bind:value={albumForm.title} class="w-full px-3.5 py-2 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none" />
          </div>
          <div>
            <label for="album-slug" class="text-xs font-semibold block mb-1">{ui.albumSlug}</label>
            <input id="album-slug" type="text" bind:value={albumForm.slug} class="w-full px-3.5 py-2 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none" />
          </div>
        </div>

        <div>
          <label for="config-album-form-description" class="text-xs font-semibold block mb-1">{ui.albumDescription}</label>
          <input id="config-album-form-description" type="text" bind:value={albumForm.description} class="w-full px-3.5 py-2 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none" />
        </div>
        <div>
          <label for="album-tags" class="text-xs font-semibold block mb-1">{ui.albumTags}</label>
          <input id="album-tags" type="text" bind:value={albumForm.tagsText} placeholder={ui.albumTagsHint} class="w-full px-3.5 py-2 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none" />
        </div>

        <div>
          <label for="config-album-form-cover" class="text-xs font-semibold block mb-1">{ui.coverUrl}</label>
          <div class="album-cover-fields flex gap-2 flex-wrap min-w-0">
            <input id="config-album-form-cover" type="text" oninput={() => albumForm.coverFocus = ""} bind:value={albumForm.cover} class="flex-1 min-w-0 px-3.5 py-2 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none" />
            <StoragePicker lang={adminLang} bind:value={mediaStorage} onchange={changeMediaStorage} label={at.writing.destination} uploadOnly />
            <label class="px-4 py-2 rounded-xl bg-[var(--surface-container)] hover:bg-[var(--surface-container-high)] text-xs font-medium cursor-pointer flex items-center gap-1.5 shrink-0">
              <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"/></svg>
              <span>{ui.uploadCover}</span>
              <input type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" class="hidden" onchange={(e) => handleAlbumCoverUpload(e)} />
            </label>
          </div>
          {#if albumForm.cover}
            <CoverFocus lang={adminLang} kind="album" source={albumForm.cover} bind:value={albumForm.coverFocus} />
            <div class="mt-1 flex items-center gap-2 text-xs text-[var(--on-surface-variant)]">
              <span class="truncate">{ui.coverLink} · {albumForm.cover}</span>
              <button type="button" class="text-primary hover:underline shrink-0" onclick={() => copyToClipboard(albumForm.cover)}>{ui.copyLink}</button>
            </div>
          {/if}
        </div>

        <fieldset class="space-y-2 rounded-2xl bg-[var(--surface-container-low)] p-3">
          <legend class="text-xs font-semibold">{ui.visibility}</legend>
          <div class="flex flex-wrap gap-x-5 text-sm">
            <label class="inline-flex items-center gap-2 min-h-10 cursor-pointer">
              <input type="checkbox" bind:checked={albumForm.draft} class="accent-primary w-4 h-4" />
              {ui.saveDraft}
            </label>
            <label class="inline-flex items-center gap-2 min-h-10 cursor-pointer">
              <input type="checkbox" bind:checked={albumForm.hidden} class="accent-primary w-4 h-4" />
              {ui.hideAlbum}
            </label>
          </div>
          <p class="text-xs leading-relaxed text-[var(--on-surface-variant)]" aria-live="polite">
            {albumForm.draft ? ui.albumDraftHint
              : albumForm.hidden ? ui.albumHiddenHint
              : ui.albumPublicHint}
          </p>
        </fieldset>
        <ContentAccessFields kind="album" lang={adminLang} savedPassword={Boolean(editingAlbum?.requiresPassword)}
          bind:mode={albumForm.permissionType} bind:points={albumForm.requiredPoints}
          bind:extraPassword={albumForm.passwordEnabled} bind:password={albumForm.password} bind:hint={albumForm.passwordHint} />

        <div>
          <div class="flex items-center gap-2 justify-between mb-1 flex-wrap min-w-0">
            <label for="config-album-form-photos-text" class="text-xs font-semibold block">{ui.photoUrls}</label>
            <StoragePicker lang={adminLang} bind:value={mediaStorage} onchange={changeMediaStorage} label={at.writing.destination} uploadOnly />
            <label class="px-3 py-1.5 rounded-xl bg-[var(--surface-container)] hover:bg-[var(--surface-container-high)] text-xs font-medium cursor-pointer flex items-center gap-1.5 transition-colors">
              <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"/></svg>
              <span>{ui.uploadPhotos}</span>
              <input type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" multiple class="hidden" onchange={handleAlbumPhotoUpload} />
            </label>
          </div>
          <textarea id="config-album-form-photos-text"
            bind:value={albumForm.photosText}
            rows="6"
            placeholder="https://example.com/photo1.webp&#10;https://example.com/photo2.webp"
            class="w-full p-4 rounded-2xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] font-mono text-sm focus:border-primary outline-none"
          ></textarea>
          {#if lastUploadedAlbumPhotoUrl}
            <div class="mt-1.5 flex items-center gap-2 text-xs text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-3 py-1.5 rounded-xl">
              <span class="truncate">{ui.lastUpload} · {lastUploadedAlbumPhotoUrl}</span>
              <button type="button" class="font-bold hover:underline shrink-0" onclick={() => copyToClipboard(lastUploadedAlbumPhotoUrl)}>{ui.copyLink}</button>
            </div>
          {/if}
        </div>
      </div>

      <div class="record-footer pt-4 border-t border-[var(--outline-variant)]/20 flex items-center justify-end gap-3">
        <button onclick={closeEditor} disabled={editorBusy} class="px-5 py-2 rounded-full border border-[var(--outline-variant)]/40 text-xs font-medium hover:bg-[var(--surface-container)]">{at.cancel}</button>
        <button disabled={editorBusy} aria-busy={savingContent} onclick={() => submitContent(saveAlbum)} class="px-6 py-2 rounded-full bg-primary text-on-primary text-xs font-semibold shadow hover:brightness-105">{pendingUploads ? at.composer.inserting : savingContent ? ui.saving : ui.saveAlbum}</button>
      </div>
    </div>
  </dialog>
{/if}
