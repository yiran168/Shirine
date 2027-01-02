<script module lang="ts">
  import { adminPanel } from "@utils/admin-panel.svelte";
  const editorPanel = adminPanel("WritingEditor", () => import("./WritingEditor.svelte"));
</script>

<script lang="ts">
  import RecordResume from "./RecordResume.svelte";
  let recovery = $state<RecordResume>();
  import { publicationCheck } from "./editions/preflight";
  const check=publicationCheck();
  import { untrack } from "svelte";
  import type { PageProps, RecordPage } from "./record-panel";
  import { isPageSlug, normalizePageSlug, pagePath } from "../../../../shared/page-path";
  import { pagesApi } from "@services/api";
  import { stableEditorMedia } from "@utils/media-library";
  import { dialogExit, showModalDialog } from "@utils/modal-dialog";
  import AdminProgress from "./AdminProgress.svelte";
  import { getUserMenuText } from "@i18n/userMenu";
  import { editionEntryText } from "@i18n/editionEntry";
  import { getAdminText } from "@i18n/adminI18n";
  import LegalSettingsPanel from "./LegalSettings.svelte";
  import { legalIds, type LegalSettings } from "../../../../shared/legal-pages";

  let {
    records, adminLang, loading, failed, errorMsg, signingOut, savingContent, showMessage,
    submitContent, refresh, editor, manager, owner, mediaStorage = $bindable(), changeMediaStorage,
    pendingUploads, pendingDialog, handleSeedPresets, uploadWritingFiles,
  }: PageProps = $props();

  type Page = RecordPage<"pages">["rows"][number];
  const pages = $derived(records?.rows ?? []);
  let legal = $state<LegalSettingsPanel>();
  let policies = $state.raw<LegalSettings | null>(null);
  let policySource = $state.raw<LegalSettings | null>(null);
  let linkedPages = $state.raw<number[]>([]);
  let editingPage = $state.raw<Page | null>(null);
  let pageModalOpen = $state(false);
  const editorBusy = $derived(savingContent || pendingUploads > 0 || signingOut);
  const rowsLocked = $derived(editorBusy || loading || failed || legal?.busy());
  const at = $derived(getAdminText(adminLang));
  const ui = $derived(at.records);

  // Refreshing the page list must not reset a pending terms/privacy selection.
  $effect(() => {
    const selected = records;
    if (!selected) return;
    linkedPages = selected.linked;
    if (!untrack(() => legal?.changed())) {
      // Remount only on a fresh read. Saving in the panel must retain focus and its success message.
      policySource = policies = selected.policies;
    }
  });

  let original = "";
  function beginEditor() {
    original = JSON.stringify(pageForm);
    pageModalOpen = true;
  }
  function finishEditor(saved=false) {
    recovery?.clear(saved);
    pageModalOpen = false;
    editingPage = null;
    original = "";
  }
  function closeEditor() {
    if (editorBusy) return showMessage(at.waitForTransfer, true);
    if (original === JSON.stringify(pageForm) || confirm(at.discardEdits)) finishEditor();
  }
  export function busy() { return editorBusy || !!legal?.busy(); }
  export function changed() {
    return (pageModalOpen && original !== JSON.stringify(pageForm)) || !!legal?.changed();
  }

  let pageForm = $state({
    id: 0,
    title: "",
    slug: "",
    icon: "",
    content: "",
    status: "published",
  });

  const pageIcons = $derived([
    { icon: "material-symbols:article-outline-rounded", label: "📄 " + ui.iconArticle },
    { icon: "material-symbols:info-outline-rounded", label: "ℹ️ " + ui.iconAbout },
    { icon: "material-symbols:code-rounded", label: "💻 " + ui.iconProjects },
    { icon: "material-symbols:devices-rounded", label: "📱 " + ui.iconDevices },
    { icon: "material-symbols:psychology-outline-rounded", label: "🧠 " + ui.iconSkills },
    { icon: "material-symbols:explore-outline-rounded", label: "🧭 " + ui.iconCompass },
    { icon: "material-symbols:movie-outline-rounded", label: "🎬 " + ui.iconAnime },
    { icon: "material-symbols:photo-library-outline-rounded", label: "🖼️ " + at.referenceTypes.album },
    { icon: "material-symbols:chat-bubble-outline-rounded", label: "💬 " + at.referenceTypes.moment },
    { icon: "material-symbols:link-rounded", label: "🔗 " + ui.iconFriends },
    { icon: "material-symbols:history-rounded", label: "⏳ " + ui.iconTimeline },
    { icon: "material-symbols:menu-book-outline-rounded", label: "📖 " + ui.iconGuide },
    { icon: "material-symbols:folder-outline-rounded", label: "📁 " + at.composer.category },
    { icon: "material-symbols:tag-rounded", label: "🏷️ " + at.composer.tags },
    { icon: "material-symbols:music-note-rounded", label: "🎵 " + ui.iconMusic },
    { icon: "material-symbols:star-outline-rounded", label: "⭐ " + ui.iconFavorites },
    { icon: "material-symbols:mail-outline-rounded", label: "✉️ " + ui.iconContact },
    { icon: "material-symbols:rss-feed-rounded", label: "📡 " + ui.iconSubscribe },
    { icon: "material-symbols:help-outline-rounded", label: "❓ " + ui.iconHelp },
    { icon: "material-symbols:settings-outline-rounded", label: "⚙️ " + ui.iconSettings },
  ]);

  // --- Pages Operations ---
  function openNewPageModal() {
    editingPage = null;
    pageForm = {
      id: 0,
      title: "",
      slug: "",
      icon: "",
      content: "",
      status: "published",
    };
    beginEditor();
  }

  function openEditPageModal(page: Page) {
    editingPage = page;
    pageForm = {
      id: page.id,
      title: page.title || "",
      slug: page.slug || "",
      icon: page.icon || "",
      content: stableEditorMedia(page.content || ""),
      status: page.draft ? "draft" : (page.status || "published"),
    };
    beginEditor();
  }

  async function savePage() {
    const current = pageForm;
    if (!pageForm.title.trim()) return showMessage(ui.pageTitleRequired, true);
    const slug = normalizePageSlug(pageForm.slug);
    if (!slug) return showMessage(ui.pageSlugRequired, true);
    if (slug !== editingPage?.slug && !isPageSlug(slug)) return showMessage(ui.pageSlugInvalid, true);
    const isDraft = pageForm.status === "draft";
    const payload = {
      title: pageForm.title.trim(),
      slug,
      icon: pageForm.icon.trim(),
      content: pageForm.content,
      draft: isDraft,
      status: pageForm.status,
    };
    try {
      if (!isDraft && !await check({kind:"page",id:editingPage?.id||0,title:payload.title,content:payload.content}))return;
      let res;
      if (editingPage) {
        const id = editingPage.id;
        const linked = isDraft && linkedPages.includes(id);
        if (linked && !confirm(at.composer.legalConfirm)) return;
        res = await pagesApi.update(String(id), linked ? { ...payload, confirmLegalPage:id } : payload);
        if (!linked && res.code === "LEGAL_PAGE_IN_USE" && confirm(at.composer.legalConfirm))
          res = await pagesApi.update(String(id),{...payload,confirmLegalPage:id});
      } else {
        res = await pagesApi.create(payload);
      }
      if (res.success) {
        showMessage(ui.pageSaved.replace("{url}", () => pagePath(payload.slug, isDraft)));
        if (current === pageForm) finishEditor(true);
        await refresh();
      } else {
        showMessage(res.error || ui.saveFailed, true);
      }
    } catch (err: any) {
      showMessage(err.message || ui.requestFailed, true);
    }
  }

  async function deletePage(id: number) {
    const linked = linkedPages.includes(id);
    if (!confirm(linked ? at.composer.legalConfirm : editionEntryText(adminLang).confirmTrash)) return;
    try {
      let res = await pagesApi.delete(id,linked);
      if (!linked && res.code === "LEGAL_PAGE_IN_USE" && confirm(at.composer.legalConfirm)) res = await pagesApi.delete(id,true);
      if (res.success) {
        showMessage(ui.pageDeleted);
        await refresh();
      } else {
        showMessage(res.error || ui.deleteFailed, true);
      }
    } catch (err: any) {
      showMessage(err.message, true);
    }
  }
</script>

<!-- Custom Pages Management -->
<div class="record-heading mb-6">
  <div>
    <h1 class="text-2xl font-bold">{ui.pagesTitle}</h1>
    <p class="text-xs text-[var(--on-surface-variant)] mt-1">{ui.pagesIntro}</p>
  </div>
  {#if editor}
    <button
      disabled={rowsLocked} onclick={openNewPageModal}
      class="px-5 py-2.5 rounded-full bg-primary text-on-primary text-xs font-semibold shadow hover:brightness-105 transition-all flex items-center gap-1.5"
    >
      <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4"/></svg>
      <span>{ui.newPage}</span>
    </button>
  {/if}
</div>
{#if manager && policies}
  {#key policySource}
    <LegalSettingsPanel bind:this={legal} lang={adminLang} {pages} current={policies} disabled={loading || failed || editorBusy}
      saved={settings => { policies = settings; linkedPages = legalIds(settings); }}/>
  {/key}
{/if}

<div class="record-list bg-[var(--surface)] border border-[var(--outline-variant)]/30 rounded-2xl overflow-x-auto shadow-sm">
  <table class="admin-record-table w-full min-w-[40rem] text-left text-sm">
    <thead class="bg-[var(--surface-container-low)] border-b border-[var(--outline-variant)]/20 text-xs text-[var(--on-surface-variant)]">
      <tr>
        <th class="px-6 py-3.5">{ui.pageTitle}</th>
        <th class="px-4 py-3.5">{ui.pageSlug}</th>
        <th class="px-4 py-3.5">{at.status}</th>
        <th class="px-4 py-3.5">{ui.updated}</th>
        <th class="px-6 py-3.5 text-right">{at.actions}</th>
      </tr>
    </thead>
    <tbody class="divide-y divide-[var(--outline-variant)]/10">
      {#each pages as page (page.id)}
        {@const href = pagePath(page.slug, page.draft)}
        <tr tabindex="-1" data-find-record={"page-"+page.id} class="hover:bg-[var(--surface-container-lowest)] transition-colors">
          <td class="px-6 py-4 font-semibold text-[var(--on-surface)]">
            <div class="page-name flex items-center gap-2">
              {#if page.icon}
                <span class="page-icon text-xs px-1.5 py-0.5 rounded bg-[var(--surface-container-high)] text-primary font-mono" title={page.icon}>{page.icon}</span>
              {/if}
              <span>{page.title}</span>
              {#if linkedPages.includes(page.id)}<small class="text-primary">{getUserMenuText(adminLang).legalPages}</small>{/if}
            </div>
          </td>
          <td class="px-4 py-4 text-xs font-mono text-primary">
            <a href={href} target="_blank" rel="noopener" class="hover:underline">
              {href}
            </a>
          </td>
          <td class="px-4 py-4 text-xs">
            {#if !page.draft && page.status !== 'draft'}
              <span class="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-600 font-medium">{at.inbox.published}</span>
            {:else}
              <span class="px-2 py-0.5 rounded bg-amber-500/10 text-amber-500 font-medium">{at.draft}</span>
            {/if}
          </td>
          <td class="px-4 py-4 text-xs text-[var(--on-surface-variant)]">
            {page.updatedAt || page.createdAt ? new Date(page.updatedAt || page.createdAt).toLocaleDateString(adminLang.replace("_", "-")) : "—"}
          </td>
          <td class="px-6 py-4 text-right space-x-2">
            <a
              href={href}
              target="_blank" rel="noopener"
              class="text-emerald-600 dark:text-emerald-400 font-medium text-xs hover:underline"
            >
              {at.composer.preview}
            </a>
            {#if editor}
              <button disabled={rowsLocked} onclick={() => openEditPageModal(page)} class="text-primary font-medium text-xs hover:underline">{at.edit}</button>
            {/if}
            {#if manager}
              <button disabled={rowsLocked} onclick={() => submitContent(() => deletePage(page.id))} class="text-error font-medium text-xs hover:underline">{at.delete}</button>
            {/if}
          </td>
        </tr>
      {/each}
    </tbody>
  </table>
  {#if loading && !pages.length}
    <div class="p-5"><AdminProgress compact label={at.opening.section.replace("{section}", at.pages)}/></div>
  {:else if pages.length === 0 && !failed}
    <div class="p-8 text-center space-y-3">
      <p class="text-sm text-[var(--on-surface-variant)]">{ui.pagesEmpty}</p>
      {#if owner}
        <button
          type="button"
          onclick={() => handleSeedPresets(false)}
          class="min-h-11 px-5 py-2 rounded-full bg-primary/10 text-primary hover:bg-primary/20 font-semibold text-xs transition-colors"
        >
          {ui.importPages}
        </button>
      {/if}
    </div>
  {/if}
</div>

<!-- Page Edit/Create Modal -->
{#if pageModalOpen}
  {#await editorPanel.open()}
    {@render pendingDialog("post", at.opening.editor, closeEditor)}
  {:then { default: WritingEditor }}
    <dialog use:showModalDialog out:dialogExit data-record-dialog class="admin-modal" closedby="any"
      oncancel={e => { e.preventDefault(); closeEditor(); }}
      aria-labelledby="page-editor-title" data-content-editor="page"
    >
      {#if errorMsg}<p class="modal-error" role="alert">{errorMsg}</p>{/if}
      <div inert={savingContent || signingOut} class="bg-white dark:bg-zinc-900 bg-[var(--surface)] border border-[var(--outline-variant)]/40 rounded-3xl p-6 w-full max-w-2xl max-h-[90vh] flex flex-col shadow-2xl">
        <div class="flex items-center justify-between pb-4 border-b border-[var(--outline-variant)]/20">
          <h2 id="page-editor-title" class="text-xl font-bold">{editingPage ? ui.editPage : ui.newPage}</h2>
          <button type="button" data-dialog-close onclick={closeEditor} disabled={editorBusy} aria-label={at.cancel} class="inline-flex min-w-11 min-h-11 items-center justify-center p-1 rounded-lg hover:bg-[var(--surface-container)] text-[var(--on-surface-variant)]">
            <svg class="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/></svg>
          </button>
        </div>

        <div class="flex-1 overflow-y-auto py-4 space-y-4 pr-2">
          <RecordResume bind:this={recovery} kind="page" lang={adminLang} form={pageForm} enabled={!editorBusy}
            restore={data=>{ pageForm={...pageForm,...data}; }} />
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label for="page-title" class="text-xs font-semibold block mb-1">{ui.pageTitle} *</label>
              <input id="page-title" type="text" bind:value={pageForm.title} placeholder={ui.pageTitleHint} class="w-full px-3.5 py-2 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none" />
            </div>
            <div>
              <label for="page-slug" class="text-xs font-semibold block mb-1">{ui.pageSlug} *</label>
              <input id="page-slug" type="text" bind:value={pageForm.slug} placeholder={ui.pageSlugHint} class="w-full px-3.5 py-2 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none font-mono" />
            </div>
          </div>

          <!-- Iconify Picker Section -->
          <div class="p-3.5 rounded-2xl bg-[var(--surface-container-low)] border border-[var(--outline-variant)]/20 space-y-2.5">
            <div class="page-icon-heading flex items-center justify-between gap-2 flex-wrap">
              <label for="config-page-form-icon" class="text-xs font-bold text-primary flex items-center gap-1.5">
                <span>{ui.pageIcon}</span>
                {#if pageForm.icon}
                  <span class="page-icon px-2 py-0.5 rounded-md bg-primary/10 text-primary font-mono text-xs" title={pageForm.icon}>{pageForm.icon}</span>
                {/if}
              </label>
              <a
                href="https://icon-sets.iconify.design/material-symbols/"
                target="_blank" rel="noreferrer"
                class="text-[11px] text-primary hover:underline flex items-center gap-1"
                title={ui.symbolsTitle}
              >
                <span>{ui.symbolsLink}</span>
              </a>
            </div>

            <div class="page-icon-field flex items-center gap-2">
              <input id="config-page-form-icon"
                type="text"
                bind:value={pageForm.icon}
                placeholder={ui.iconExample}
                class="flex-1 min-w-0 px-3 py-1.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface)] text-xs font-mono outline-none focus:border-primary"
              />
              {#if pageForm.icon}
                <button
                  type="button"
                  onclick={() => (pageForm.icon = "")}
                  class="shrink-0 px-2.5 py-1.5 rounded-xl border border-[var(--outline-variant)]/30 text-xs text-[var(--on-surface-variant)] hover:bg-[var(--surface-container)]"
                >
                  {ui.clear}
                </button>
              {/if}
            </div>

            <div>
              <div class="text-[11px] text-[var(--on-surface-variant)] mb-1.5 font-medium">{ui.iconChoices}</div>
              <div class="page-icon-choices flex flex-wrap gap-1.5 max-h-28 overflow-y-auto pr-1">
                {#each pageIcons as item}
                  <button
                    type="button"
                    onclick={() => (pageForm.icon = item.icon)}
                    aria-pressed={pageForm.icon === item.icon}
                    class="px-2.5 py-1 rounded-lg text-xs flex items-center gap-1 transition-all {pageForm.icon === item.icon ? 'bg-primary text-on-primary font-bold shadow-xs' : 'bg-[var(--surface)] hover:bg-[var(--surface-container-high)] text-[var(--on-surface-variant)] border border-[var(--outline-variant)]/20'}"
                    title={item.icon}
                  >
                    <span>{item.label}</span>
                  </button>
                {/each}
              </div>
            </div>
          </div>

          <div>
            <label for="config-page-form-status" class="text-xs font-semibold block mb-1">{ui.publishState}</label>
            <select id="config-page-form-status" bind:value={pageForm.status} class="w-full px-3.5 py-2 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none">
              <option value="published">{ui.publishNow}</option>
              <option value="draft">{ui.saveDraft}</option>
            </select>
          </div>

          <div>
            <div class="flex items-center justify-between mb-2">
              <span class="text-xs font-semibold">{at.writing.body}</span>
            </div>
            <WritingEditor lang={adminLang} surface="page" id="page-body" title={pageForm.title}
              privatePost={pageForm.status === "draft"}
              bind:content={pageForm.content} bind:mediaStorage={mediaStorage} {changeMediaStorage}
              upload={uploadWritingFiles} busy={editorBusy}/>
          </div>
        </div>

        <div class="record-footer pt-4 border-t border-[var(--outline-variant)]/20 flex items-center justify-between gap-3">
          <div>
            {#if editingPage}
              <a
                href={pagePath(editingPage.slug, editingPage.draft)}
                target="_blank" rel="noopener"
                class="inline-flex items-center gap-1 text-xs text-primary font-medium hover:underline"
              >
                <span>{ui.previewPage}</span>
                <svg class="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"/></svg>
              </a>
            {/if}
          </div>
          <div class="flex items-center gap-3">
            <button onclick={closeEditor} disabled={editorBusy} class="px-5 py-2 rounded-full border border-[var(--outline-variant)]/40 text-xs font-medium hover:bg-[var(--surface-container)]">{at.cancel}</button>
            <button disabled={editorBusy} aria-busy={savingContent} onclick={() => submitContent(savePage)} class="px-6 py-2 rounded-full bg-primary text-on-primary text-xs font-semibold shadow hover:brightness-105">{pendingUploads ? at.composer.inserting : savingContent ? ui.saving : ui.savePage}</button>
          </div>
        </div>
      </div>
    </dialog>
  {:catch}
    {@render pendingDialog("post", at.pages, closeEditor, editorPanel)}
  {/await}
{/if}
