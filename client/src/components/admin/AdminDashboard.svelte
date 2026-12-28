<script lang="ts">
  import { canEdit, canManage } from "../../../../shared/workspace-access";
  import { audioCaptions, publicExcerpt } from "../../../../shared/content-excerpt";
  import { workspaceText } from "@i18n/workspace";
  import { contentTags, inputTags } from "../../../../shared/content-tags";
  import { postFormFrom } from "@utils/post-review";
  import { changedPrivateText } from "../../../../shared/post-review";
  import { getContentText } from "@i18n/adminContent";
  import { getPermissionText } from "@i18n/permission";
  import { showModalDialog } from "@utils/modal-dialog";
  import { panelChange } from "@utils/motion";
  import { cursorSettings } from "@utils/cursor-settings.svelte";
  import type { CursorLabels } from "@i18n/cursor";
  import { onDestroy, onMount, tick } from "svelte";
  import { readerPath, writingPage, writingPath, type WritingPage } from "@utils/writing-page";
  import { editorMediaPath, stableEditorMedia, type MediaFile } from "@utils/media-library";
  import {provideChecks} from "./editions/preflight";
  import type PublicationChecks from "./editions/PublicationChecks.svelte";
  import {toPostCheck} from "../../../../shared/publication-check";
  import AdminProgress from "./AdminProgress.svelte";
  import WritingPending from "./WritingPending.svelte";
  import type PostStudioComponent from "./PostStudio.svelte";
  import type MomentComposerComponent from "./MomentComposer.svelte";
  import { createContentListReader } from "@utils/admin-content-list";
  import { createEditorLoad } from "@utils/editor-load";
  import { emptyMoment, orderedMedia, splitMedia, type MomentForm } from "@utils/moment-form";
  import { getUserMenuText } from "@i18n/userMenu";
  import { hasAccessPassword, validPointCost } from "../../../../shared/content-access";
  import { requireUploadStorage } from "../../services/storage";
  import AdminOverview, { type OverviewLink } from "./AdminOverview.svelte";
  import { authStore } from "../../stores/auth";
  import {
    adminApi,
    postsApi,
    momentsApi,
    request as apiRequest,
    uploadFile as uploadMediaFile,
  } from "../../services/api";
  import { getDiscussionText } from "@i18n/discussion";
  import { getAdminText } from "@i18n/adminI18n";
  import { isCollectionKey } from "../../../../shared/site-sections";
  import { editionEntryText } from "@i18n/editionEntry";
  import AdminNavigation from "./AdminNavigation.svelte";
  import { canOpenTab, type AdminTab as TabType } from "./admin-tabs";
  import { editingUploads, type RecentUpload } from "@services/session-uploads";
  import type MediaLibrary from "./MediaLibrary.svelte";
  import CollectionWorkspace from "./collections/CollectionWorkspace.svelte";
  import type SystemSettings from "./settings/SystemSettings.svelte";
  import { createRecordReader, isRecordTab, type AdminRecords } from "@utils/admin-records";
  import type { RecordPanel } from "./record-panel";
  import "./admin-records.css";

  let { adminLang, signingOut, errorMsg, successMsg, showMessage, assetLabels, navigate, pushWriter }: {
    pushWriter: (url: string) => void;
    navigate: (event: MouseEvent) => void;
    adminLang: string;
    assetLabels: { message: string; reload: string; cursor: CursorLabels };
    signingOut: boolean;
    errorMsg: string;
    successMsg: string;
    showMessage: (message: string, isError?: boolean) => void;
  } = $props();

  let currentTab = $state<TabType>("overview");
  let sourceFilter = $state<{ target: string; title: string; locate?: number }>();
  let commentStart = $state<"sources" | "published" | "pending" | "unanswered">("sources");
  let unreadComments = $state(0);
  let badgeVersion = 0;
  function updateUnread(count: number) {
    badgeVersion++;
    unreadComments = Number.isSafeInteger(count) && count > 0 ? count : 0;
  }

  // Never replace a newer receipt with an older response or interrupt an open reply.
  onMount(() => {
    let lastCheck = 0;
    const poll = async () => {
      if (document.hidden || !isAdmin || signingOut || commentSending || Date.now() - lastCheck < 15000) return;
      lastCheck = Date.now();
      const version = ++badgeVersion;
      const response = await apiRequest<{ unread: number }>("/discussions/moderation/badge");
      if (version === badgeVersion && response.success && response.data) updateUnread(response.data.unread);
    };
    const timer = window.setInterval(poll, 60000);
    window.addEventListener("focus", poll);
    document.addEventListener("visibilitychange", poll);
    return () => {
      badgeVersion++;
      window.clearInterval(timer);
      window.removeEventListener("focus", poll);
      document.removeEventListener("visibilitychange", poll);
    };
  });
  let replyDrafts = $state<Record<number,string>>({});
  let commentSending = $state(false);
  const pendingReply = $derived(Object.values(replyDrafts).some(value => !!value.trim()));
  const at = $derived(getAdminText(adminLang));
  const copy = $derived(getContentText(adminLang));
  const accessText = $derived(getPermissionText(adminLang));
  let isAdmin = $derived(
    authStore.user && (authStore.user.role === "superadmin" || authStore.user.role === "admin")
  );
  const manager = $derived(canManage(authStore.user));
  const editor = $derived(canEdit(authStore.user));
  const owner = $derived(authStore.user?.role === "superadmin");
  const levels = $derived(workspaceText(adminLang));
  const commentsText = $derived(getDiscussionText(adminLang));
  function openComments(target: string, title: string, unanswered = false) {
    if (pendingTransfer) return;
    sourceFilter = { target, title: title?.trim().slice(0, 96) || target };
    commentStart = unanswered ? "unanswered" : "published";
    switchTab("comments");
  }
  const accessible = (tab: TabType) => canOpenTab(tab, manager,editor);
  const editions = $derived(editionEntryText(adminLang));
  function editEdition(kind:"post"|"moment",id:number,resume=false) {
    const tab=kind==="post"?"posts":"moments";
    switchTab(tab,kind==="moment");
    if(currentTab===tab){if(resume)resumeSlot=String(id);void loadWriting({kind,id});}
  }

  import { commentTotal, dayDate, type WritingKind, type WritingFilter } from "../../../../shared/writing-calendar";
  import type { PostDetailDto } from "../../../../shared/dto";
  import type { Taxonomy, TaxonomyPlan } from "@utils/post-taxonomy";
  import { postRows, momentRows, filterWriting, writingLabels, postTags, type PostRow, type MomentRow } from "@utils/admin-writing-list";
  let postDay = $state<WritingFilter | null>(null);
  let momentDay = $state<WritingFilter | null>(null);
  let momentOrder = $state("");
  const dateLocale = $derived(adminLang.replace("_", "-"));
  function dateColumn(day: WritingFilter | null, order: string) {
    if (day) return day.measure === "updated" ? "updatedAt" : "publishedAt";
    return order === "createdAt" || order === "updatedAt" ? order : "publishedAt";
  }
  const momentDate = $derived(dateColumn(momentDay, momentOrder));
  function resetMomentFilters() {
    momentSearch = momentOrder = momentTag = momentCategory = "";
    momentFilter = "all";
    momentPage = 1;
    momentDay = null;
  }
  function visitWritingDay(kind: WritingKind, filter: WritingFilter) {
    if (kind === "posts") { resetPostFilters(); postDay = filter; }
    else { resetMomentFilters(); momentDay = filter; }
    switchTab(kind);
  }
  let overview = $state<AdminOverview>();
  let resumeSlot = $state("");
  let openReview = $state(false);

  function visitOverviewItem(item: OverviewLink) {
    if (item === "pending" || item === "unanswered" || item === "published") {
      commentStart = item;
      switchTab("comments");
    } else if (item === "drafts" || item === "posts" || item === "assigned" || item === "returned") {
      resetPostFilters();
      if (item === "drafts") postFilter = "draft";
      if (item === "assigned" || item === "returned") postFilter = item;
      switchTab("posts");
    } else {
      if (item === "moments") resetMomentFilters();
      switchTab(item);
    }
  }
  function resumeWriting(slot: string) {
    const moment = slot.startsWith("moment-");
    resumeSlot = slot;
    const key = moment ? slot.slice(7) : slot;
    switchTab(moment ? "moments" : "posts", moment && key !== "new");
    void loadWriting({ kind: moment ? "moment" : "post", id: key === "new" ? 0 : Number(key) });
  }

  // Posts State
  let posts = $state.raw<PostRow[]>([]);
  let postCommentPolicy = $state("public");
  let momentCommentPolicy = $state("public");
  let postPage = $state(1);
  let userPage = $state(1);
  let userSearch = $state("");
  let userQuery = $state("");
  let postSearch = $state("");
  let postFilter = $state("all");
  let postCategory = $state<string | false>("");
  let postTag = $state<string | false>("");
  let postOrder = $state("");
  const postDate = $derived(dateColumn(postDay, postOrder));
  const listSize = 30;
  const filtersSet = $derived(!!(postDay || postSearch || postFilter !== "all" || postCategory !== "" || postTag !== "" || postOrder));
  function resetPostFilters() {
    postDay = null;
    postFilter = "all"; postSearch = postCategory = postTag = postOrder = ""; postPage = 1;
  }
  const matchingPosts = $derived(filterWriting(posts, {
    day: postDay, status: postFilter, search: postSearch, order: postOrder, category: postCategory, tag: postTag,
  }));
  const postPages = $derived(Math.max(1, Math.ceil(matchingPosts.length / listSize)));
  const contentList = createContentListReader();
  onDestroy(contentList.cancel);
  let editorRequest = 0;
  let savingContent = $state(false);
  let pendingUploads = $state(0);
  let reviewingPost = $state(false);
  const editorBusy = $derived(savingContent || pendingUploads > 0 || reviewingPost);
  async function submitContent(save: () => Promise<void>) {
    if (editorBusy || signingOut) return;
    savingContent = true;
    try {
      await save();
    } finally {
      savingContent = false;
    }
  }
  let listBusy = $state(false);
  let listFailed = $state(false);
  let deletingContent = $state(false);
  let tagBusy = $state(false);
  const rowsLocked = $derived(listBusy || listFailed || savingContent || deletingContent || tagBusy || signingOut);
  type ContentEditor = "post" | "moment";
  let activeEditor = $state<ContentEditor | null>(null);

  let editingPost = $state.raw<PostDetailDto | null>(null);
  let postForm = $state({
    id: 0,
    title: "",
    slug: "",
    content: "",
    description: "",
    category: "",
    tags: "",
    image: "",
    coverFocus: "",
    pinned: false,
    draft: false,
    encrypted: false,
    password: "",
    passwordHint: "",
    hideHomeContent: true,
    permissionType: "public",
    requiredPoints: 0,
  });

  let customTags = $state.raw<string[]>([]);
  const postLabels = $derived(writingLabels(posts, customTags));
  const existingTagsWithCount = $derived(postLabels.tag);
  const categoryCounts = $derived(postLabels.category);
  const missingPosts = $derived(postLabels.missing);
  const existingCategories = $derived([...new Set([
    "随笔", "生活", "技术", "设计", ...categoryCounts.map(item => item.name),
  ])].sort());

  let markdownOpen=$state(false);
  let importingArticle=$state(false);
  async function openedImport(id:number) {
    markdownOpen=false;
    resetPostFilters();
    void loadContentList("posts");
    await tick();
    if (currentTab==="posts" && !writing) void loadWriting({kind:"post",id});
  }

  let postStudio = $state<PostStudioComponent>();
  let composer = $state<MomentComposerComponent>();

  let taxonomy = $state<Taxonomy>("tag");
  let tagManagerModalOpen = $state(false);

  // Moments State
  let moments = $state.raw<MomentRow[]>([]);
  let momentSearch = $state("");
  let momentTag = $state<string | false>("");
  let momentCategory = $state<string | false>("");
  const momentLabels = $derived(writingLabels(moments));
  const momentCategories = $derived(momentLabels.category);
  const momentTags = $derived(momentLabels.tag);
  const missingMoments = $derived(momentLabels.missing);
  const taxSource = $derived(currentTab === "moments" ? "moments" : "posts");
  let momentFilter = $state("all");
  let momentPage = $state(1);
  const matchingMoments = $derived(filterWriting(moments, {
    day: momentDay, status: momentFilter, search: momentSearch, order: momentOrder, category: momentCategory, tag: momentTag,
  }));
  const momentPages = $derived(Math.max(1, Math.ceil(matchingMoments.length / listSize)));
  let momentForm = $state(emptyMoment());
  let editingMoment = $state.raw<MomentRow | null>(null);

  // Preferences live for the full session in this workspace, including writing.
  const adminCursor = cursorSettings("admin");
  let settings = $state<SystemSettings>();
  let collections = $state<CollectionWorkspace>();
  let seeding = $state(false);
  let recordPanel = $state<RecordPanel>();
  const isSavingAllSettings = $derived(Boolean(seeding || settings?.busy() || collections?.busy() || recordPanel?.busy()));

  // Mount the library on first visit. It owns resumable batches until sign-out.
  let mediaStorage = $state("");
  let library = $state<MediaLibrary>();
  let libraryModule = $state.raw<Promise<typeof import("./MediaLibrary.svelte")>>();
  function changeMediaStorage() { library?.changeMediaStorage(); }

  async function loadContentList(tab: "posts" | "moments") {
    if (currentTab !== tab) return;
    listBusy = true;
    listFailed = false;
    await contentList.read(tab, items => {
      listBusy = false;
      if (!items) {
        listFailed = true;
        return;
      }
      if (tab === "posts") {
        const rows = postRows(items);
        if (!rows) { listFailed = true; return; }
        posts = rows;
        postPage = Math.min(postPage, postPages);
        return;
      }
      const rows = momentRows(items);
      if (!rows) { listFailed = true; return; }
      moments = rows;
      momentPage = Math.min(momentPage, momentPages);
    });
  }

  const reader = createRecordReader();
  onDestroy(reader.cancel);
  let quickAlbum = $state(false);
  function closeQuickAlbum(saved = false) {
    quickAlbum = false;
    if (saved) void overview?.refresh();
  }
  let records = $state.raw<AdminRecords>();
  let loadingRecords = $state(false);
  let failedRecords = $state(false);
  const recordProps = $derived({
    adminLang, loading: loadingRecords, failed: failedRecords, signingOut, errorMsg,
    savingContent, submitContent, showMessage, refresh: refreshRecords,
  });

  function loadUsers(page: number, search: string) {
    userPage = page;
    userQuery = search;
    return refreshRecords();
  }

  async function refreshRecords() {
    const tab = currentTab;
    if (!isAdmin || !accessible(tab) || !isRecordTab(tab)) return;
    loadingRecords = true;
    failedRecords = false;
    await reader.read(tab, data => {
      loadingRecords = false;
      failedRecords = !data || (data.tab === "friends" && !data.info);
      if (!data) return;
      records = data;
      if (data.tab === "users") userPage = data.page;
    }, userPage, userQuery);
  }

  async function loadTabData(tab: TabType) {
    if (tab !== currentTab || !isAdmin || !accessible(tab)) return;
    if (tab === "posts" || tab === "moments") return loadContentList(tab);
    if (isRecordTab(tab)) return refreshRecords();
  }

  $effect(() => {
    if (writing) return;
    const selected = currentTab;
    void tick().then(() => {
      if (selected !== currentTab || writing) return;
      listElement?.parentElement?.querySelector<HTMLElement>('.admin-navigation [aria-current="page"]')
        ?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
    });
  });

  function switchTab(tab: TabType, writerLoadsList = false) {
    if (!accessible(tab)) return;
    if (currentTab === tab && isRecordTab(tab) && (recordPanel?.changed() || recordPanel?.busy())) return;
    if (currentTab !== tab) {
      if (library?.removing() || commentSending) return;
      if ((currentTab === "settings" || isRecordTab(currentTab)) && editorBusy) return showMessage(at.waitForTransfer, true);
      if (isSavingAllSettings) return showMessage(at.waitForTransfer, true);
      if (settingsChanged() && !window.confirm(at.discardEdits)) return;
      if (currentTab === "comments") { commentStart = "sources"; sourceFilter = undefined; }
      if (currentTab !== "overview") resumeSlot = "";
      if (activeEditor && !closeEditor()) return;
      document.querySelector<HTMLElement>("[data-admin-scroll]")?.scrollTo({ top: 0, behavior: "instant" });
      contentList.cancel();
      listFailed = false;
      reader.cancel();
      quickAlbum = false;
      records = undefined;
      loadingRecords = failedRecords = false;
      editorRequest++;
      listBusy = false;
    }
    if (currentTab === tab && (tab === "settings" || isCollectionKey(tab))) return;
    if (tab === "media") {
      if (currentTab === tab) library?.refresh();
      libraryModule ??= import("./MediaLibrary.svelte");
    }
    if (tab === "overview" && currentTab === "overview") void overview?.refresh();
    currentTab = tab;
    if (writerLoadsList) return;
    loadTabData(tab).catch((err) => {
      console.error(`Failed to load tab data for ${tab}:`, err);
    });
  }

  async function uploadWritingFiles(files: File[], destination: string) {
    const urls: string[] = [];
    const failed: string[] = [];
    pendingUploads++;
    try {
      for (const file of files) {
        try {
          const res = await uploadFile(file, destination);
          if (res.success && res.url) urls.push(editorMediaPath(res.url));
          else failed.push(res.error || file.name);
        } catch (error) { failed.push(error instanceof Error ? error.message : file.name); }
      }
      if (failed.length) {
        const error = `${failed.length} 张图片上传失败。${failed[0]}`;
        showMessage(error, true);
        if (!urls.length) throw new Error(error);
      }
      return urls;
    } finally { pendingUploads--; }
  }

  // Writing has its own URL and browser history. The hidden list stays
  // mounted, including search, pagination and keyboard focus on return.
  let writing = $state<WritingPage | null>(writingPage(location.pathname));
  let writingError = $state("");
  let writingTools = $state.raw<typeof import("./writing-tools")>();
  let writerBundleFailed = $state(false);
  const writerLoad = createEditorLoad(
    () => import("./writing-tools"),
    tools => writingTools = tools,
    () => writerBundleFailed = true,
  );

  // Use only metadata already visible to the authenticated editor. Never
  // show the previous form, a raw excerpt, or a draft from another item.
  const pendingPost = $derived.by(() => {
    if (!editor || writing?.kind !== "post" || !writing.id || writingError || writerBundleFailed) return;
    const id = writing.id;
    const item = activeEditor === "post" && postForm.id === id
      ? postForm : posts.find(post => post.id === id);
    if (!item) return;
    return {
      title: item.title, category: item.category, tags: postTags(item.tags).slice(0, 3),
      hasCover: !!item.image,
    };
  });

  let listElement: HTMLElement;
  let opener: HTMLElement | null = null;
  let listOffset = 0;
  const title = $derived(!writing ? at.adminConsole : writing.kind === "post"
    ? writing.id ? at.composer.editPost : at.composer.post
    : writing.id ? at.composer.editMoment : at.composer.newMoment);
  $effect(() => { document.title = "Shirine " + title; });

  function showWriting(page: WritingPage, remember = true) {
    if (remember) {
      listOffset = listElement?.scrollTop ?? 0;
      opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      pushWriter(writingPath(page, location.search));
    }
    writing = page;
    writingError = "";
  }

  let leavingForReader = false;
  function readerDestination(page: WritingPage, slug?: string) {
    if (location.hash !== "#reader" || !writing || writing.kind !== page.kind ||
        (writing.id && writing.id !== page.id)) return null;
    return readerPath(page, slug, adminLang);
  }

  function returnToList(navigated: boolean, destination?: string | null) {
    if (!writing) return;
    writerLoad.cancel();
    writing = null;
    writingError = "";
    editorRequest++;
    if (destination && !navigated) {
      leavingForReader = true;
      window.location.replace(destination);
      return;
    }
    if (!navigated && writingPage(location.pathname)) {
      if (history.state?.shirineWriter) history.back();
      else history.replaceState(history.state, "", writingPath(null, location.search));
    }
    void tick().then(() => {
      if (!writing && listElement) {
        listElement.scrollTop = listOffset;
        (opener?.isConnected ? opener : listElement).focus({ preventScroll: true });
      }
    });
  }

  function writeMoment(moment?: MomentRow) {
    momentCommentPolicy = "public";
    editingMoment = moment ?? null;
    momentForm = emptyMoment();
    if (moment) {
      momentForm = {
        id: moment.id,
        media:orderedMedia(moment.images,moment.videos,moment.video),
        imageUrl: "",
        tags: moment.tags.join(", "),
        content: stableEditorMedia(moment.content || ""),
        mood: moment.mood || "✨",
        category: moment.category || "",
        location: moment.location || "",
        pinned: Boolean(moment.pinned),
        draft: Boolean(moment.draft),
      };
    }
    beginEditor("moment");
  }

  async function loadWriting(page: WritingPage, remember = true, row?: MomentRow, review = false) {
    if (!editor) return;
    if (activeEditor || signingOut || deletingContent) return;
    openReview = review;
    showWriting(page, remember);
    writerBundleFailed = false;
    const signal = writerLoad.open();
    const request = ++editorRequest;
    const { kind, id } = page;
    if (kind === "post") {
      if (review) resumeSlot = "";
      else if (id && posts.some(p => p.id === id && p.unpublishedChanges)) resumeSlot = String(id);
      if (!id) startPost();
      else await readPost(id, request, signal);
    } else if (!id || row?.id === id) {
      writeMoment(row);
    } else {
      // Use the authenticated moment response for direct links and history
      // navigation. Never open an empty document if the read failed.
      await loadContentList("moments");
      if (signal.aborted || request !== editorRequest) return;
      const item = !listFailed && moments.find(entry => entry.id === id);
      if (item && typeof item.content === "string") writeMoment(item);
      else writingError = listFailed ? at.opening.readError : at.overviewPanel.noMatch;
    }
  }

  export function readLocation() {
    if (tagBusy) { showMessage(at.waitForTransfer, true); return false; }
    if (tagManagerModalOpen) closeTagManager();
    const page = writingPage(location.pathname);
    if (page && !editor) {
      writing = null;
      history.replaceState({ shirineStep: history.state?.shirineStep ?? 0 }, "", writingPath(null, location.search));
      switchTab(page.kind === "post" ? "posts" : "moments");
      showMessage(levels.restricted, true);
      return;
    }
    if (writing && page && page.id === writing.id && page.kind === writing.kind && activeEditor) return;
    if ((writing || activeEditor) && !requestExit(true)) return false;
    if (!page) return;
    const tab = page.kind === "post" ? "posts" : "moments";
    if (currentTab !== tab) {
      switchTab(tab, page.kind === "moment" && !!page.id);
      // A cancelled settings prompt or an in-flight save owns this screen.
      if (currentTab !== tab) return false;
    } else if (page.kind === "post" && !posts.length) void loadTabData("posts");
    else if (page.kind === "moment" && !page.id && !moments.length) void loadTabData("moments");
    resumeSlot = (page.kind === "moment" ? "moment-" : "") + (page.id || "new");
    void loadWriting(page, false);
  }

  onMount(() => {
    const message = /^#comment-((?:post|moment|album):[1-9]\d{0,9})-([1-9]\d{0,12})$/.exec(location.hash);
    if (!writing && message && accessible("comments")) {
      sourceFilter = {target:message[1],title:message[1],locate:Number(message[2])};
      commentStart = "published";
      switchTab("comments");
    }
    if (!writing && manager && location.hash === "#ai-service") {
      switchTab("settings");
    }
    if (writing) {
      const page = writing;
      writing = null;
      currentTab = page.kind === "post" ? "posts" : "moments";
      readLocation();
    }
    const cancelLoading = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing ||
          !writing || !document.querySelector("[data-writing-page] .writer-status")) return;
      event.preventDefault();
      closeEditor();
    };
    window.addEventListener("keydown", cancelLoading);
    return () => {
      editorRequest++;
      writerLoad.cancel();
      window.removeEventListener("keydown", cancelLoading);
    };
  });

  // --- Posts Operations ---
  function startPost() {
    postCommentPolicy = "public";
    editingPost = null;
    postForm = {
      id: 0,
      title: "",
      slug: "",
      content: "",
      description: "",
      category: "Default",
      tags: "",
      image: "",
      coverFocus: "",
      pinned: false,
      draft: false,
      encrypted: false,
      password: "",
      passwordHint: "",
      hideHomeContent: true,
      permissionType: "public",
      requiredPoints: 0,
    };
    beginEditor("post");
  }

  async function readPost(id: number, request: number, signal: AbortSignal) {
    try {
      const res = await postsApi.get(id, signal);
      if (signal.aborted || request !== editorRequest) return;
      const p = res.data || res.post;
      if (!res.success || p?.id !== id || typeof p.content !== "string") {
        writingError = res.error || copy.readFailure;
        return;
      }
      editingPost = p;
      postForm = postFormFrom(p);
      beginEditor("post");
    } catch {
      if (!signal.aborted && request === editorRequest) writingError = copy.readFailure;
    }
  }

  function reviewStatus(state?: "pending"|"returned", saved=false) {
    if (editingPost) editingPost = {...editingPost, reviewState:state};
    if (saved && activeEditor==="post" && editingPost) {
      // The writing fields have been shared. Changes to access or other
      // publishing controls remain private to this tab and still warn on exit.
      const current = postFormFrom(editingPost);
      for (const key of ["title","content","description","tags","category","coverFocus","image"] as const)
        current[key] = postForm[key];
      originalContent = JSON.stringify([current,postCommentPolicy]);
    }
  }

  function publishedReview() {
    if (!editingPost || activeEditor!=="post") return;
    const destination=readerDestination({kind:"post",id:editingPost.id},editingPost.slug);
    // Do not discard a different administrator's personal copy.
    finishEditor(false,destination);
    showMessage(at.overviewPanel.reviewPublished);
    if (!destination && currentTab==="posts") void loadContentList("posts");
    if (!destination && currentTab==="overview") void overview?.refresh();
  }

  let checkPanel=$state<PublicationChecks>();
  let checkModule=$state.raw<typeof import("./editions/PublicationChecks.svelte")>();
  const check=provideChecks(async input=>{
    try {
      checkModule??=await import("./editions/PublicationChecks.svelte");
      await tick();
      if (!checkPanel) return false;
      return await checkPanel.check(input);
    } catch {showMessage(copy.readFailure,true);return false;}
  });

  async function savePost() {
    if (!postForm.title.trim()) return showMessage(copy.enterTitle, true);
    const tagsArr = inputTags(postForm.tags);

    const hasPassword = hasAccessPassword(postForm.permissionType, postForm.encrypted);
    if (hasPassword && !postForm.password.trim() && !editingPost?.requiresPassword) {
      return showMessage(copy.missingPassword, true);
    }
    if (postForm.permissionType === "points_required" && !validPointCost(postForm.requiredPoints)) {
      return showMessage(copy.invalidPoints, true);
    }

    const payload = {
      ...postForm,
      editToken: editingPost?.editToken,
      tags: tagsArr,
      pinned: postForm.pinned ? 1 : 0,
      draft: postForm.draft ? 1 : 0,
      encrypted: hasPassword ? 1 : 0,
      password: hasPassword ? postForm.password.trim() || undefined : editingPost?.requiresPassword ? "" : undefined,
      passwordHint: hasPassword ? postForm.passwordHint.trim() : "",
      hideHomeContent: postForm.hideHomeContent ? 1 : 0,
      requiredPoints: Number(postForm.requiredPoints) || 0,
    };

    try {
      const current = postForm;
      if (!payload.draft && !await check(toPostCheck(payload))) return;
      const res = payload.id
        ? await postsApi.update(payload.id, payload)
        : await postsApi.create({ ...payload, commentPolicy: postCommentPolicy });
      if (res.success) {
        const cleared = current === postForm && await postStudio?.complete();
        showMessage(!cleared ? copy.savedConflict : payload.draft ? copy.draftSaved : copy.postPublished, !cleared);
        if (current === postForm) {
          const saved = res.data ?? res.post;
          const destination = cleared && !payload.draft
            ? readerDestination({ kind: "post", id: saved?.id }, saved?.slug) : null;
          finishEditor(false, destination);
          if (destination) return;
        }
        if (!payload.id) resetPostFilters();
        if (currentTab === "overview") void overview?.refresh();
        if (currentTab === "posts") void loadTabData("posts");
      } else {
        showMessage(res.error || at.inbox.failed, true);
      }
    } catch (err: any) {
      showMessage(err.message || at.inbox.failed, true);
    }
  }

  async function deleteContent(tab: "posts" | "moments", id: number) {
    if (rowsLocked || currentTab !== tab) return;
    const post = tab === "posts";
    if (!confirm(editions.confirmTrash)) return;
    editorRequest++;
    deletingContent = true;
    try {
      const res = await (post ? postsApi : momentsApi).delete(id);
      if (!res.success) return showMessage(res.error || at.inbox.failed, true);
      showMessage(post ? copy.postDeleted : copy.momentDeleted);
      if (currentTab === tab) void loadTabData(tab);
      else void overview?.refresh();
    } catch (err: any) {
      showMessage(err.message || at.inbox.failed, true);
    } finally {
      deletingContent = false;
    }
  }

  // --- Tags Management Operations ---
  function closeTagManager() {
    if (!tagBusy) tagManagerModalOpen = false;
  }

  function focusTaxonomy(name: string | false, kind: Taxonomy) {
    if (tagBusy) return;
    closeTagManager();
    if (taxSource === "moments") {
      resetMomentFilters();
      if (kind === "category") momentCategory = name; else momentTag = name;
    } else {
      resetPostFilters();
      if (kind === "category") postCategory = name; else postTag = name;
    }
    listElement?.scrollTo({top:0,behavior:"instant"});
  }

  function appliedTaxonomy(plan: TaxonomyPlan) {
    if (taxSource === "moments") {
      if (plan.kind === "tag" && momentTag === (plan.from || false)) momentTag = plan.to;
      if (plan.kind === "category" && momentCategory === (plan.from || false)) momentCategory = plan.to;
      momentPage = 1;
    } else if (plan.kind === "tag") {
      customTags = contentTags(customTags.map(tag => tag === plan.from ? plan.to : tag));
      if (postTag === (plan.from || false)) { postTag = plan.to; postPage = 1; }
    } else if (postCategory === (plan.from || false)) { postCategory = plan.to; postPage = 1; }
  }

  // --- Moments Operations ---
  async function saveMoment(form: MomentForm) {
    const editing = !!form.id;
    if (!form.content.trim()) return showMessage(copy.enterMoment, true);
    if (form.imageUrl.trim()) return showMessage(at.pendingImage, true);
    const {videos,photos,valid}=splitMedia(form.media);
    if (!valid) return showMessage(at.writing.badVideo,true);
    if (editingMoment && !form.draft &&
        changedPrivateText(stableEditorMedia(editingMoment.content || ""),form.content.trim()) &&
        !confirm(at.composer.privacyAlert)) return;
    try {
      const payload = {
        content: form.content.trim(), category: form.category.trim(), mood: form.mood.trim(), location: form.location.trim(),
        videos,
        images: photos.map(({ src, alt }) => ({ src, alt: alt.trim() })),
        pinned: form.pinned, draft: form.draft, tags: inputTags(form.tags),
      };
      if (!payload.draft && !await check({kind:"moment",id:form.id||0,content:payload.content,
          media:[...photos.map(p=>p.src),...videos.map(v=>v.cover).filter(Boolean)]}))return;
      const res = editing
        ? await momentsApi.update(form.id, { ...payload, editToken: editingMoment?.editToken })
        : await momentsApi.create({ ...payload, commentPolicy: momentCommentPolicy });
      if (!res.success) return showMessage(res.error || at.inbox.failed, true);
      const cleared = await composer?.complete();
      if (form === momentForm) {
        const destination = cleared && !form.draft
          ? readerDestination({ kind: "moment", id: (res.data ?? res.moment)?.id }) : null;
        finishEditor(false, destination);
        if (destination) return;
      }
      if (!editing) resetMomentFilters();
      showMessage(!cleared ? copy.savedConflict : form.draft ? copy.draftSaved : editing ? copy.momentUpdated : copy.momentPublished, !cleared);
      if (currentTab === "moments") void loadTabData("moments");
      else if (currentTab === "overview") void overview?.refresh();
    } catch (err: any) {
      showMessage(err.message || at.inbox.failed, true);
    }
  }

  // --- Clipboard & Upload Helpers ---
  async function uploadFile(file: File, destination = mediaStorage, transfer?:import("@services/resumable").TransferUI) {
    const bucket = await requireUploadStorage(destination);
    const result = await uploadMediaFile(file, bucket, undefined, transfer ?? {actor:authStore.user?.id??0});
    if (library && result.success && result.url && result.key) {
      const uploadedStorage = result.key.startsWith("_storage/") ? result.key.split("/")[1] : "r2";
      // A user may switch the browser's media bucket while an upload is in flight.
      if (mediaStorage && uploadedStorage !== mediaStorage) return result;
      const uploaded: MediaFile = {
        thumbnail: result.thumbnail, thumbnailBytes: result.thumbnailBytes,
        key: result.key, url: result.url, size: result.size ?? file.size,
        uploaded: result.uploaded || new Date().toISOString(),
        originalName: result.originalName || file.name,
        httpMetadata: { contentType: result.type || file.type },
      };
      library.uploaded(uploaded);
    }
    return result;
  }

  async function copyToClipboard(text: string) {
    if (!text) return;
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement("textarea");
        ta.value = text;
        const previous = document.activeElement;
        (document.querySelector("dialog[open]:modal") || document.body).appendChild(ta);
        try {
          ta.select();
          if (!document.execCommand("copy")) throw new Error();
        } finally {
          ta.remove();
          if (previous instanceof HTMLElement) previous.focus({ preventScroll: true });
        }
      }
      showMessage(at.assistant.copied);
    } catch {
      showMessage(at.syntax.failed, true);
    }
  }

  async function handleGenericUpload(e: Event, onUploaded: (url: string) => void) {
    const input = e.target as HTMLInputElement;
    if (!input.files || input.files.length === 0) return;
    const file = input.files[0];
    pendingUploads++;
    showMessage(`正在上传 ${file.name} 至所选存储桶...`);
    try {
      const res = await uploadFile(file);
      if (res.success && res.url) {
        showMessage("上传成功！");
        onUploaded(res.url);
      } else {
        showMessage(res.error || "上传失败", true);
      }
    } catch (err: any) {
      showMessage(err.message || "上传异常", true);
    } finally {
      pendingUploads--;
      input.value = "";
    }
  }

  const waitingForTab = $derived(loadingRecords || listBusy || (currentTab === "media" && library?.loading()));

  // Snapshot only the original form. Compare on exit, not on every keystroke.
  // Neither the draft nor access passwords are written to browser storage.
  let originalContent = "";
  function editorSnapshot(kind: ContentEditor) {
    switch (kind) {
      case "post": return JSON.stringify([postForm, postCommentPolicy]);
      case "moment": return JSON.stringify([momentForm, momentCommentPolicy]);
    }
  }

  const editorUploads=editingUploads();
  onDestroy(()=>{editorUploads.end();});
  let cleanup=$state.raw<{files:RecentUpload[]; written?:Promise<void>; back?:string|null}>();
  function closeUploadReview() {
    const back=cleanup?.back;
    cleanup=undefined;
    library?.refresh();
    if (back) { leavingForReader=true; location.replace(back); }
  }
  function beginEditor(kind: ContentEditor) {
    if (manager) editorUploads.start();
    editorRequest++;
    originalContent = editorSnapshot(kind);
    activeEditor = kind;
  }

  function editorChanged() {
    return activeEditor !== null && originalContent !== editorSnapshot(activeEditor);
  }

  function finishEditor(navigated = false, destination?: string | null) {
    editorUploads.end();
    resumeSlot = "";
    if (activeEditor === "post") { postForm.password = ""; editingPost = null; }
    if (activeEditor === "moment") editingMoment = null;
    originalContent = "";
    activeEditor = null;
    returnToList(navigated, destination);
  }

  function requestExit(navigated: boolean) {
    if (editorBusy) { showMessage(at.waitForTransfer, true); return false; }
    if (editorChanged() && !window.confirm(at.discardEdits)) return false;
    const source = activeEditor === "post" ? editingPost : editingMoment;
    const back = !navigated && writing?.id && source && !source.draft
      ? readerDestination(writing, "slug" in source ? source.slug : undefined) : null;
    const refresh = activeEditor === "post" && currentTab === "posts" && !back;
    const files=editorUploads.end();
    if(manager && files.length) {
      const written=activeEditor==="post"?postStudio?.pendingDraft():composer?.pendingDraft();
      cleanup={files,written,back};
    }
    finishEditor(navigated || !!(cleanup && back), cleanup?null:back);
    if (refresh) void loadContentList("posts");
    return true;
  }

  function closeEditor() { return requestExit(false); }

  function settingsChanged() {
    if (quickAlbum || currentTab==="editions" || isRecordTab(currentTab)) return !!recordPanel?.changed();
    if (currentTab === "settings") return !!settings?.changed();
    return isCollectionKey(currentTab) && !!collections?.changed();
  }

  const pendingTransfer = $derived(importingArticle || editorBusy || deletingContent || tagBusy || library?.transferring() || commentSending);
  $effect(() => {
    if (!isAdmin || signingOut || !(activeEditor || quickAlbum || pendingTransfer || pendingReply || currentTab==="editions" || isRecordTab(currentTab) || isCollectionKey(currentTab) || currentTab === "settings")) return;
    const warn = (event: BeforeUnloadEvent) => {
      if (authStore.reauthorizing || leavingForReader || (!pendingTransfer && !pendingReply && !editorChanged() && !isSavingAllSettings && !settingsChanged())) return;
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  });

  export function canSignOut() {
    if (pendingTransfer || isSavingAllSettings) {
      showMessage(at.waitForTransfer, true);
      return false;
    }
    return !(pendingReply || editorChanged() || settingsChanged()) || window.confirm(at.discardEdits);
  }

  // --- Seed Presets Operations ---
  async function handleSeedPresets(overwrite = false) {
    if (isSavingAllSettings || pendingTransfer) return showMessage(at.waitForTransfer, true);
    if (settingsChanged() && !window.confirm(at.discardEdits)) return;
    if (
      !confirm(
        overwrite
          ? "确定要恢复预设示例数据吗？此操作将重置数据库中现有的示例文章、相册、动态和友链。"
          : "确定将系统预设的示例数据（22 篇文章、6 条动态、精选相册与照片、3 个友链、4 首预设音乐）同步导入到数据库吗？"
      )
    )
      return;
    seeding = true;
    try {
      const res = await adminApi.seedPresets(overwrite);
      if (res.success) {
        showMessage("预设示例数据已成功同步到 D1 数据库！前台刷新即现，后台可自由编辑删除");
        if (currentTab === "overview") await overview?.refresh();
        else if (currentTab === "settings") await settings?.reload();
        else await loadTabData(currentTab);
      } else {
        showMessage(res.error || "同步失败", true);
      }
    } catch (err: any) {
      showMessage(err.message, true);
    } finally {
      seeding = false;
    }
  }
</script>

{#if checkModule}
  {@const Checks=checkModule.default}
  <Checks bind:this={checkPanel} lang={adminLang}/>
{/if}

{#snippet moduleReload()}
  <button type="button" data-asset-retry disabled={pendingTransfer || signingOut}
    class="m3-state-layer min-h-11 rounded-full bg-primary px-5 text-on-primary disabled:opacity-50"
    onclick={() => location.reload()}>{assetLabels.reload}</button>
{/snippet}

{#snippet pendingDialog(kind: "post" | "album" | "panel", label: string, cancel: () => void, failed = false)}
  <dialog use:showModalDialog data-record-dialog class="admin-modal pending-dialog" data-opening-dialog={kind}
    aria-label={label} oncancel={e => { e.preventDefault(); cancel(); }}>
    <div class="p-4 sm:p-5 flex items-center justify-between flex-wrap gap-3">
      {#if failed}
        <p role="alert">{assetLabels.message}</p>
      {:else}
        <AdminProgress {label} {kind}/>
      {/if}
      <div class="flex flex-wrap gap-2 ms-auto">
        <button type="button" data-dialog-close class="m3-state-layer min-h-11 rounded-full px-5 text-primary"
          onclick={() => cancel()}>{at.cancel}</button>
        {#if failed}{@render moduleReload()}{/if}
      </div>
    </div>
  </dialog>
{/snippet}

{#snippet moduleStatus(section: string, failed = false)}
  <div class="px-4 py-6 text-sm text-[var(--on-surface-variant)] flex flex-wrap items-center gap-3">
    {#if failed}
      <p role="alert">{assetLabels.message}</p>
      {@render moduleReload()}
    {:else}
      <AdminProgress compact label={at.opening.section.replace("{section}", section)}/>
    {/if}
  </div>
{/snippet}

{#snippet dateFilter(filter: WritingFilter | null, kind: WritingKind)}
  {#if filter}
    <button type="button" class="content-filter m3-state-layer" data-day-filter title={at.overviewPanel.reset}
      onclick={() => { if (kind === "posts") { postDay = null; postPage = 1; } else { momentDay = null; momentPage = 1; } }}>
      {dayDate(filter.day).toLocaleDateString(dateLocale, {timeZone:"UTC"})} · {filter.measure === "updated" ? at.overviewPanel.oldEdit : at.overviewPanel.firstRelease} ×
    </button>
  {/if}
{/snippet}

{#snippet writingOptions()}
  <option value="">{at.overviewPanel.default}</option>
  <option value="updatedAt">{at.overviewPanel.updated}</option>
  <option value="publishedAt">{at.overviewPanel.recentPublish}</option>
  <option value="createdAt">{at.overviewPanel.published}</option>
  <option value="comments">{at.overviewPanel.mostComments}</option>
{/snippet}

{#snippet listFeedback(tab: "posts" | "moments")}
  {#if listFailed}
    <div class="flex w-full flex-wrap items-center gap-2 text-sm">
      <span role="alert" class="text-error">{at.overviewPanel.listFailed}</span>
      <button type="button" class="content-filter m3-state-layer" onclick={() => loadTabData(tab)}>
        {getUserMenuText(adminLang).retry}
      </button>
    </div>
  {:else if listBusy}
    <AdminProgress compact label={at.opening.section.replace("{section}", at[tab])}/>
  {/if}
{/snippet}

{#snippet listPager(page: number, pages: number, goto: (next: number) => void)}
  {#if pages > 1}
    <nav aria-label={copy.page} class="flex flex-wrap justify-end items-center gap-3 mt-4 text-sm">
      <button type="button" class="px-4 py-2 rounded-full bg-[var(--surface-container)] hover:bg-[var(--surface-container-high)] disabled:opacity-50"
        disabled={waitingForTab || savingContent || failedRecords || page <= 1} onclick={() => goto(page - 1)}>{at.inbox.previous}</button>
      <span aria-live="polite">{page} / {pages}</span>
      <button type="button" class="px-4 py-2 rounded-full bg-[var(--surface-container)] hover:bg-[var(--surface-container-high)] disabled:opacity-50"
        disabled={waitingForTab || savingContent || failedRecords || page >= pages} onclick={() => goto(page + 1)}>{at.inbox.next}</button>
    </nav>
  {/if}
{/snippet}

    <!-- Main Admin Layout -->
    <div class="admin-workspace flex-1 flex flex-col md:flex-row min-h-0 overflow-hidden"
      hidden={!!writing} inert={!!writing}>
      <AdminNavigation {currentTab} {manager} {editor} {adminLang} {unreadComments} {navigate} select={switchTab} />

      <!-- Main Workspace -->
      <main bind:this={listElement} use:panelChange={writing ? "" : currentTab}
        aria-busy={waitingForTab} data-admin-scroll={!writing || undefined} tabindex="-1" class="flex-1 min-w-0 p-4 sm:p-6 md:p-8 overflow-y-auto min-h-0">
        {#if waitingForTab}
          <div class="workspace-progress" role="progressbar" aria-label={getUserMenuText(adminLang).loadingPanel}></div>
        {/if}
        {#if failedRecords}
          <div class="flex flex-wrap items-center gap-3 mb-4 text-sm" data-record-retry>
            <span role="alert" class="text-error">{at.overviewPanel.listFailed}</span>
            <button type="button" class="content-filter m3-state-layer" onclick={() => loadTabData(currentTab)}>
              {getUserMenuText(adminLang).retry}
            </button>
          </div>
        {/if}
        {#if currentTab === "overview"}
          {#if editor}
            <nav aria-label={editions.quick} class="mobile-fast-track">
              <button type="button" class="m3-state-layer" onclick={()=>loadWriting({kind:"moment",id:0})}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16v13H9l-5 4zm4 6h8m-4-4v8"/></svg>
                {at.overviewPanel.newMoment}
              </button>
              <button type="button" class="m3-state-layer" onclick={()=>loadWriting({kind:"post",id:0})}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l1-5L17 3l4 4-12 12zm11-15 4 4"/></svg>
                {at.overviewPanel.newPost}
              </button>
              <button type="button" class="m3-state-layer" onclick={()=>visitOverviewItem(manager?"pending":"unanswered")}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16v13H9l-5 4zm4 6 3 3 5-6"/></svg>
                {manager?editions.review:at.inbox.title}
              </button>
            </nav>
          {/if}
          <AdminOverview {manager} {editor} {owner} {openComments} bind:this={overview} lang={adminLang} name={authStore.user?.nickname || authStore.user?.username || "Shirine"}
            navigate={visitOverviewItem} onday={visitWritingDay} resume={resumeWriting} onunread={updateUnread} />

          {#if editor}
          <!-- Quick Actions -->
          <div class="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30">
            <h2 class="text-lg font-bold mb-4">{at.overviewPanel.actions}</h2>
            <div class="flex flex-wrap gap-3">
              <button
                onclick={() => loadWriting({ kind: "post", id: 0 })}
                class="px-5 py-2.5 rounded-xl bg-primary text-on-primary font-medium text-sm shadow hover:brightness-105 transition-all flex items-center gap-2"
              >
                <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4"/></svg>
                <span>{at.overviewPanel.newPost}</span>
              </button>
              <button
                onclick={() => quickAlbum = true}
                class="px-5 py-2.5 rounded-xl border border-[var(--outline-variant)]/40 hover:bg-[var(--surface-container)] font-medium text-sm transition-all flex items-center gap-2"
              >
                <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"/></svg>
                <span>{at.overviewPanel.newAlbum}</span>
              </button>
              <button type="button" onclick={() => loadWriting({ kind: "moment", id: 0 })}
                class="m3-state-layer rounded-full px-4 py-2 bg-[var(--primary-container)] text-[var(--on-primary-container)] text-sm font-semibold">
                {at.overviewPanel.newMoment}
              </button>
              {#if owner}
              <button
                onclick={() => handleSeedPresets(false)}
                class="px-5 py-2.5 rounded-xl border border-primary/40 bg-primary/10 text-primary hover:bg-primary/20 font-medium text-sm transition-all flex items-center gap-2"
                title="将系统所有预设文章、相册、动态和友链导入至 D1 数据库"
              >
                <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"/></svg>
                <span>同步预设示例到数据库</span>
              </button>
              {/if}
              {#if manager}
              <button
                onclick={() => switchTab("compass")}
                class="px-5 py-2.5 rounded-xl border border-[var(--outline-variant)]/40 hover:bg-[var(--surface-container)] font-medium text-sm transition-all flex items-center gap-2"
              >
                <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 20l-5.447-2.724A1 1 0 013 16.382V5.618a1 1 0 011.447-.894L9 7m0 13l6-3m-6 3V7m6 10l4.553 2.276A1 1 0 0021 18.382V7.618a1 1 0 00-.553-.894L15 4m0 13V4m0 0L9 7"/></svg>
                <span>管理站点罗盘</span>
              </button>
              <button
                onclick={() => switchTab("anime")}
                class="px-5 py-2.5 rounded-xl border border-[var(--outline-variant)]/40 hover:bg-[var(--surface-container)] font-medium text-sm transition-all flex items-center gap-2"
              >
                <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z"/></svg>
                <span>管理番剧清单</span>
              </button>
              <button
                onclick={() => switchTab("projects")}
                class="px-5 py-2.5 rounded-xl border border-[var(--outline-variant)]/40 hover:bg-[var(--surface-container)] font-medium text-sm transition-all flex items-center gap-2"
              >
                <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10"/></svg>
                <span>管理精选项目</span>
              </button>
              <button
                onclick={() => switchTab("devices")}
                class="px-5 py-2.5 rounded-xl border border-[var(--outline-variant)]/40 hover:bg-[var(--surface-container)] font-medium text-sm transition-all flex items-center gap-2"
              >
                <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"/></svg>
                <span>管理我的设备</span>
              </button>
              <button
                onclick={() => switchTab("skills")}
                class="px-5 py-2.5 rounded-xl border border-[var(--outline-variant)]/40 hover:bg-[var(--surface-container)] font-medium text-sm transition-all flex items-center gap-2"
              >
                <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 20l4-16m4 4l4 4-4 4M6 16l-4-4 4-4"/></svg>
                <span>管理技能清单</span>
              </button>
              <button
                onclick={() => switchTab("settings")}
                class="px-5 py-2.5 rounded-xl border border-[var(--outline-variant)]/40 hover:bg-[var(--surface-container)] font-medium text-sm transition-all flex items-center gap-2"
              >
                <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"/></svg>
                <span>配置签到积分与系统</span>
              </button>
              {/if}
            </div>
          </div>
          {/if}

        {:else if currentTab === "editions" && editor}
          {#await import("./editions/EditionCenter.svelte")}
            {@render moduleStatus(editions.workspace)}
          {:then {default:EditionCenter}}
            <EditionCenter bind:this={recordPanel} {manager} lang={adminLang} message={showMessage} edit={editEdition} />
          {:catch}
            {@render moduleStatus(editions.workspace,true)}
          {/await}
        {:else if currentTab === "posts"}
          <!-- Posts List & Controls -->
          <div class="flex flex-wrap gap-3 items-center justify-between mb-4">
            <div>
              <h1 class="text-2xl font-bold">{at.posts}</h1>
              <p class="text-xs text-[var(--on-surface-variant)] mt-1">{at.overviewPanel.postHint}</p>
            </div>
            {#if editor}
              <div class="flex flex-wrap items-center gap-3">
                <button
                  disabled={rowsLocked} onclick={() => (tagManagerModalOpen = true)}
                  class="px-4 py-2.5 rounded-full border border-[var(--outline-variant)]/40 hover:bg-[var(--surface-container)] text-xs font-semibold flex items-center gap-1.5 transition-all"
                >
                  <svg class="w-4 h-4 text-primary" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A1.994 1.994 0 013 12V7a4 4 0 014-4z"/></svg>
                  <span>{at.composer.taxTitle} ({existingTagsWithCount.length + categoryCounts.length})</span>
                </button>
                <button type="button" class="m3-state-layer content-filter inline-flex items-center gap-2 font-semibold"
                  aria-haspopup="dialog" disabled={rowsLocked} onclick={() => markdownOpen = true}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round">
                    <path d="M5 16v3a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3M12 3v12m-5-5 5 5 5-5"/>
                  </svg>
                  {at.composer.importMarkdown}
                </button>
                <button
                  onclick={() => loadWriting({ kind: "post", id: 0 })}
                  class="px-5 py-2.5 rounded-full bg-primary text-on-primary text-sm font-semibold shadow hover:brightness-105 flex items-center gap-2"
                >
                  <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4"/></svg>
                  <span>{at.composer.post}</span>
                </button>
              </div>
            {/if}
          </div>

          <div class="flex items-center flex-wrap gap-3 mb-4">
            <input type="search" bind:value={postSearch} oninput={() => postPage = 1}
              class="w-full sm:max-w-sm rounded-xl bg-[var(--surface-container-low)] text-sm px-4 py-3 border border-[var(--outline-variant)]/40"
              aria-label={at.overviewPanel.search} placeholder={at.overviewPanel.search} />
            <select class="content-filter" bind:value={postFilter} aria-label={at.composer.status} onchange={() => postPage = 1}>
              <option value="all">{at.overviewPanel.allPosts}</option>
              {#if editor}<option value="changed">{at.composer.changed}</option>
                <option value="review">{at.overviewPanel.reviewTitle} · {posts.filter(p => p.reviewState).length}</option>
                {#if manager}<option value="assigned">{at.overviewPanel.reviewTasks.assigned} · {posts.filter(p=>p.reviewTask==="assigned").length}</option>{/if}
                <option value="returned">{at.overviewPanel.reviewTasks.returned} · {posts.filter(p=>p.reviewTask==="returned").length}</option>
                <option value="submitted">{at.overviewPanel.reviewTasks.submitted} · {posts.filter(p=>p.reviewMine).length}</option>
              {/if}
              <option value="draft">{at.draft}</option><option value="published">{at.inbox.published}</option>
              <option value="pinned">{at.inbox.pinned}</option><option value="restricted">{at.overviewPanel.restricted}</option>
            </select>
            <select class="content-filter" bind:value={postCategory} aria-label={at.composer.category} onchange={() => postPage = 1}>
              <option value="">{at.overviewPanel.allCategories}</option>
              {#if missingPosts.category || postCategory===false}<option value={false}>{at.composer.unclassified} · {missingPosts.category}</option>{/if}
              {#each categoryCounts as item}<option value={item.name}>{item.name} · {item.count}</option>{/each}
            </select>
            <select class="content-filter" bind:value={postTag} aria-label={at.composer.tags} onchange={() => postPage = 1}>
              <option value="">{at.overviewPanel.allTags}</option>
              {#if missingPosts.tag || postTag===false}<option value={false}>{at.composer.untagged} · {missingPosts.tag}</option>{/if}
              {#each existingTagsWithCount as item}<option value={item.name}>{item.name} · {item.count}</option>{/each}
            </select>
            <select class="content-filter" bind:value={postOrder} aria-label={at.library.order} onchange={() => postPage = 1}>
              {@render writingOptions()}
            </select>
            {@render dateFilter(postDay, "posts")}
            {#if filtersSet}<button type="button" class="content-filter m3-state-layer" onclick={resetPostFilters}>{at.overviewPanel.reset}</button>{/if}
            {#if !tagManagerModalOpen}{@render listFeedback("posts")}{/if}
            {#if !listBusy && !listFailed}
              <span role="status" class="text-xs text-[var(--on-surface-variant)]">{copy.count.replace("{n}", String(matchingPosts.length))}</span>
            {/if}
          </div>
          <div class="bg-[var(--surface)] border border-[var(--outline-variant)]/30 rounded-2xl overflow-x-auto shadow-sm">
            <table class="admin-record-table w-full min-w-[44rem] text-left text-sm" aria-busy={listBusy}>
              <thead class="bg-[var(--surface-container-low)] border-b border-[var(--outline-variant)]/20 text-xs text-[var(--on-surface-variant)] uppercase">
                <tr>
                  <th class="px-6 py-3.5">{copy.title}</th>
                  <th class="px-4 py-3.5">{at.composer.category} / {at.composer.tags}</th>
                  <th class="px-4 py-3.5">{copy.access}</th>
                  <th class="px-4 py-3.5">{postDate === "updatedAt" ? at.overviewPanel.updated : postDate === "createdAt" ? at.overviewPanel.published : copy.date}</th>
                  <th class="px-6 py-3.5 text-right">{at.actions}</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-[var(--outline-variant)]/10">
                {#each matchingPosts.slice((postPage - 1) * listSize, postPage * listSize) as post (post.id)}
                  <tr class="hover:bg-[var(--surface-container-lowest)] transition-colors">
                    <td class="px-6 py-4">
                      <div class="font-semibold text-[var(--on-surface)] flex items-center gap-2">
                        {#if post.pinned}<span class="text-[10px] px-1.5 py-0.5 rounded bg-primary/10 text-primary">{at.inbox.pinned}</span>{/if}
                        {#if post.draft}<span class="text-[10px] px-1.5 py-0.5 rounded bg-[var(--surface-container)]">{at.draft}</span>{/if}
                        {#if editor && post.reviewState}
                          <button type="button" disabled={rowsLocked} data-open-post-review={post.id}
                            class="m3-state-layer shrink-0 text-xs rounded-full bg-[var(--primary-container)] text-[var(--on-primary-container)] px-3 py-2"
                            aria-label={at.overviewPanel.reviewTitle+" · "+post.title}
                            onclick={() => loadWriting({kind:"post",id:post.id},true,undefined,true)}>
                            {post.reviewTask ? at.overviewPanel.reviewTasks[post.reviewTask] : at.overviewPanel.reviewStatus[post.reviewState]}
                          </button>
                        {/if}
                        {#if editor && post.unpublishedChanges}<span class="text-[10px] rounded-full bg-[var(--primary-container)] text-[var(--on-primary-container)] px-2 py-1">{at.composer.changed}</span>{/if}
                        <span class="break-all">{post.title}</span>
                      </div>
                      <span class="text-xs text-[var(--on-surface-variant)]">{post.slug}</span>
                    </td>
                    <td class="px-4 py-4 text-xs">
                      {#if post.category?.trim()}
                        <button type="button" class="m3-state-layer text-primary bg-primary/10 rounded-full px-3 py-2"
                          onclick={() => focusTaxonomy(post.category.trim(),"category")}>{post.category}</button>
                      {:else}
                        <button type="button" class="m3-state-layer px-2 py-2 rounded-full text-[var(--on-surface-variant)]"
                          onclick={() => focusTaxonomy(false,"category")}>{at.composer.unclassified}</button>
                      {/if}
                      {#if post.tags.length}
                        <div class="flex flex-wrap mt-1">
                          {#each post.tags as tag (tag)}
                            <button type="button" class="m3-state-layer text-primary rounded-full px-2 py-2"
                              onclick={() => focusTaxonomy(tag,"tag")}>#{tag}</button>
                          {/each}
                        </div>
                      {/if}
                    </td>
                    <td class="px-4 py-4 text-xs">
                      {#if post.requiresPassword}
                        <span class="px-2 py-0.5 rounded bg-[var(--surface-container)] font-medium">{accessText.overlayPasswordRequired}</span>
                      {/if}
                      {#if post.permissionType === 'login_required'}
                        <span class="px-2 py-0.5 rounded bg-amber-500/10 text-amber-500 font-medium">{accessText.loginRequiredBadge}</span>
                      {:else if post.permissionType === 'points_required'}
                        <span class="px-2 py-0.5 rounded bg-purple-500/10 text-purple-500 font-medium">{accessText.pointsRequiredBadge.replace("{points}", String(post.requiredPoints))}</span>
                      {:else if !post.requiresPassword}
                        <span class="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-600 font-medium">{copy.open}</span>
                      {/if}
                    </td>
                    <td class="px-4 py-4 text-xs text-[var(--on-surface-variant)]">
                      {new Date(post[postDate] || post.createdAt).toLocaleDateString(dateLocale, { timeZone:"Asia/Shanghai" })}
                    </td>
                    <td class="px-6 py-4 text-right space-x-2">
                      <button type="button" class="text-primary hover:underline text-xs font-medium" disabled={rowsLocked}
                        title={commentsText.sameContent} onclick={() => openComments("post:" + post.id, post.title)}>{at.overviewPanel.comments} · {commentTotal(post)}</button>
                      {#if !editor}
                        <a href={`/posts/${(post.slug || String(post.id)).split("/").map(encodeURIComponent).join("/")}/`} target="_blank" rel="noopener" class="text-primary font-medium">{levels.browse}</a>
                      {:else}
                        <button disabled={rowsLocked} onclick={() => loadWriting({ kind: "post", id: post.id })} class="text-primary hover:underline text-xs font-medium disabled:opacity-40">{at.edit}</button>
                        {#if manager}
                          <button disabled={rowsLocked} onclick={() => deleteContent("posts", post.id)} class="text-error hover:underline text-xs font-medium disabled:opacity-40">{at.delete}</button>
                        {/if}
                      {/if}
                    </td>
                  </tr>
                {/each}
                {#if !matchingPosts.length && !listBusy && !listFailed}
                  <tr>
                    <td colspan="5" class="py-8 text-center text-xs text-[var(--on-surface-variant)]">{filtersSet ? at.overviewPanel.noMatch : copy.emptyPosts}</td>
                  </tr>
                {/if}
              </tbody>
            </table>
          </div>

          {@render listPager(postPage, postPages, next => { postPage = next; })}
        {:else if currentTab === "albums"}
          {#await import("./AlbumWorkspace.svelte")}
            {@render moduleStatus(at.albums)}
          {:then { default: Panel }}
            <Panel bind:this={recordPanel} {...recordProps} records={records?.tab === "albums" ? records : undefined}
              {editor} {manager} {openComments} {copyToClipboard} {pendingDialog}
              bind:mediaStorage {changeMediaStorage} {uploadFile} {handleGenericUpload} bind:pendingUploads />
          {:catch}
            {@render moduleStatus(at.albums, true)}
          {/await}

        {:else if currentTab === "moments"}
          <div class="flex items-center justify-between flex-wrap gap-4 mb-5">
            <div>
              <h1 class="text-2xl font-bold">{at.moments}</h1>
              <p class="text-xs text-[var(--on-surface-variant)] mt-1">{copy.momentHint}</p>
            </div>
            {#if editor}
              <div class="flex flex-wrap gap-2 items-center">
              <button
                  disabled={rowsLocked} onclick={() => (tagManagerModalOpen = true)}
                  class="px-4 py-2.5 rounded-full border border-[var(--outline-variant)]/40 hover:bg-[var(--surface-container)] text-xs font-semibold flex items-center gap-1.5 transition-all"
                >
                  <svg class="w-4 h-4 text-primary" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A1.994 1.994 0 013 12V7a4 4 0 014-4z"/></svg>
                  <span>{at.composer.taxTitle} ({momentTags.length + momentCategories.length})</span>
                </button>
              <button type="button" class="m3-state-layer flex items-center gap-2 rounded-full bg-primary text-on-primary px-5 min-h-11 text-sm font-semibold"
                onclick={() => loadWriting({ kind: "moment", id: 0 })}>
                <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="2"><path d="M5 12h14M12 5v14"/></svg>
                {at.composer.newMoment}
              </button>
              </div>
            {/if}
          </div>
          <div class="flex flex-wrap items-center gap-3 mb-4">
            <input type="search" bind:value={momentSearch} oninput={() => momentPage = 1}
              class="w-full sm:max-w-sm rounded-xl bg-[var(--surface-container-low)] text-sm px-4 py-3 border border-[var(--outline-variant)]/40"
              aria-label={at.overviewPanel.momentSearch} placeholder={at.overviewPanel.momentSearch}/>
            <select class="content-filter" bind:value={momentFilter} aria-label={at.overviewPanel.allMoments} onchange={() => momentPage = 1}>
              <option value="all">{at.overviewPanel.allMoments}</option><option value="published">{at.inbox.published}</option>
              <option value="draft">{at.draft}</option><option value="pinned">{at.inbox.pinned}</option>
            </select>
            <select class="content-filter" bind:value={momentCategory} aria-label={at.composer.category} onchange={() => momentPage = 1}>
              <option value="">{at.overviewPanel.allCategories}</option>
              {#if missingMoments.category || momentCategory===false}<option value={false}>{at.composer.unclassified} · {missingMoments.category}</option>{/if}
              {#each momentCategories as item}<option value={item.name}>{item.name} · {item.count}</option>{/each}
            </select>
            <select class="content-filter" bind:value={momentTag} aria-label={at.composer.tags} onchange={() => momentPage = 1}>
              <option value="">{at.overviewPanel.allTags}</option>
              {#if missingMoments.tag || momentTag===false}<option value={false}>{at.composer.untagged} · {missingMoments.tag}</option>{/if}
              {#each momentTags as item}<option value={item.name}>{item.name} · {item.count}</option>{/each}
            </select>
            <select class="content-filter" bind:value={momentOrder} aria-label={at.library.order} onchange={() => momentPage = 1}>
              {@render writingOptions()}
            </select>
            {@render dateFilter(momentDay, "moments")}
            {#if momentSearch || momentCategory !== "" || momentTag !== "" || momentFilter !== "all" || momentDay || momentOrder}
              <button type="button" class="content-filter m3-state-layer" onclick={resetMomentFilters}>
                {at.overviewPanel.reset}
              </button>
            {/if}
            {#if !tagManagerModalOpen}{@render listFeedback("moments")}{/if}
            {#if !listBusy && !listFailed}
              <span role="status" class="text-xs text-[var(--on-surface-variant)]">{at.composer.momentCount.replace("{n}",String(matchingMoments.length))}</span>
            {/if}
          </div>
          <!-- Moments List -->
          <div class="space-y-4 max-w-2xl" aria-busy={listBusy}>
            {#each matchingMoments.slice((momentPage-1)*listSize, momentPage*listSize) as moment (moment.id)}
              <div data-moment-id={moment.id} class="p-5 rounded-2xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 flex items-start justify-between">
                <div class="flex-1 min-w-0">
                  <div class="flex items-center gap-2 mb-2 text-xs flex-wrap">
                    <span class="text-base">{moment.mood || "✨"}</span>
                    <span class="font-semibold text-[var(--on-surface)]">{new Date(moment[momentDate] || moment.createdAt).toLocaleString(dateLocale, {timeZone:"Asia/Shanghai"})}</span>
                    {#if moment.location}<span class="text-[var(--on-surface-variant)]">· {moment.location}</span>{/if}
                    {#if moment.pinned}<span class="text-[10px] px-1.5 py-0.5 rounded bg-primary/10 text-primary font-bold">{at.inbox.pinned}</span>{/if}
                    {#if moment.draft}<span class="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-500 font-bold">{at.draft}</span>{/if}
                  </div>
                  <p class="text-sm leading-relaxed whitespace-pre-wrap">{audioCaptions(moment.content)}</p>
                  {#if moment.category || moment.tags?.length}
                    <div class="flex flex-wrap gap-2 mt-2">
                      {#if moment.category}
                        <button class="m3-state-layer text-xs text-primary bg-primary/10 rounded-full px-3 py-2"
                          onclick={() => focusTaxonomy(moment.category.trim(),"category")}>{moment.category}</button>
                      {/if}
                      {#each moment.tags as tag (tag)}
                        <button class="m3-state-layer text-xs text-primary rounded-full px-2 py-2"
                          onclick={() => focusTaxonomy(tag,"tag")}>#{tag}</button>
                      {/each}
                    </div>
                  {/if}
                  {#each (moment.videos ?? (moment.video ? [moment.video] : [])) as video}
                    <span class="text-xs text-[var(--primary)] break-all">▷ {video.title || video.id} · {video.provider === "bilibili" ? "Bilibili" : "YouTube"}</span>
                  {/each}
                  {#if moment.images.length > 0}
                    <div class="flex gap-2 mt-3 overflow-x-auto">
                      {#each moment.images as img}
                        <img src={img.src} alt={img.alt} class="w-12 h-12 rounded-xl object-cover ring-1 ring-primary/20" />
                      {/each}
                    </div>
                  {/if}
                </div>
                <div class="flex flex-wrap gap-2 justify-end ml-2">
                  <button type="button" class="text-xs text-primary font-medium hover:underline" disabled={rowsLocked}
                    title={commentsText.sameContent} onclick={() => openComments("moment:" + moment.id, publicExcerpt(moment.content.slice(0, 96)))}>{at.overviewPanel.comments} · {commentTotal(moment)}</button>
                  {#if editor}
                    <button disabled={rowsLocked} onclick={() => loadWriting({ kind: "moment", id: moment.id }, true, moment)} class="text-xs text-primary hover:underline font-medium disabled:opacity-40">{at.edit}</button>
                  {/if}
                  {#if manager}
                    <button disabled={rowsLocked} onclick={() => deleteContent("moments", moment.id)} class="text-xs text-error hover:underline font-medium disabled:opacity-40">{at.delete}</button>
                  {/if}
                </div>
              </div>
            {/each}
            {#if !matchingMoments.length && !listBusy && !listFailed}
              <div class="p-8 text-center text-xs text-[var(--on-surface-variant)] rounded-2xl border border-[var(--outline-variant)]/20 bg-[var(--surface)]">
                {moments.length ? at.overviewPanel.noMatch : copy.emptyMoments}
              </div>
            {/if}
          </div>

          {@render listPager(momentPage, momentPages, next => { momentPage = next; })}
        {:else if currentTab === "pages"}
          {#await import("./PageWorkspace.svelte")}
            {@render moduleStatus(at.pages)}
          {:then { default: Panel }}
            <Panel bind:this={recordPanel} {...recordProps} records={records?.tab === "pages" ? records : undefined}
              {editor} {manager} {owner} {pendingDialog} {pendingUploads} {handleSeedPresets}
              bind:mediaStorage {changeMediaStorage} {uploadWritingFiles} />
          {:catch}
            {@render moduleStatus(at.pages, true)}
          {/await}

        {:else if currentTab === "friends"}
          {#await import("./FriendWorkspace.svelte")}
            {@render moduleStatus(at.friends)}
          {:then { default: Panel }}
            <Panel bind:this={recordPanel} {...recordProps} records={records?.tab === "friends" ? records : undefined} />
          {:catch}
            {@render moduleStatus(at.friends, true)}
          {/await}

        {:else if currentTab === "users"}
          {#await import("./MemberWorkspace.svelte")}
            {@render moduleStatus(at.users)}
          {:then { default: Panel }}
            <Panel bind:this={recordPanel} {...recordProps} records={records?.tab === "users" ? records : undefined}
              {manager} {owner} {loadUsers} {listPager} query={userQuery} bind:search={userSearch} />
          {:catch}
            {@render moduleStatus(at.users, true)}
          {/await}

        {:else if isCollectionKey(currentTab)}
          {#key currentTab}
            <CollectionWorkspace bind:this={collections} section={currentTab} lang={adminLang}
              {showMessage} status={moduleStatus} />
          {/key}

        {:else if currentTab === "settings"}
          {#await import("./settings/SystemSettings.svelte")}
            {@render moduleStatus(at.settings)}
          {:then { default: Settings }}
            <Settings bind:this={settings} {adminCursor} {adminLang} {assetLabels} {showMessage} {moduleStatus}
              bind:mediaStorage {changeMediaStorage} {handleGenericUpload} {copyToClipboard}
              {handleSeedPresets} {seeding} />
          {:catch}
            {@render moduleStatus(at.settings, true)}
          {/await}

        {:else if currentTab === "comments"}
          {#await import("./DiscussionModeration.svelte")}
            {@render moduleStatus(at.inbox.title)}
          {:then { default: DiscussionModeration }}
            <DiscussionModeration {manager} {editor} bind:sourceFilter lang={adminLang} initial={commentStart} unread={unreadComments} onunread={updateUnread}
              {navigate} bind:drafts={replyDrafts} bind:sending={commentSending} />
          {:catch}
            {@render moduleStatus(at.inbox.title, true)}
          {/await}
        {:else if currentTab === "guide"}
          {#await import("./WritingGuide.svelte")}
            {@render moduleStatus(at.guide)}
          {:then { default: WritingGuide }}
            <WritingGuide lang={adminLang} {copyToClipboard} {moduleStatus} />
          {:catch}
            {@render moduleStatus(at.guide, true)}
          {/await}
        {/if}

        {#if libraryModule}
          {#await libraryModule}
            {#if currentTab === "media"}{@render moduleStatus(at.media)}{/if}
          {:then { default: Library }}
            <Library bind:this={library} active={currentTab === "media"} {adminLang} {manager} {editor}
              bind:mediaStorage actor={authStore.user?.id??0} {uploadFile} {copyToClipboard} {showMessage} {errorMsg} {successMsg} />
          {:catch}
            {#if currentTab === "media"}{@render moduleStatus(at.media, true)}{/if}
          {/await}
        {/if}
      </main>
    </div>

  {#if writing && editor}
    <main class="writing-page" data-writing-page={writing.kind} aria-label={title}>
      {#if writingError || !activeEditor || !writingTools}
        <WritingPending lang={adminLang} kind={writing.kind} {title} post={pendingPost}
          author={authStore.user?.nickname || authStore.user?.username || "Shirine"}
          avatar={authStore.user?.avatar || "/assets/avatars/frieren.webp"}
          reading={!activeEditor && !!writing.id} close={closeEditor}
          error={writerBundleFailed ? assetLabels.message : writingError}
          reload={writerBundleFailed}
          retryLabel={writerBundleFailed ? assetLabels.reload : getUserMenuText(adminLang).retry}
          retry={() => {
            if (writerBundleFailed) location.reload();
            else if (writing) void loadWriting(writing, false, undefined, openReview);
          }}/>
      {:else}
        {@const { PostStudio, MomentComposer } = writingTools}
        {#if activeEditor === "post"}
          <PostStudio live={editingPost} {manager} {openReview} onreview={reviewStatus} onapprove={publishedReview}
            onreviewbusy={value => reviewingPost=value} liveToken={editingPost && !editingPost.draft ? editingPost.editToken ?? "" : ""} resume={resumeSlot === String(postForm.id || "new")} bind:this={postStudio} lang={adminLang} bind:form={postForm} bind:policy={postCommentPolicy}
            bind:storage={mediaStorage} changeStorage={changeMediaStorage} upload={uploadWritingFiles}
            busy={editorBusy} saving={savingContent || signingOut} savedPassword={!!editingPost?.requiresPassword}
            categories={existingCategories} tags={existingTagsWithCount} error={errorMsg} message={successMsg}
            onclose={closeEditor} onsave={() => submitContent(savePost)} />
        {:else}
          <MomentComposer categories={momentCategories.map(item=>item.name)} tags={momentTags.map(item=>item.name)} resume={resumeSlot === "moment-" + (momentForm.id || "new")} bind:this={composer} bind:form={momentForm} bind:policy={momentCommentPolicy}
            lang={adminLang} bind:storage={mediaStorage} changeStorage={changeMediaStorage} upload={uploadWritingFiles}
            busy={editorBusy} saving={savingContent || signingOut} message={errorMsg} avatar={authStore.user?.avatar || ""}
            name={authStore.user?.nickname || authStore.user?.username || "Shirine"} onclose={closeEditor}
            onsave={() => submitContent(() => saveMoment(momentForm))} />
        {/if}
      {/if}
    </main>
  {/if}

  {#if cleanup && manager}
    {#await import("./UploadReview.svelte")}
      {@render pendingDialog("panel", at.media, closeUploadReview)}
    {:then { default: UploadReview }}
      <UploadReview lang={adminLang} files={cleanup.files} written={cleanup.written} onclose={closeUploadReview}/>
    {:catch}
      {@render pendingDialog("panel", at.media, closeUploadReview, true)}
    {/await}
  {/if}

  {#if quickAlbum && currentTab === "overview" && editor}
    {#await import("./AlbumWorkspace.svelte")}
      {@render pendingDialog("album", at.opening.album, closeQuickAlbum)}
    {:then { default: Album }}
      <Album {...recordProps} bind:this={recordPanel} quickClose={closeQuickAlbum}
        {editor} {manager} {openComments} {copyToClipboard} {pendingDialog}
        bind:mediaStorage {changeMediaStorage} {uploadFile} {handleGenericUpload} bind:pendingUploads />
    {:catch}
      {@render pendingDialog("album", at.albums, closeQuickAlbum, true)}
    {/await}
  {/if}

  {#if markdownOpen && editor}
    {#await import("./MarkdownImport.svelte")}
      {@render pendingDialog("post", at.opening.markdown, () => markdownOpen = false)}
    {:then {default:MarkdownImport}}
      <MarkdownImport lang={adminLang} bind:busy={importingArticle} bind:storage={mediaStorage} changeStorage={changeMediaStorage}
        upload={uploadFile} open={openedImport} close={()=>markdownOpen=false}/>
    {:catch}
      {@render pendingDialog("post", at.composer.importMarkdown, () => markdownOpen = false, true)}
    {/await}
  {/if}

  {#if tagManagerModalOpen && editor && (currentTab === "posts" || currentTab === "moments")}
    {#await import("./TaxonomyManager.svelte")}
      {@render pendingDialog("panel", at.composer.taxTitle, closeTagManager)}
    {:then { default: TaxonomyManager }}
      <TaxonomyManager {adminLang} {taxSource} items={taxSource === "moments" ? moments : posts}
        labels={taxSource === "moments" ? momentLabels : postLabels} bind:tagBusy bind:taxonomy
        {rowsLocked} {listBusy} {listFailed} {listFeedback} {errorMsg} {successMsg}
        {showMessage} {loadContentList} {closeTagManager} {focusTaxonomy} applied={appliedTaxonomy}
        addTag={name => customTags = [...customTags, name]} />
    {:catch}
      {@render pendingDialog("panel", at.composer.taxTitle, closeTagManager, true)}
    {/await}
  {/if}

<style>
  .content-filter {
    max-width: 100%;
    min-height: 42px;
    padding: .55rem .8rem;
    border-radius: .8rem;
    background: var(--surface-container);
    color: var(--on-surface);
    font-size: .85rem;
  }
  button.content-filter { color: var(--primary); }
  .pending-dialog { width: min(94vw, 26rem); }
  .pending-dialog button[data-dialog-close] { background: var(--surface-container); }
  .mobile-fast-track { display:none; }
  @media (max-width:767px) {
    .mobile-fast-track { display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:.4rem;margin:0 0 1rem; }
    .mobile-fast-track button { display:grid; justify-items:center; gap:.25rem; border-radius:1.1rem; background:var(--secondary-container); color:var(--on-secondary-container); min-height:64px; padding:.65rem .25rem; font-size:.8rem; font-weight:600; overflow-wrap:anywhere; }
    .mobile-fast-track button:first-child { background:var(--primary); color:var(--on-primary); }
    .mobile-fast-track svg { height:20px; width:20px; fill:none; stroke:currentColor; stroke-width:1.75; stroke-linejoin:round; stroke-linecap:round; }
  }
  .admin-workspace[hidden] { display: none; }
  .writing-page {
    flex: 1; min-height: 0; width: 100%; background: var(--surface); color: var(--on-surface);
  }
  [data-admin-scroll] { scroll-padding-block: 1rem; }
  /* Let every final action scroll clear of the default character and toolbar
     without changing the visitor's chosen position or visibility. */
  :global(body:has(#shirine-mascot[aria-hidden="false"])) [data-admin-scroll] {
    --admin-bottom-room: calc(clamp(12.5rem, 25vw + 5rem, 15rem) + env(safe-area-inset-bottom, 0px));
    padding-block-end: var(--admin-bottom-room);
    scroll-padding-block-end: min(var(--admin-bottom-room), 40dvh);
  }
</style>
