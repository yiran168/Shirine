<script lang="ts">
  import { canEdit, canManage, workspaceAccess, type WorkspaceAccess } from "../../../../shared/workspace-access";
  import { audioCaptions, publicExcerpt } from "../../../../shared/content-excerpt";
  import { workspaceText } from "@i18n/workspace";
  import { contentTags, inputTags } from "../../../../shared/content-tags";
  import { postFormFrom } from "@utils/post-review";
  import { getContentText } from "@i18n/adminContent";
  import { getPermissionText } from "@i18n/permission";
  import { dialogExit, showModalDialog } from "@utils/modal-dialog";
  import { panelChange } from "@utils/motion";
  import { cursorSettings } from "@utils/cursor-settings.svelte";
  import type { CursorLabels } from "@i18n/cursor";
  import { onDestroy, onMount, tick } from "svelte";
  import { readerPath, writingPage, writingPath, type WritingPage } from "@utils/writing-page";
  import { editorMediaPath, stableEditorMedia, type MediaFile } from "@utils/media-library";
  import CoverFocus from "./CoverFocus.svelte";
  import AdminProgress from "./AdminProgress.svelte";
  import WritingPending from "./WritingPending.svelte";
  import type PostStudioComponent from "./PostStudio.svelte";
  import type MomentComposerComponent from "./MomentComposer.svelte";
  import { createContentListReader } from "@utils/admin-content-list";
  import { createEditorLoad } from "@utils/editor-load";
  import { momentVideo } from "../../../../shared/moment-video";
  import { emptyMoment, type MomentForm } from "@utils/moment-form";
  import { getUserMenuText } from "@i18n/userMenu";
  import { hasAccessPassword, validPointCost } from "../../../../shared/content-access";
  import ContentAccessFields from "./ContentAccessFields.svelte";
  import { requireUploadStorage } from "../../services/storage";
  import { albumPath } from "@utils/album-path";
  import StoragePicker from "./StoragePicker.svelte";
  import DiscussionPolicy from "./DiscussionPolicy.svelte";
  import InitialCommentPolicy from "./InitialCommentPolicy.svelte";
  import AdminOverview, { type OverviewLink } from "./AdminOverview.svelte";
  import { authStore } from "../../stores/auth";
  import {
    adminApi,
    postsApi,
    albumsApi,
    momentsApi,
    pagesApi,
    friendsApi,
    configApi,
    request as apiRequest,
    uploadFile as uploadMediaFile,
  } from "../../services/api";
  import { getDiscussionText } from "@i18n/discussion";
  import { getAdminText } from "@i18n/adminI18n";
  import { isCollectionKey } from "../../../../shared/site-sections";
  import AdminNavigation from "./AdminNavigation.svelte";
  import { canOpenTab, type AdminTab as TabType } from "./admin-tabs";
  import type MediaLibrary from "./MediaLibrary.svelte";
  import CollectionWorkspace from "./collections/CollectionWorkspace.svelte";
  import type SystemSettings from "./settings/SystemSettings.svelte";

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
  let sourceFilter = $state<{ target: string; title: string }>();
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
  function openComments(target: string, title: string) {
    if (pendingTransfer) return;
    sourceFilter = { target, title: title?.trim().slice(0, 96) || target };
    commentStart = "published";
    switchTab("comments");
  }
  const accessible = (tab: TabType) => canOpenTab(tab, manager);

  import { commentTotal, orderWriting, writingDay, dayDate, type WritingKind, type WritingFilter } from "../../../../shared/writing-calendar";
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

  function visitOverviewItem(item: OverviewLink) {
    if (item === "pending" || item === "unanswered" || item === "published") {
      commentStart = item;
      switchTab("comments");
    } else if (item === "drafts" || item === "posts") {
      resetPostFilters();
      if (item === "drafts") postFilter = "draft";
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
  let posts = $state<any[]>([]);
  let postCommentPolicy = $state("public");
  let albumCommentPolicy = $state("public");
  let momentCommentPolicy = $state("public");
  let postPage = $state(1);
  let userPage = $state(1);
  let userPages = $state(1);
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
  const matchingPosts = $derived.by(() => {
    const term = postSearch.trim().toLowerCase();
    const matches = posts.filter(p => {
      if (!writingDay(p, postDay)) return false;
      if (postFilter === "changed" && !p.unpublishedChanges) return false;
      if (postFilter === "pinned" && !p.pinned || postFilter === "draft" && !p.draft ||
          postFilter === "published" && p.draft || postFilter === "restricted" && !p.requiresPassword && p.permissionType === "public") return false;
      const tags = postTags(p.tags);
      if (!matchesLabels(p.category, tags, postCategory, postTag)) return false;
      return !term || [p.title, p.slug, p.category, ...tags]
        .some(field => typeof field === "string" && field.toLowerCase().includes(term));
    });
    return orderWriting(matches, postOrder);
  });
  const postPages = $derived(Math.max(1, Math.ceil(matchingPosts.length / listSize)));
  const contentList = createContentListReader();
  onDestroy(contentList.cancel);
  let userRequest = 0;
  let editorRequest = 0;
  let savingContent = $state(false);
  let pendingUploads = $state(0);
  const editorBusy = $derived(savingContent || pendingUploads > 0);
  async function submitContent(save: () => Promise<void>) {
    if (editorBusy) return;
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
  type ContentEditor = "post" | "album" | "moment" | "page";
  let activeEditor = $state<ContentEditor | null>(null);

  let editingPost = $state<any>(null);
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

  // Albums State
  let albums = $state<any[]>([]);
  const albumModalOpen = $derived(activeEditor === "album");
  let editingAlbum = $state<any>(null);
  let albumForm = $state({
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
    photosText: "", // JSON or newline separated URLs
  });
  let lastUploadedAlbumPhotoUrl = $state("");

  // Derived Categories and Tags for posts
  const DEFAULT_CATEGORIES = ["随笔", "生活", "技术", "设计"];
  const existingCategories = $derived.by(() => {
    const set = new Set<string>(DEFAULT_CATEGORIES);
    for (const p of posts) {
      if (p.category && String(p.category).trim()) {
        set.add(String(p.category).trim());
      }
    }
    return Array.from(set).sort();
  });

  let customTags = $state<string[]>([]);
  let newTagName = $state("");
  function postTags(tags: unknown) {
    return typeof tags === "string" ? inputTags(tags) : contentTags(tags);
  }

  const existingTagsWithCount = $derived.by(() => {
    const map: Record<string, number> = Object.create(null);
    for (const ct of customTags) {
      map[ct] = 0;
    }
    for (const p of posts) {
      for (const tag of postTags(p.tags)) map[tag] = (map[tag] || 0) + 1;
    }
    return Object.entries(map).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
  });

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

  import TaxonomyReview from "./TaxonomyReview.svelte";
  import { taxonomyPreview, retryTaxonomy, runTaxonomy, type TaxonomyPlan, type Taxonomy } from "@utils/post-taxonomy";
  let taxonomy = $state<Taxonomy>("tag");
  let taxPlan = $state<TaxonomyPlan>();
  let taxPending = $state(false);
  let taxPaused = $state(false);
  let taxMerging = $state(false);
  const categoryCounts = $derived(groupedNames(posts.map(p => p.category || "")));
  // A separate non-string value keeps names such as "all" or "未分类" selectable.
  function matchesLabels(value:string | undefined, labels:string[], category:string | false, tag:string | false) {
    if (category === false ? !!value?.trim() : category && value?.trim() !== category) return false;
    return tag === false ? labels.length === 0 : !tag || labels.includes(tag);
  }
  function missingLabels(rows:{category?:string;tags:unknown}[]) {
    return {category:rows.filter(row=>!row.category?.trim()).length, tag:rows.filter(row=>!postTags(row.tags).length).length};
  }
  const missingPosts=$derived(missingLabels(posts));

  // Tag Manager State
  let tagManagerModalOpen = $state(false);
  let renamingOldTag = $state("");
  let renamingNewTag = $state("");
  let fillMissing = $state(false);

  // Moments State
  let moments = $state<any[]>([]);
  let momentSearch = $state("");
  let momentTag = $state<string | false>("");
  let momentCategory = $state<string | false>("");
  const momentRows = $derived(moments.map(m => ({ id:m.id, draft:!!m.draft, tags:postTags(m.tags),
    category:m.category || "", title:publicExcerpt(m.content || "").slice(0,80) || "#" + m.id })));
  function groupedNames(values: string[]) {
    const counts = new Map<string,number>();
    for (const name of values) if (name.trim()) counts.set(name.trim(),(counts.get(name.trim()) || 0)+1);
    return [...counts].map(([name,count])=>({name,count})).sort((a,b)=>b.count-a.count || a.name.localeCompare(b.name));
  }
  const momentCategories = $derived(groupedNames(momentRows.map(row=>row.category)));
  const momentTags = $derived(groupedNames(momentRows.flatMap(row=>row.tags)));
  const taxSource = $derived(currentTab === "moments" ? "moments" : "posts");
  const missingMoments=$derived(missingLabels(momentRows));
  const missingCount=$derived((taxSource==="moments"?missingMoments:missingPosts)[taxonomy]);
  const taxItems = $derived(taxSource === "moments" ? momentRows : posts);
  const taxonomyRows = $derived(taxSource === "moments"
    ? taxonomy === "tag" ? momentTags : momentCategories
    : taxonomy === "tag" ? existingTagsWithCount : categoryCounts);
  let momentFilter = $state("all");
  let momentPage = $state(1);
  const matchingMoments = $derived.by(() => {
    const term = momentSearch.trim().toLowerCase();
    const matches = moments.filter(m => {
      if (!writingDay(m, momentDay)) return false;
      if (momentFilter === "pinned" && !m.pinned || momentFilter === "draft" && !m.draft || momentFilter === "published" && m.draft) return false;
      if (!matchesLabels(m.category,postTags(m.tags),momentCategory,momentTag)) return false;
      return !term || [m.content,m.category,m.location,m.mood,...(Array.isArray(m.tags) ? m.tags : [])]
        .some(field => typeof field === "string" && field.toLowerCase().includes(term));
    });
    return orderWriting(matches, momentOrder);
  });
  const momentPages = $derived(Math.max(1, Math.ceil(matchingMoments.length / listSize)));
  let momentForm = $state(emptyMoment());
  let editingMoment = $state<any>(null);

  // Pages State
  import LegalSettingsPanel from "./LegalSettings.svelte";
  import { parseLegal, legalIds, type LegalSettings } from "../../../../shared/legal-pages";
  let pages = $state<any[]>([]);
  let policies = $state.raw<LegalSettings | null>(null);
  let linkedPages = $state.raw<number[]>([]);
  const pageModalOpen = $derived(activeEditor === "page");
  let editingPage = $state<any>(null);
  let pageForm = $state({
    id: 0,
    title: "",
    slug: "",
    icon: "",
    content: "",
    status: "published",
  });

  const BUILTIN_PAGE_ICONS = [
    { name: "article", icon: "material-symbols:article-outline-rounded", label: "📄 文章" },
    { name: "info", icon: "material-symbols:info-outline-rounded", label: "ℹ️ 关于" },
    { name: "code", icon: "material-symbols:code-rounded", label: "💻 项目" },
    { name: "devices", icon: "material-symbols:devices-rounded", label: "📱 设备" },
    { name: "psychology", icon: "material-symbols:psychology-outline-rounded", label: "🧠 技能" },
    { name: "explore", icon: "material-symbols:explore-outline-rounded", label: "🧭 罗盘" },
    { name: "movie", icon: "material-symbols:movie-outline-rounded", label: "🎬 番剧" },
    { name: "photo", icon: "material-symbols:photo-library-outline-rounded", label: "🖼️ 相册" },
    { name: "chat", icon: "material-symbols:chat-bubble-outline-rounded", label: "💬 动态" },
    { name: "link", icon: "material-symbols:link-rounded", label: "🔗 友链" },
    { name: "history", icon: "material-symbols:history-rounded", label: "⏳ 时间线" },
    { name: "menu_book", icon: "material-symbols:menu-book-outline-rounded", label: "📖 手册" },
    { name: "folder", icon: "material-symbols:folder-outline-rounded", label: "📁 分类" },
    { name: "tag", icon: "material-symbols:tag-rounded", label: "🏷️ 标签" },
    { name: "music", icon: "material-symbols:music-note-rounded", label: "🎵 音乐" },
    { name: "star", icon: "material-symbols:star-outline-rounded", label: "⭐ 收藏" },
    { name: "mail", icon: "material-symbols:mail-outline-rounded", label: "✉️ 联系" },
    { name: "rss", icon: "material-symbols:rss-feed-rounded", label: "📡 订阅" },
    { name: "help", icon: "material-symbols:help-outline-rounded", label: "❓ 帮助" },
    { name: "settings", icon: "material-symbols:settings-outline-rounded", label: "⚙️ 设置" },
  ];

  // Friends State
  let friends = $state<any[]>([]);
  import FriendReturn from "./FriendReturn.svelte";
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

  // Users State
  let users = $state<any[]>([]);
  let userPointsModalOpen = $state(false);
  let targetUser = $state<any>(null);
  let adjustPointsDelta = $state(0);

  let friendApplyInfo = $state({
    name: "Shirine",
    url: "https://github.com/yiran168/Shirine",
    avatar: "/assets/images/demo-avatar.webp",
    desc: "The rain remembers what the sky forgot to say.",
  });
  // Preferences live for the full session in this workspace, including writing.
  const adminCursor = cursorSettings("admin");
  let settings = $state<SystemSettings>();
  let collections = $state<CollectionWorkspace>();
  let seeding = $state(false);
  const isSavingAllSettings = $derived(Boolean(seeding || settings?.busy() || collections?.busy()));

  // Mount the library on first visit. It owns resumable batches until sign-out.
  let mediaStorage = $state("");
  let library = $state<MediaLibrary>();
  let libraryModule = $state.raw<Promise<typeof import("./MediaLibrary.svelte")>>();
  function changeMediaStorage() { library?.changeMediaStorage(); }

  onDestroy(() => { navigationRequest++; });
  let friendSettingsReady = $state(false);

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
        posts = items;
        postPage = Math.min(postPage, postPages);
        return;
      }
      moments = items;
      momentPage = Math.min(momentPage, momentPages);
    });
  }

  async function loadUsers(page: number): Promise<void> {
    if (currentTab !== "users") return;
    const revision = ++userRequest;
    failedTab = undefined;
    listBusy = true;
    try {
      const res = await adminApi.getUsers({ page, pageSize: listSize, search: userQuery });
      if (revision !== userRequest) return;
      if (!res.success) { failedTab = "users"; return; }
      userPages = Math.max(1, res.pagination?.totalPages || 1);
      if (page > userPages) return loadUsers(userPages);
      userPage = page;
      users = res.data || [];
    } catch {
      if (revision === userRequest) failedTab = "users";
    } finally {
      if (revision === userRequest) listBusy = false;
    }
  }

  let navigationRequest = 0;
  let loadingTab = $state<TabType>();
  let failedTab = $state<TabType>();

  // Only the active request may apply list data or settle its loading state.
  async function loadTabData(tab: TabType) {
    if (!isAdmin || !accessible(tab) || currentTab !== tab || tab === "media" || tab === "settings" || isCollectionKey(tab)) return;
    const revision = ++navigationRequest;
    failedTab = undefined;
    loadingTab = tab;
    try {
      if (tab === "posts" || tab === "moments") {
        await loadContentList(tab);
      } else if (tab === "albums") {
        const res = await albumsApi.list();
        if (revision !== navigationRequest) return;
        if (res.success) albums = res.data || [];
        else failedTab = tab;
      } else if (tab === "pages") {
        const res = await pagesApi.list();
        if (revision !== navigationRequest) return;
        if (!res.success) failedTab = tab;
        else {
          pages = res.data || [];
          policies = parseLegal(res.legal);
          linkedPages = res.linkedPages || [];
        }
      } else if (tab === "friends") {
        const [friendsRes, siteRes] = await Promise.all([
          friendsApi.list(),
          configApi.getSite("friends"),
        ]);
        if (revision !== navigationRequest) return;
        if (!friendsRes.success || !siteRes.success) failedTab = tab;
        if (friendsRes.success) friends = friendsRes.data || [];
        friendSettingsReady = Boolean(siteRes.success && siteRes.data);
        if (siteRes.success && siteRes.data?.friendApplyInfo) {
          friendApplyInfo = { ...friendApplyInfo, ...siteRes.data.friendApplyInfo };
        }
      } else if (tab === "users") {
        await loadUsers(userPage);
      }
    } catch (err) {
      if (revision !== navigationRequest) return;
      failedTab = tab;
      console.error(err);
    } finally {
      if (revision === navigationRequest) loadingTab = undefined;
    }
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
    if (currentTab !== tab) {
      if (library?.removing() || commentSending) return;
      if (currentTab === "settings" && pendingUploads) return showMessage(at.waitForTransfer, true);
      if (isSavingAllSettings) return showMessage(at.waitForTransfer, true);
      if (settingsChanged() && !window.confirm(at.discardEdits)) return;
      if (currentTab === "comments") { commentStart = "sources"; sourceFilter = undefined; }
      if (currentTab !== "overview") resumeSlot = "";
      if (activeEditor && !closeEditor()) return;
      document.querySelector<HTMLElement>("[data-admin-scroll]")?.scrollTo({ top: 0, behavior: "instant" });
      contentList.cancel();
      listFailed = false;
      userRequest++;
      navigationRequest++;
      cancelAlbumRead();
      loadingTab = failedTab = undefined;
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

  function writeMoment(moment?: any) {
    momentCommentPolicy = "public";
    editingMoment = moment ?? null;
    momentForm = emptyMoment();
    if (moment) {
      const photos: (string | { src: string; alt?: string })[] = Array.isArray(moment.images) ? moment.images
        : Array.isArray(moment.photos) ? moment.photos : [];
      momentForm = {
        id: moment.id,
        videoUrl: moment.video?.url ?? "", videoTitle: moment.video?.title ?? "",
        videoCover: editorMediaPath(moment.video?.cover || ""),
        imageUrl: "",
        tags: Array.isArray(moment.tags) ? moment.tags.join(", ") : "",
        content: stableEditorMedia(moment.content || ""),
        mood: moment.mood || "✨",
        category: moment.category || "",
        location: moment.location || "",
        photos: photos.map(img => typeof img === "string" ? { src: editorMediaPath(img), alt: "" }
          : { src: editorMediaPath(img?.src || ""), alt: img?.alt || "" }).filter(photo => photo.src),
        pinned: Boolean(moment.pinned),
        draft: Boolean(moment.draft),
      };
    }
    beginEditor("moment");
  }

  async function loadWriting(page: WritingPage, remember = true, row?: any) {
    if (!editor) return;
    if (activeEditor || signingOut || deletingContent) return;
    showWriting(page, remember);
    writerBundleFailed = false;
    const signal = writerLoad.open();
    const request = ++editorRequest;
    const { kind, id } = page;
    if (kind === "post") {
      if (id && posts.some(p => p.id === id && p.unpublishedChanges)) resumeSlot = String(id);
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
    cancelAlbumRead();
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
    if (!confirm(post ? copy.confirmPost : copy.confirmMoment)) return;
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

  // --- Albums Operations ---
  function openNewAlbumModal() {
    albumCommentPolicy = "public";
    editingAlbum = null;
    albumForm = {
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
    lastUploadedAlbumPhotoUrl = "";
    beginEditor("album");
  }

  let albumRead = $state.raw<AbortController>();
  function cancelAlbumRead() {
    albumRead?.abort();
    albumRead = undefined;
  }
  onDestroy(cancelAlbumRead);

  async function openEditAlbumModal(album: any) {
    if (!editor || albumRead || activeEditor || signingOut) return;
    const controller = new AbortController();
    albumRead = controller;
    const request = ++editorRequest;
    lastUploadedAlbumPhotoUrl = "";
    try {
      const res = await albumsApi.get(album.id, controller.signal);
      if (controller.signal.aborted || request !== editorRequest) return;
      const a = res.data || res.album;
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
        cover: a.cover || "",
        coverFocus: a.coverFocus || "",
        layout: a.layout || "masonry",
        columns: a.columns || 3,
        permissionType: a.permissionType === "public" && a.requiresPassword ? "password" : a.permissionType || "public",
        requiredPoints: a.requiredPoints || 0,
        passwordEnabled: Boolean(a.requiresPassword),
        password: "",
        passwordHint: a.passwordHint || "",
        photosText: Array.isArray(a.photos)
          ? a.photos.map((p: any) => editorMediaPath(p.src || p.url || p)).join("\n")
          : "",
      };
      beginEditor("album");
    } catch {
      if (!controller.signal.aborted && request === editorRequest) showMessage(at.opening.readError, true);
    } finally {
      if (albumRead === controller) albumRead = undefined;
    }
  }

  async function saveAlbum() {
    if (!albumForm.title.trim()) return showMessage("请输入相册标题", true);
    const { photosText, tagsText, passwordEnabled, ...details } = albumForm;
    const hasPassword = hasAccessPassword(albumForm.permissionType, passwordEnabled);
    if (hasPassword && !albumForm.password.trim() && !editingAlbum?.requiresPassword) {
      return showMessage("请先设置相册访问密码", true);
    }
    if (albumForm.permissionType === "points_required" && !validPointCost(albumForm.requiredPoints)) {
      return showMessage("请填写有效的解锁积分，免费解锁请填 0", true);
    }
    const previousPhotos = new Map<string, any>((editingAlbum?.photos || []).map((photo: any) =>
      [editorMediaPath(photo.src || photo.url || photo), photo]));
    const photos = photosText
      .split("\n")
      .map((line) => editorMediaPath(line.trim()))
      .filter(Boolean)
      .map((url) => ({ ...previousPhotos.get(url), src: url, url }));
    if (new Set(photos.map(photo => photo.url)).size !== photos.length) {
      return showMessage("同一相册中有重复的照片地址，请检查后再保存", true);
    }
    // Renaming, publishing or tagging an album must not overwrite newer photo changes.
    const photosChanged = !editingAlbum || editingAlbum.photos.length !== photos.length ||
      photos.some((photo, index) => {
        const previous = editingAlbum.photos[index];
        return photo.url !== editorMediaPath(previous.src || previous.url || previous);
      });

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
      const res = payload.id
        ? await albumsApi.update(payload.id, payload)
        : await albumsApi.create({ ...payload, commentPolicy: albumCommentPolicy });
      if (res.success) {
        showMessage("相册保存成功！");
        if (current === albumForm) finishEditor();
        if (currentTab === "albums") void loadTabData("albums");
        if (currentTab === "overview") void overview?.refresh();
      } else {
        showMessage(res.error || "保存失败", true);
      }
    } catch (err: any) {
      showMessage(err.message, true);
    }
  }

  // --- Tags Management Operations ---
  function closeTagManager() {
    if (tagBusy) return;
    newTagName = renamingOldTag = renamingNewTag = "";
    tagManagerModalOpen = false;
    fillMissing = false;
    taxPlan = undefined;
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

  function handleAddNewTag() {
    const name = newTagName.trim();
    if (!name || rowsLocked) return;
    if (/[,，]/.test(name)) return showMessage(copy.oneTag, true);
    if (existingTagsWithCount.some(tag => tag.name === name)) return showMessage(copy.tagExists, true);
    customTags = [...customTags, name];
    newTagName = "";
  }

  function updateTag(oldName: string, replacement?: string) {
    if (rowsLocked) return;
    const next = replacement?.trim() || "";
    if (replacement !== undefined && (!next || next === oldName)) { renamingOldTag = ""; return; }
    if (taxonomy === "tag" && /[,，]/.test(next)) return showMessage(copy.oneTag, true);
    taxPlan = taxonomyPreview(taxItems, taxonomy, oldName, next);
    fillMissing = false;
    taxMerging = !!oldName && !!next && taxonomyRows.some(tag => tag.name === next);
    taxPending = taxPaused = false;
    renamingOldTag = renamingNewTag = "";
  }

  async function prepareRemaining() {
    if (!taxPlan || rowsLocked) return;
    const current = taxPlan;
    await loadContentList(taxSource);
    if (listFailed || listBusy || current !== taxPlan) return;
    taxPlan = retryTaxonomy(current, taxItems);
    taxPending = taxPaused = false;
  }

  async function applyTaxonomy() {
    if (!taxPlan || rowsLocked || taxPending) return;
    const plan = taxPlan;
    tagBusy = true;
    taxPending = true;
    try {
      const writer = taxSource === "moments" ? momentsApi : postsApi;
      await runTaxonomy(plan, (id, data) => writer.update(id, data), () => taxPaused);
      if (!plan.rows.every(row => row.status === "saved" || row.status === "skipped")) return;
      if (taxSource === "moments") {
        if (plan.kind === "tag" && momentTag === (plan.from || false)) momentTag = plan.to;
        if (plan.kind === "category" && momentCategory === (plan.from || false)) momentCategory = plan.to;
        momentPage = 1;
      } else if (plan.kind === "tag") {
        customTags = contentTags(customTags.map(tag => tag === plan.from ? plan.to : tag));
        if (postTag === (plan.from || false)) { postTag = plan.to; postPage = 1; }
      } else if (postCategory === (plan.from || false)) { postCategory = plan.to; postPage = 1; }
      if (!plan.rows.length) taxPlan = undefined;
    } finally {
      try { await loadContentList(taxSource); } finally { tagBusy = false; }
    }
  }

  async function deleteAlbum(id: number) {
    if (!confirm("确定要删除此相册吗？")) return;
    try {
      const res = await albumsApi.delete(id);
      if (res.success) {
        showMessage("相册已删除");
        loadTabData("albums");
      } else {
        showMessage(res.error || "删除失败", true);
      }
    } catch (err: any) {
      showMessage(err.message, true);
    }
  }

  // --- Moments Operations ---
  async function saveMoment(form: MomentForm) {
    const editing = !!form.id;
    if (!form.content.trim()) return showMessage(copy.enterMoment, true);
    if (form.imageUrl.trim()) return showMessage(at.pendingImage, true);
    const video = momentVideo({url:form.videoUrl,title:form.videoTitle,cover:form.videoCover});
    if ((form.videoUrl || form.videoCover || form.videoTitle) && !video) return showMessage(at.writing.badVideo,true);
    try {
      const payload = {
        content: form.content.trim(), category: form.category.trim(), mood: form.mood.trim(), location: form.location.trim(),
        video,
        images: form.photos.map(({ src, alt }) => ({ src, alt: alt.trim() })),
        pinned: form.pinned, draft: form.draft, tags: inputTags(form.tags),
      };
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
    beginEditor("page");
  }

  function openEditPageModal(page: any) {
    editingPage = page;
    pageForm = {
      id: page.id,
      title: page.title || "",
      slug: page.slug || "",
      icon: page.icon || "",
      content: stableEditorMedia(page.content || ""),
      status: page.draft ? "draft" : (page.status || "published"),
    };
    beginEditor("page");
  }

  async function savePage() {
    const current = pageForm;
    if (!pageForm.title.trim()) return showMessage("请输入页面标题", true);
    if (!pageForm.slug.trim()) return showMessage("请输入页面路径 slug (例如: about)", true);
    const isDraft = pageForm.status === "draft";
    const payload = {
      title: pageForm.title.trim(),
      slug: pageForm.slug.trim().toLowerCase(),
      icon: pageForm.icon?.trim() || undefined,
      content: pageForm.content,
      draft: isDraft,
      status: pageForm.status,
    };
    try {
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
        showMessage("页面保存成功！可在 /pages/" + payload.slug + " 预览");
        if (current === pageForm) finishEditor();
        if (currentTab === "pages") void loadTabData("pages");
      } else {
        showMessage(res.error || "保存失败", true);
      }
    } catch (err: any) {
      showMessage(err.message || "请求异常", true);
    }
  }

  async function deletePage(id: number) {
    const linked = linkedPages.includes(id);
    if (!confirm(linked ? at.composer.legalConfirm : "确定要删除此自定义独立页面吗？")) return;
    try {
      let res = await pagesApi.delete(id,linked);
      if (!linked && res.code === "LEGAL_PAGE_IN_USE" && confirm(at.composer.legalConfirm)) res = await pagesApi.delete(id,true);
      if (res.success) {
        showMessage("页面已删除");
        loadTabData("pages");
      } else {
        showMessage(res.error || "删除失败", true);
      }
    } catch (err: any) {
      showMessage(err.message, true);
    }
  }

  // --- Friends Operations ---
  let editingFriend = $state<any>(null);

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
    friendModalOpen = true;
  }

  function openEditFriendModal(friend: any) {
    editingFriend = friend;
    friendForm = {
      id: friend.id,
      name: friend.name,
      url: friend.url,
      avatar: friend.avatar,
      desc: friend.desc || "",
      status: friend.status || (friend.accepted === 1 ? "approved" : "pending"),
    };
    friendModalOpen = true;
  }

  async function saveFriend() {
    if (!friendForm.name.trim() || !friendForm.url.trim() || !friendForm.avatar.trim()) {
      showMessage("请填写友链站点名称、网址与头像链接", true);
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
          showMessage("友链信息更新成功！");
          friendModalOpen = false;
          loadTabData("friends");
        } else {
          showMessage(res.error || "更新失败", true);
        }
      } else {
        const res = await friendsApi.create(payload);
        if (res.success) {
          showMessage("添加友链成功！");
          friendModalOpen = false;
          loadTabData("friends");
        } else {
          showMessage(res.error || "添加失败", true);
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
        showMessage("已批准该友链申请");
        loadTabData("friends");
      } else {
        showMessage(res.error || "操作失败", true);
      }
    } catch (err: any) {
      showMessage(err.message, true);
    }
  }

  async function deleteFriend(id: number) {
    if (!confirm("确定要删除该友链吗？")) return;
    try {
      const res = await friendsApi.delete(id);
      if (res.success) {
        showMessage("友链已删除");
        loadTabData("friends");
      } else {
        showMessage(res.error || "删除失败", true);
      }
    } catch (err: any) {
      showMessage(err.message, true);
    }
  }

  // --- Users Operations ---
  function openAdjustPoints(user: any) {
    targetUser = user;
    adjustPointsDelta = 0;
    userPointsModalOpen = true;
  }

  async function saveAdjustPoints() {
    if (!targetUser) return;
    try {
      const res = await adminApi.updateUserPoints(targetUser.id, { delta: adjustPointsDelta });
      if (res.success) {
        showMessage(`已成功为用户 ${targetUser.username} 调整积分`);
        userPointsModalOpen = false;
        loadTabData("users");
      } else {
        showMessage(res.error || "调整失败", true);
      }
    } catch (err: any) {
      showMessage(err.message, true);
    }
  }

  let changingRole = $state(false);
  function levelFor(user: {role: string; workspaceAccess?: string}): WorkspaceAccess | "owner" | "user" {
    return user.role === "superadmin" ? "owner" : workspaceAccess(user) ?? "user";
  }

  async function changeAccess(user: any, select: HTMLSelectElement) {
    const next = select.value as WorkspaceAccess | "user";
    const previous = levelFor(user);
    select.value = previous;
    if (previous === "owner" || previous === next || changingRole || !manager) return;
    if (!confirm(user.username + " · " + levels[previous] + " → " + levels[next] + "\n" + levels.confirm)) return;
    changingRole = true;
    try {
      const res = await adminApi.updateUserRole(user.id, next, previous);
      showMessage(res.success ? levels.done : levels.failed, !res.success);
      await loadUsers(userPage);
    } catch { showMessage(levels.failed, true); }
    finally { changingRole = false; }
  }

  async function toggleUserStatus(user: any) {
    const newStatus = user.status === "banned" ? "active" : "banned";
    const actionText = newStatus === "banned" ? "封禁" : "解封";
    if (!confirm(`确定要${actionText}用户 ${user.username} 吗？`)) return;
    try {
      const res = await adminApi.updateUserStatus(user.id, newStatus);
      if (res.success) {
        showMessage(`用户已${actionText}`);
        loadTabData("users");
      } else {
        showMessage(res.error || "操作失败", true);
      }
    } catch (err: any) {
      showMessage(err.message, true);
    }
  }

  // --- Friend Apply Info Operation ---
  async function saveFriendApplyInfo() {
    if (!friendSettingsReady) return showMessage("请先成功加载友链设置，再保存修改", true);
    try {
      const res = await configApi.updateSite({ friendApplyInfo: friendApplyInfo });
      if (res.success) {
        showMessage("本站友链申请信息已保存成功！前台申请窗口即刻生效");
      } else {
        showMessage(res.error || "保存申请信息失败", true);
      }
    } catch (err: any) {
      showMessage(err.message, true);
    }
  }

  // --- Clipboard & Upload Helpers ---
  async function uploadFile(file: File, destination = mediaStorage) {
    const bucket = await requireUploadStorage(destination);
    const result = await uploadMediaFile(file, bucket);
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

  const waitingForTab = $derived(loadingTab === currentTab ||
    (listBusy && ["posts","moments","users"].includes(currentTab)) ||
    (currentTab === "media" && library?.loading()));

  // --- User Deletion Operation ---
  async function handleDeleteUser(user: any) {
    if (!confirm(`确定要彻底删除已封禁用户 "${user.nickname || user.username}" (ID: ${user.id}) 吗？此操作不可逆！`)) return;
    try {
      const res = await adminApi.deleteUser(user.id);
      if (res.success) {
        showMessage(`用户 ${user.username} 已成功删除！`);
        loadTabData("users");
      } else {
        showMessage(res.error || "删除用户失败", true);
      }
    } catch (err: any) {
      showMessage(err.message || "请求异常", true);
    }
  }

  // Snapshot only the original form. Compare on exit, not on every keystroke.
  // Neither the draft nor access passwords are written to browser storage.
  let originalContent = "";
  function editorSnapshot(kind: ContentEditor) {
    switch (kind) {
      case "post": return JSON.stringify([postForm, postCommentPolicy]);
      case "album": return JSON.stringify([albumForm, albumCommentPolicy]);
      case "moment": return JSON.stringify([momentForm, momentCommentPolicy]);
      case "page": return JSON.stringify(pageForm);
    }
  }

  function beginEditor(kind: ContentEditor) {
    editorRequest++;
    originalContent = editorSnapshot(kind);
    activeEditor = kind;
  }

  function editorChanged() {
    return activeEditor !== null && originalContent !== editorSnapshot(activeEditor);
  }

  function finishEditor(navigated = false, destination?: string | null) {
    resumeSlot = "";
    if (activeEditor === "post") { postForm.password = ""; editingPost = null; }
    if (albumModalOpen) { albumForm.password = ""; editingAlbum = null; }
    if (activeEditor === "moment") editingMoment = null;
    if (pageModalOpen) editingPage = null;
    originalContent = "";
    activeEditor = null;
    returnToList(navigated, destination);
  }

  function requestExit(navigated: boolean) {
    if (editorBusy) { showMessage(at.waitForTransfer, true); return false; }
    if (editorChanged() && !window.confirm(at.discardEdits)) return false;
    const source = activeEditor === "post" ? editingPost : editingMoment;
    const back = !navigated && writing?.id && source && !source.draft
      ? readerDestination(writing, source.slug) : null;
    const refresh = activeEditor === "post" && currentTab === "posts" && !back;
    finishEditor(navigated, back);
    if (refresh) void loadContentList("posts");
    return true;
  }

  function closeEditor() { return requestExit(false); }

  function settingsChanged() {
    if (currentTab === "settings") return !!settings?.changed();
    return isCollectionKey(currentTab) && !!collections?.changed();
  }

  const pendingTransfer = $derived(importingArticle || editorBusy || deletingContent || tagBusy || library?.transferring() || commentSending);
  $effect(() => {
    if (!isAdmin || signingOut || !(activeEditor || pendingTransfer || pendingReply || isCollectionKey(currentTab) || currentTab === "settings")) return;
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
    showMessage(`正在上传 ${files.length} 张相片至存储桶...`);
    let count = 0;
    pendingUploads++;
    try {
      for (const file of files) {
        const res = await uploadFile(file, destination).catch(() => null);
        if (res?.success && res.url) {
          count++;
          if (album !== albumForm) return showMessage("上传的图片已保存在媒体库");
          lastUploadedAlbumPhotoUrl = editorMediaPath(res.url);
          if (albumForm.photosText && albumForm.photosText.trim()) {
            albumForm.photosText += "\n" + editorMediaPath(res.url);
          } else {
            albumForm.photosText = editorMediaPath(res.url);
          }
        }
      }
      if (count > 0) {
        showMessage(count === files.length ? `成功上传 ${count} 张相片到所选存储桶！` : `成功上传 ${count} 张，${files.length - count} 张失败，请重试。`, count < files.length);
      } else {
        showMessage("上传失败", true);
      }
    } catch (err: any) {
      showMessage(err.message || "上传异常", true);
    } finally {
      pendingUploads--;
      input.value = "";
    }
  }
</script>

{#snippet moduleReload()}
  <button type="button" data-asset-retry disabled={pendingTransfer || signingOut}
    class="m3-state-layer min-h-11 rounded-full bg-primary px-5 text-on-primary disabled:opacity-50"
    onclick={() => location.reload()}>{assetLabels.reload}</button>
{/snippet}

{#snippet pendingDialog(kind: "post" | "album", label: string, cancel: () => void, failed = false)}
  <dialog use:showModalDialog class="admin-modal pending-dialog" data-opening-dialog={kind}
    aria-label={label} oncancel={e => { e.preventDefault(); cancel(); }}>
    <div class="p-4 sm:p-5 flex items-center justify-between flex-wrap gap-3">
      {#if failed}
        <p role="alert">{assetLabels.message}</p>
      {:else}
        <AdminProgress {label} {kind}/>
      {/if}
      <div class="flex flex-wrap gap-2 ms-auto">
        <button type="button" data-dialog-close class="m3-state-layer min-h-11 rounded-full px-5 text-primary"
          onclick={cancel}>{at.cancel}</button>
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
        disabled={listBusy || page <= 1} onclick={() => goto(page - 1)}>{at.inbox.previous}</button>
      <span aria-live="polite">{page} / {pages}</span>
      <button type="button" class="px-4 py-2 rounded-full bg-[var(--surface-container)] hover:bg-[var(--surface-container-high)] disabled:opacity-50"
        disabled={listBusy || page >= pages} onclick={() => goto(page + 1)}>{at.inbox.next}</button>
    </nav>
  {/if}
{/snippet}

    <!-- Main Admin Layout -->
    <div class="admin-workspace flex-1 flex flex-col md:flex-row min-h-0 overflow-hidden"
      hidden={!!writing} inert={!!writing}>
      <AdminNavigation {currentTab} {manager} {adminLang} {unreadComments} {navigate} select={switchTab} />

      <!-- Main Workspace -->
      <main bind:this={listElement} use:panelChange={writing ? "" : currentTab}
        aria-busy={waitingForTab} data-admin-scroll={!writing || undefined} tabindex="-1" class="flex-1 min-w-0 p-4 sm:p-6 md:p-8 overflow-y-auto min-h-0">
        {#if waitingForTab}
          <div class="workspace-progress" role="progressbar" aria-label={getUserMenuText(adminLang).loadingPanel}></div>
        {/if}
        {#if failedTab === currentTab}
          <div class="flex flex-wrap items-center gap-3 mb-4 text-sm">
            <span role="alert" class="text-error">{at.overviewPanel.listFailed}</span>
            <button type="button" class="content-filter m3-state-layer" onclick={() => loadTabData(currentTab)}>
              {getUserMenuText(adminLang).retry}
            </button>
          </div>
        {/if}
        {#if currentTab === "overview"}
          <AdminOverview {manager} {editor} bind:this={overview} lang={adminLang} name={authStore.user?.nickname || authStore.user?.username || "Shirine"}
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
                onclick={openNewAlbumModal}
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
              {#if editor}<option value="changed">{at.composer.changed}</option>{/if}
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
                      {#if postTags(post.tags).length}
                        <div class="flex flex-wrap mt-1">
                          {#each postTags(post.tags) as tag (tag)}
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
          <!-- Albums Management -->
          <div class="flex items-center justify-between mb-6">
            <div>
              <h1 class="text-2xl font-bold">相册图库</h1>
              <p class="text-xs text-[var(--on-surface-variant)] mt-1">管理瀑布流、网格相册，支持按相册设置登录或积分解锁</p>
            </div>
            {#if editor}
              <button
                onclick={openNewAlbumModal}
                class="px-5 py-2.5 rounded-full bg-primary text-on-primary text-sm font-semibold shadow hover:brightness-105 flex items-center gap-2"
              >
                <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4"/></svg>
                <span>新建相册</span>
              </button>
            {/if}
          </div>

          <div class="grid grid-cols-1 md:grid-cols-3 gap-6">
            {#if loadingTab === "albums" && !albums.length}
              <AdminProgress compact label={at.opening.section.replace("{section}", at.albums)}/>
            {/if}
            {#each albums as album}
              <div class="rounded-2xl border border-[var(--outline-variant)]/30 bg-[var(--surface)] overflow-hidden shadow-sm flex flex-col">
                <div class="h-40 bg-[var(--surface-container)] relative overflow-hidden">
                  {#if album.cover}
                    <img src={album.cover} alt={album.title} class="w-full h-full object-cover" />
                  {:else}
                    <div class="w-full h-full flex items-center justify-center text-[var(--on-surface-variant)] text-xs">无封面</div>
                  {/if}
                  {#if album.draft || album.hidden}
                    <span class="absolute top-2 left-2 px-2 py-1 rounded-full text-xs font-medium bg-[var(--surface)] text-[var(--on-surface)]">
                      {album.draft ? "草稿" : "列表隐藏"}
                    </span>
                  {/if}
                  {#if album.requiresPassword || album.permissionType !== 'public'}
                    <span class="absolute top-2 right-2 px-2 py-0.5 rounded-full text-[10px] font-bold backdrop-blur-md {album.permissionType === 'login_required' ? 'bg-amber-500/80 text-white' : 'bg-purple-600/80 text-white'}">
                      {[
                        album.permissionType === "points_required" ? `${album.requiredPoints} 积分` : album.permissionType === "login_required" ? "需登录" : "",
                        album.requiresPassword || album.permissionType === "password" ? "密码保护" : "",
                      ].filter(Boolean).join(" + ")}
                    </span>
                  {/if}
                </div>
                <div class="p-4 flex-1 flex flex-col justify-between">
                  <div>
                    <h3 class="font-bold text-base mb-1">{album.title}</h3>
                    <p class="text-xs text-[var(--on-surface-variant)] line-clamp-2">{album.description || "暂无描述"}</p>
                  </div>
                  <div class="mt-4 pt-3 border-t border-[var(--outline-variant)]/10 flex items-center justify-between text-xs">
                    <span class="text-[var(--on-surface-variant)]">照片数: {album.photoCount ?? (Array.isArray(album.photos) ? album.photos.length : 0)}</span>
                    <div class="flex flex-wrap gap-2 justify-end">
                      <button type="button" class="text-primary font-medium hover:underline" disabled={rowsLocked}
                        title={commentsText.sameContent} onclick={() => openComments("album:" + album.id, album.title)}>{at.overviewPanel.comments}</button>
                      {#if !editor}<a class="text-primary font-medium" href={albumPath(album)} target="_blank" rel="noopener">{levels.browse}</a>{/if}
                      {#if !album.draft}
                        <button type="button" class="text-primary font-medium hover:underline" onclick={() => copyToClipboard(new URL(albumPath(album), window.location.origin).href)}>复制链接</button>
                      {/if}
                      {#if editor}
                        <button onclick={() => openEditAlbumModal(album)} class="text-primary font-medium hover:underline">编辑</button>
                      {/if}
                      {#if manager}
                        <button onclick={() => deleteAlbum(album.id)} class="text-error font-medium hover:underline">删除</button>
                      {/if}
                    </div>
                  </div>
                </div>
              </div>
            {/each}
          </div>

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
                          onclick={() => focusTaxonomy(moment.category,"category")}>{moment.category}</button>
                      {/if}
                      {#each postTags(moment.tags) as tag (tag)}
                        <button class="m3-state-layer text-xs text-primary rounded-full px-2 py-2"
                          onclick={() => focusTaxonomy(tag,"tag")}>#{tag}</button>
                      {/each}
                    </div>
                  {/if}
                  {#if moment.video}
                    <span class="text-xs text-[var(--primary)] break-all">▷ {moment.video.title || moment.video.id} · {moment.video.provider === "bilibili" ? "Bilibili" : "YouTube"}</span>
                  {/if}
                  {#if (moment.images && moment.images.length > 0) || (moment.photos && moment.photos.length > 0)}
                    <div class="flex gap-2 mt-3 overflow-x-auto">
                      {#each (moment.images || moment.photos) as img}
                        <img src={typeof img === 'string' ? img : (img.src || img.url)} alt="" class="w-12 h-12 rounded-xl object-cover ring-1 ring-primary/20" />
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
          <!-- Custom Pages Management -->
          <div class="flex items-center justify-between mb-6">
            <div>
              <h1 class="text-2xl font-bold">自定义独立页面</h1>
              <p class="text-xs text-[var(--on-surface-variant)] mt-1">创建和维护独立单页（例如：关于页、隐私政策等），支持即时编辑与发布</p>
            </div>
            {#if editor}
              <button
                onclick={openNewPageModal}
                class="px-5 py-2.5 rounded-full bg-primary text-on-primary text-xs font-semibold shadow hover:brightness-105 transition-all flex items-center gap-1.5"
              >
                <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4"/></svg>
                <span>新建独立页面</span>
              </button>
            {/if}
          </div>
          {#if manager && policies}
            {#key pages}
              <LegalSettingsPanel lang={adminLang} {pages} current={policies}
                saved={settings => { policies = settings; linkedPages = legalIds(settings); }}/>
            {/key}
          {/if}

          <div class="bg-[var(--surface)] border border-[var(--outline-variant)]/30 rounded-2xl overflow-x-auto shadow-sm">
            <table class="admin-record-table w-full min-w-[40rem] text-left text-sm">
              <thead class="bg-[var(--surface-container-low)] border-b border-[var(--outline-variant)]/20 text-xs text-[var(--on-surface-variant)]">
                <tr>
                  <th class="px-6 py-3.5">页面标题</th>
                  <th class="px-4 py-3.5">路径 (Slug)</th>
                  <th class="px-4 py-3.5">状态</th>
                  <th class="px-4 py-3.5">更新时间</th>
                  <th class="px-6 py-3.5 text-right">操作</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-[var(--outline-variant)]/10">
                {#each pages as page}
                  <tr class="hover:bg-[var(--surface-container-lowest)] transition-colors">
                    <td class="px-6 py-4 font-semibold text-[var(--on-surface)]">
                      <div class="flex items-center gap-2">
                        {#if page.icon}
                          <span class="text-[10px] px-1.5 py-0.5 rounded bg-[var(--surface-container-high)] text-primary font-mono">{page.icon}</span>
                        {/if}
                        <span>{page.title}</span>
                        {#if linkedPages.includes(page.id)}<small class="text-primary">{getUserMenuText(adminLang).legalPages}</small>{/if}
                      </div>
                    </td>
                    <td class="px-4 py-4 text-xs font-mono text-primary">
                      <a href={page.slug === 'about' ? '/about/' : `/pages/${page.slug}/`} target="_blank" class="hover:underline">
                        {page.slug === 'about' ? '/about/' : `/pages/${page.slug}/`}
                      </a>
                    </td>
                    <td class="px-4 py-4 text-xs">
                      {#if !page.draft && page.status !== 'draft'}
                        <span class="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-600 font-medium">已发布</span>
                      {:else}
                        <span class="px-2 py-0.5 rounded bg-amber-500/10 text-amber-500 font-medium">草稿</span>
                      {/if}
                    </td>
                    <td class="px-4 py-4 text-xs text-[var(--on-surface-variant)]">
                      {page.updatedAt ? new Date(page.updatedAt).toLocaleDateString() : (page.createdAt ? new Date(page.createdAt).toLocaleDateString() : "-")}
                    </td>
                    <td class="px-6 py-4 text-right space-x-2">
                      <a
                        href={page.slug === 'about' ? '/about/' : `/pages/${page.slug}/`}
                        target="_blank"
                        class="text-emerald-600 dark:text-emerald-400 font-medium text-xs hover:underline"
                      >
                        预览
                      </a>
                      {#if editor}
                        <button onclick={() => openEditPageModal(page)} class="text-primary font-medium text-xs hover:underline">编辑</button>
                      {/if}
                      {#if manager}
                        <button onclick={() => deletePage(page.id)} class="text-error font-medium text-xs hover:underline">删除</button>
                      {/if}
                    </td>
                  </tr>
                {/each}
              </tbody>
            </table>
            {#if loadingTab === "pages" && !pages.length}
              <div class="p-5"><AdminProgress compact label={at.opening.section.replace("{section}", at.pages)}/></div>
            {:else if pages.length === 0 && failedTab !== "pages"}
              <div class="p-8 text-center space-y-3">
                <p class="text-sm text-[var(--on-surface-variant)]">暂无独立页面记录。预设的「关于」可通过一键同步导入。</p>
                {#if owner}
                  <button
                    type="button"
                    onclick={() => handleSeedPresets(false)}
                    class="px-5 py-2 rounded-full bg-primary/10 text-primary hover:bg-primary/20 font-semibold text-xs transition-colors"
                  >
                    📥 立即同步预设页面到数据库
                  </button>
                {/if}
              </div>
            {/if}
          </div>

        {:else if currentTab === "friends"}
          <!-- Friends Links Management -->
          <div class="mb-6 flex items-center justify-between">
            <div>
              <h1 class="text-2xl font-bold">友链管理与申请</h1>
              <p class="text-xs text-[var(--on-surface-variant)] mt-1">审核访客提交的友链申请，或直接添加/编辑友链</p>
            </div>
            <button
              onclick={openNewFriendModal}
              class="px-4 py-2 rounded-full bg-primary text-on-primary text-xs font-semibold shadow hover:brightness-105 flex items-center gap-1.5 transition-all active:scale-98"
            >
              <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4"/></svg>
              <span>添加友链</span>
            </button>
          </div>

          <!-- Friend Apply Info Configuration -->
          <div class="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm mb-6">
            <div class="flex items-center justify-between mb-2">
              <h2 class="text-base font-bold flex items-center gap-2">
                <span>✦ 本站友链申请信息配置 (My Site Info for Friends)</span>
              </h2>
              <button
                type="button"
                onclick={saveFriendApplyInfo}
                class="px-4 py-1.5 rounded-lg bg-primary text-on-primary text-xs font-semibold hover:brightness-105 transition-all flex items-center gap-1 shadow"
              >
                保存本站信息
              </button>
            </div>
            <p class="text-xs text-[var(--on-surface-variant)] mb-4">访客在前台 /friends/ 申请友链时看到的本站信息，支持自定义站点名、地址、头像与描述，方便其他博主添加贵站</p>

            <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label for="config-site-friend-apply-info-name" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">本站名称</label>
                <input id="config-site-friend-apply-info-name"
                  type="text"
                  bind:value={friendApplyInfo.name}
                  placeholder="如 Shirine"
                  class="w-full px-3 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-xs font-bold outline-none"
                />
              </div>
              <div>
                <label for="config-site-friend-apply-info-url" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">本站网址</label>
                <input id="config-site-friend-apply-info-url"
                  type="text"
                  bind:value={friendApplyInfo.url}
                  placeholder="https://..."
                  class="w-full px-3 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-xs outline-none font-mono"
                />
              </div>
              <div>
                <label for="config-site-friend-apply-info-avatar" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">站点头像 URL</label>
                <input id="config-site-friend-apply-info-avatar"
                  type="text"
                  bind:value={friendApplyInfo.avatar}
                  placeholder="/assets/images/demo-avatar.webp"
                  class="w-full px-3 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-xs outline-none"
                />
              </div>
              <div>
                <label for="config-site-friend-apply-info-desc" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">站点描述</label>
                <input id="config-site-friend-apply-info-desc"
                  type="text"
                  bind:value={friendApplyInfo.desc}
                  placeholder="一句话站点描述..."
                  class="w-full px-3 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-xs outline-none"
                />
              </div>
            </div>
          </div>

          <div class="bg-[var(--surface)] border border-[var(--outline-variant)]/30 rounded-2xl overflow-x-auto shadow-sm">
            <table class="admin-record-table w-full min-w-[40rem] text-left text-sm">
              <thead class="bg-[var(--surface-container-low)] border-b border-[var(--outline-variant)]/20 text-xs text-[var(--on-surface-variant)]">
                <tr>
                  <th class="px-6 py-3.5">站点名称与描述</th>
                  <th class="px-4 py-3.5">网址</th>
                  <th class="px-4 py-3.5">状态</th>
                  <th class="px-6 py-3.5 text-right">操作</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-[var(--outline-variant)]/10">
                {#each friends as friend}
                  <tr class="hover:bg-[var(--surface-container-lowest)] transition-colors">
                    <td class="px-6 py-4 flex items-center gap-3">
                      <img src={friend.avatar} referrerpolicy="no-referrer" loading="lazy" alt={friend.name} class="w-8 h-8 rounded-full object-cover bg-surface" />
                      <div>
                        <span class="font-semibold text-[var(--on-surface)] block">{friend.name}</span>
                        <span class="text-xs text-[var(--on-surface-variant)]">{friend.desc || "无描述"}</span>
                      </div>
                    </td>
                    <td class="px-4 py-4 text-xs">
                      <a href={friend.url} target="_blank" rel="noopener noreferrer" class="text-primary hover:underline">{friend.url}</a>
                    </td>
                    <td class="px-4 py-4 text-xs">
                      {#if friend.status === 'approved' || friend.accepted === 1}
                        <span class="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-600 font-medium">已批准</span>
                      {:else if friend.status === "returned"}
                        <span class="text-primary">{at.composer.friendReturned}</span>
                        <details class="mt-1 max-w-56 whitespace-pre-wrap break-words"><summary>{at.composer.friendReason}</summary>{friend.returnReason}</details>
                      {:else}
                        <span class="px-2 py-0.5 rounded bg-amber-500/10 text-amber-500 font-medium">待审核</span>
                      {/if}
                    </td>
                    <td class="px-6 py-4 text-right space-x-2">
                      {#if friend.status !== "returned"}
                        <button onclick={() => openEditFriendModal(friend)} class="m3-state-layer rounded-xl min-h-11 px-2 text-primary font-medium text-xs">编辑</button>
                        {#if friend.status === "pending"}
                          <button onclick={() => approveFriend(friend.id)} class="m3-state-layer rounded-xl min-h-11 px-2 text-primary font-medium text-xs">批准通过</button>
                          {#if friend.canReturn}
                            <button type="button" onclick={() => returning = friend} class="m3-state-layer rounded-xl min-h-11 px-2 text-primary font-medium text-xs">{at.composer.friendReturn}</button>
                          {/if}
                        {/if}
                      {/if}
                      <button onclick={() => deleteFriend(friend.id)} class="text-error font-medium text-xs hover:underline">删除</button>
                    </td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>

        {:else if currentTab === "users"}
          <!-- Users Management -->
          <div class="mb-6">
            <h1 class="text-2xl font-bold">注册用户管理</h1>
            <p class="text-sm text-[var(--on-surface-variant)] mt-2">{levels.hint}</p>
          </div>
          <form class="flex items-center gap-2 mb-4" onsubmit={event => { event.preventDefault(); userQuery = userSearch.trim(); void loadUsers(1); }}>
            <input type="search" aria-label="搜索用户" placeholder="输入用户名或昵称" bind:value={userSearch}
              class="min-w-0 flex-1 max-w-sm rounded-xl bg-[var(--surface-container-low)] text-sm px-4 py-3 border border-[var(--outline-variant)]/40" />
            <button type="submit" class="rounded-full bg-primary text-on-primary px-4 py-2.5 text-sm disabled:opacity-60" disabled={listBusy}>
              {listBusy ? "加载中…" : "搜索"}
            </button>
            {#if userQuery}
              <button type="button" class="text-sm text-primary px-2 py-2.5" onclick={() => { userSearch = userQuery = ""; void loadUsers(1); }}>清除</button>
            {/if}
          </form>
          <div class="bg-[var(--surface)] border border-[var(--outline-variant)]/30 rounded-2xl overflow-x-auto shadow-sm">
            <table class="admin-record-table w-full min-w-[48rem] text-left text-sm" aria-busy={listBusy}>
              <thead class="bg-[var(--surface-container-low)] border-b border-[var(--outline-variant)]/20 text-xs text-[var(--on-surface-variant)]">
                <tr>
                  <th class="px-6 py-3.5">用户</th>
                  <th class="px-4 py-3.5">{levels.access}</th>
                  <th class="px-4 py-3.5">当前积分</th>
                  <th class="px-4 py-3.5">连续签到</th>
                  <th class="px-4 py-3.5">状态</th>
                  <th class="px-6 py-3.5 text-right">操作</th>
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
                    <td data-label="积分" class="px-4 py-4 text-xs font-bold text-purple-600 dark:text-purple-400">
                      {user.role === 'user' ? `${user.points} 点` : '不适用'}
                    </td>
                    <td data-label="连续签到" class="px-4 py-4 text-xs text-[var(--on-surface-variant)]">
                      {user.role === 'user' ? `${user.checkinStreak ?? user.checkinCount ?? 0} 天` : '不适用'}
                    </td>
                    <td class="px-4 py-4 text-xs">
                      {#if user.status === 'banned'}
                        <span class="px-2 py-0.5 rounded bg-error/10 text-error font-medium">已封禁</span>
                      {:else}
                        <span class="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-600 font-medium">正常</span>
                      {/if}
                    </td>
                    <td class="px-6 py-4 text-right space-x-2">
                      {#if user.role === 'user'}
                        <button onclick={() => openAdjustPoints(user)} class="text-primary font-medium text-xs hover:underline">调整积分</button>
                      {/if}
                      {#if user.role !== 'superadmin' && (owner || !canManage(user))}
                        <select aria-label={levels.access + " · " + user.username} disabled={changingRole || listBusy}
                          class="min-h-11 max-w-full rounded-lg border border-[var(--outline-variant)] px-2 bg-[var(--surface)] text-sm"
                          value={levelFor(user)} onchange={event => changeAccess(user, event.currentTarget)}>
                          <option value="user">{levels.user}</option>
                          <option value="read">{levels.read}</option>
                          <option value="edit">{levels.edit}</option>
                          {#if owner}<option value="manage">{levels.manage}</option>{/if}
                        </select>
                      {/if}
                      {#if user.role !== 'superadmin' && (authStore.user?.role === 'superadmin' || user.role !== 'admin')}
                        <button onclick={() => toggleUserStatus(user)} class="text-error font-medium text-xs hover:underline">
                          {user.status === 'banned' ? '解封' : '封禁'}
                        </button>
                      {/if}
                      {#if user.status === 'banned' && user.role !== 'superadmin' && (authStore.user?.role === 'superadmin' || user.role !== 'admin')}
                        <button onclick={() => handleDeleteUser(user)} class="text-rose-600 font-bold text-xs hover:underline">
                          删除用户
                        </button>
                      {/if}
                    </td>
                  </tr>
                {:else}
                  {#if !listBusy}
                    <tr><td colspan="6" class="py-8 text-center text-sm text-[var(--on-surface-variant)]">{userQuery ? "没有符合条件的用户" : "暂无用户"}</td></tr>
                  {/if}
                {/each}
              </tbody>
            </table>
          </div>
          {@render listPager(userPage, userPages, loadUsers)}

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
              bind:mediaStorage {uploadFile} {copyToClipboard} {showMessage} {errorMsg} {successMsg} />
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
            else if (writing) void loadWriting(writing, false);
          }}/>
      {:else}
        {@const { PostStudio, MomentComposer } = writingTools}
        {#if activeEditor === "post"}
          <PostStudio liveToken={editingPost && !editingPost.draft ? editingPost.editToken : ""} resume={resumeSlot === String(postForm.id || "new")} bind:this={postStudio} lang={adminLang} bind:form={postForm} bind:policy={postCommentPolicy}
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

  <!-- Album Modal -->
  {#if albumRead}
    {@render pendingDialog("album", at.opening.album, cancelAlbumRead)}
  {:else if albumModalOpen}
    <dialog use:showModalDialog out:dialogExit class="admin-modal" closedby="any"
      oncancel={e => { e.preventDefault(); closeEditor(); }}
      aria-labelledby="album-editor-title" data-content-editor="album"
    >
      {#if errorMsg}<p class="modal-error" role="alert">{errorMsg}</p>{/if}
      <div inert={savingContent || signingOut} class="bg-white dark:bg-zinc-900 bg-[var(--surface)] border border-[var(--outline-variant)]/40 rounded-3xl p-6 w-full max-w-2xl max-h-[90vh] flex flex-col shadow-2xl">
        <div class="flex items-center justify-between pb-4 border-b border-[var(--outline-variant)]/20">
          <h2 id="album-editor-title" class="text-xl font-bold">{editingAlbum ? "编辑相册" : "新建相册"}</h2>
          <button type="button" data-dialog-close onclick={closeEditor} disabled={editorBusy} aria-label={at.cancel} class="inline-flex min-w-11 min-h-11 items-center justify-center p-1 rounded-lg hover:bg-[var(--surface-container)] text-[var(--on-surface-variant)]">
            <svg class="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/></svg>
          </button>
        </div>

        <div class="flex-1 overflow-y-auto py-4 space-y-4 pr-2">
          {#if albumForm.id}
            <DiscussionPolicy lang={adminLang} target={`album:${albumForm.id}`} />
          {:else}
            <InitialCommentPolicy lang={adminLang} bind:value={albumCommentPolicy} />
          {/if}
          <div class="grid grid-cols-2 gap-4">
            <div>
              <label for="album-title" class="text-xs font-semibold block mb-1">相册名称 *</label>
              <input id="album-title" type="text" bind:value={albumForm.title} class="w-full px-3.5 py-2 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none" />
            </div>
            <div>
              <label for="album-slug" class="text-xs font-semibold block mb-1">Slug 别名</label>
              <input id="album-slug" type="text" bind:value={albumForm.slug} class="w-full px-3.5 py-2 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none" />
            </div>
          </div>

          <div>
            <label for="config-album-form-description" class="text-xs font-semibold block mb-1">相册描述</label>
            <input id="config-album-form-description" type="text" bind:value={albumForm.description} class="w-full px-3.5 py-2 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none" />
          </div>
          <div>
            <label for="album-tags" class="text-xs font-semibold block mb-1">相册标签</label>
            <input id="album-tags" type="text" bind:value={albumForm.tagsText} placeholder="用逗号分隔，例如 旅行，日常" class="w-full px-3.5 py-2 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none" />
          </div>

          <div>
            <label for="config-album-form-cover" class="text-xs font-semibold block mb-1">封面图片 URL</label>
            <div class="flex gap-2 flex-wrap min-w-0">
              <input id="config-album-form-cover" type="text" oninput={() => albumForm.coverFocus = ""} bind:value={albumForm.cover} class="flex-1 min-w-0 px-3.5 py-2 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none" />
              <StoragePicker bind:value={mediaStorage} onchange={changeMediaStorage} label="上传到" uploadOnly />
              <label class="px-4 py-2 rounded-xl bg-[var(--surface-container)] hover:bg-[var(--surface-container-high)] text-xs font-medium cursor-pointer flex items-center gap-1.5 shrink-0">
                <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"/></svg>
                <span>上传封面</span>
                <input type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" class="hidden" onchange={(e) => handleAlbumCoverUpload(e)} />
              </label>
            </div>
            {#if albumForm.cover}
              <CoverFocus lang={adminLang} kind="album" source={albumForm.cover} bind:value={albumForm.coverFocus} />
              <div class="mt-1 flex items-center gap-2 text-xs text-[var(--on-surface-variant)]">
                <span class="truncate">封面链接: {albumForm.cover}</span>
                <button type="button" class="text-primary hover:underline shrink-0" onclick={() => copyToClipboard(albumForm.cover)}>复制链接</button>
              </div>
            {/if}
          </div>

          <fieldset class="space-y-2 rounded-2xl bg-[var(--surface-container-low)] p-3">
            <legend class="text-xs font-semibold">发布与展示</legend>
            <div class="flex flex-wrap gap-x-5 text-sm">
              <label class="inline-flex items-center gap-2 min-h-10 cursor-pointer">
                <input type="checkbox" bind:checked={albumForm.draft} class="accent-primary w-4 h-4" />
                保存为草稿
              </label>
              <label class="inline-flex items-center gap-2 min-h-10 cursor-pointer">
                <input type="checkbox" bind:checked={albumForm.hidden} class="accent-primary w-4 h-4" />
                从相册列表隐藏
              </label>
            </div>
            <p class="text-xs leading-relaxed text-[var(--on-surface-variant)]" aria-live="polite">
              {albumForm.draft ? "草稿仅管理员可查看。取消勾选并保存即可发布。"
                : albumForm.hidden ? "从列表和站点地图隐藏。持有链接的人仍可按下方权限访问。"
                : "发布后显示在相册列表，照片和评论按下方权限开放。"}
            </p>
          </fieldset>
          <ContentAccessFields kind="album" lang={adminLang} savedPassword={Boolean(editingAlbum?.requiresPassword)}
            bind:mode={albumForm.permissionType} bind:points={albumForm.requiredPoints}
            bind:extraPassword={albumForm.passwordEnabled} bind:password={albumForm.password} bind:hint={albumForm.passwordHint} />

          <div>
            <div class="flex items-center justify-between mb-1 flex-wrap min-w-0">
              <label for="config-album-form-photos-text" class="text-xs font-semibold block">照片地址列表 (每行一张图片 URL)</label>
              <StoragePicker bind:value={mediaStorage} onchange={changeMediaStorage} label="上传到" uploadOnly />
              <label class="px-3 py-1.5 rounded-xl bg-[var(--surface-container)] hover:bg-[var(--surface-container-high)] text-xs font-medium cursor-pointer flex items-center gap-1.5 transition-colors">
                <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"/></svg>
                <span>上传相片到所选存储桶</span>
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
                <span class="truncate">最近上传成功: {lastUploadedAlbumPhotoUrl}</span>
                <button type="button" class="font-bold hover:underline shrink-0" onclick={() => copyToClipboard(lastUploadedAlbumPhotoUrl)}>复制链接</button>
              </div>
            {/if}
          </div>
        </div>

        <div class="pt-4 border-t border-[var(--outline-variant)]/20 flex items-center justify-end gap-3">
          <button onclick={closeEditor} disabled={editorBusy} class="px-5 py-2 rounded-full border border-[var(--outline-variant)]/40 text-xs font-medium hover:bg-[var(--surface-container)]">{at.cancel}</button>
          <button disabled={editorBusy} aria-busy={savingContent} onclick={() => submitContent(saveAlbum)} class="px-6 py-2 rounded-full bg-primary text-on-primary text-xs font-semibold shadow hover:brightness-105">{pendingUploads ? '上传中…' : savingContent ? '保存中…' : '保存相册'}</button>
        </div>
      </div>
    </dialog>
  {/if}

  <!-- Page Edit/Create Modal -->
  {#if pageModalOpen}
    {#await import("./writing-tools")}
      {@render pendingDialog("post", at.opening.editor, closeEditor)}
    {:then { WritingEditor }}
      <dialog use:showModalDialog out:dialogExit class="admin-modal" closedby="any"
        oncancel={e => { e.preventDefault(); closeEditor(); }}
        aria-labelledby="page-editor-title" data-content-editor="page"
      >
        {#if errorMsg}<p class="modal-error" role="alert">{errorMsg}</p>{/if}
        <div inert={savingContent || signingOut} class="bg-white dark:bg-zinc-900 bg-[var(--surface)] border border-[var(--outline-variant)]/40 rounded-3xl p-6 w-full max-w-2xl max-h-[90vh] flex flex-col shadow-2xl">
          <div class="flex items-center justify-between pb-4 border-b border-[var(--outline-variant)]/20">
            <h2 id="page-editor-title" class="text-xl font-bold">{editingPage ? "编辑独立页面" : "新建独立页面"}</h2>
            <button type="button" data-dialog-close onclick={closeEditor} disabled={editorBusy} aria-label={at.cancel} class="inline-flex min-w-11 min-h-11 items-center justify-center p-1 rounded-lg hover:bg-[var(--surface-container)] text-[var(--on-surface-variant)]">
              <svg class="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/></svg>
            </button>
          </div>

          <div class="flex-1 overflow-y-auto py-4 space-y-4 pr-2">
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label for="page-title" class="text-xs font-semibold block mb-1">页面标题 *</label>
                <input id="page-title" type="text" bind:value={pageForm.title} placeholder="例如：关于我们" class="w-full px-3.5 py-2 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none" />
              </div>
              <div>
                <label for="page-slug" class="text-xs font-semibold block mb-1">访问路径 (Slug) *</label>
                <input id="page-slug" type="text" bind:value={pageForm.slug} placeholder="例如：about" class="w-full px-3.5 py-2 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none font-mono" />
              </div>
            </div>

            <!-- Iconify Picker Section -->
            <div class="p-3.5 rounded-2xl bg-[var(--surface-container-low)] border border-[var(--outline-variant)]/20 space-y-2.5">
              <div class="flex items-center justify-between">
                <label for="config-page-form-icon" class="text-xs font-bold text-primary flex items-center gap-1.5">
                  <span>🎨 页面导航图标 (Iconify)</span>
                  {#if pageForm.icon}
                    <span class="px-2 py-0.5 rounded-md bg-primary/10 text-primary font-mono text-[11px] font-semibold">{pageForm.icon}</span>
                  {/if}
                </label>
                <a
                  href="https://icon-sets.iconify.design/material-symbols/"
                  target="_blank"
                  rel="noreferrer"
                  class="text-[11px] text-primary hover:underline flex items-center gap-1"
                  title="在新窗口查阅 Material Symbols 官方全量图标名"
                >
                  <span>查询 Material Symbols 全量图标库 ↗</span>
                </a>
              </div>

              <div class="flex items-center gap-2">
                <input id="config-page-form-icon"
                  type="text"
                  bind:value={pageForm.icon}
                  placeholder="例如: material-symbols:article-outline-rounded"
                  class="flex-1 px-3 py-1.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface)] text-xs font-mono outline-none focus:border-primary"
                />
                {#if pageForm.icon}
                  <button
                    type="button"
                    onclick={() => (pageForm.icon = "")}
                    class="px-2.5 py-1.5 rounded-xl border border-[var(--outline-variant)]/30 text-xs text-[var(--on-surface-variant)] hover:bg-[var(--surface-container)]"
                  >
                    清除
                  </button>
                {/if}
              </div>

              <div>
                <div class="text-[11px] text-[var(--on-surface-variant)] mb-1.5 font-medium">常用 Material Symbols 图标（点击一键选用）：</div>
                <div class="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto pr-1">
                  {#each BUILTIN_PAGE_ICONS as item}
                    <button
                      type="button"
                      onclick={() => (pageForm.icon = item.icon)}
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
              <label for="config-page-form-status" class="text-xs font-semibold block mb-1">发布状态</label>
              <select id="config-page-form-status" bind:value={pageForm.status} class="w-full px-3.5 py-2 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none">
                <option value="published">立即发布 (published)</option>
                <option value="draft">保存为草稿 (draft)</option>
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

          <div class="pt-4 border-t border-[var(--outline-variant)]/20 flex items-center justify-between gap-3">
            <div>
              {#if pageForm.slug}
                <a
                  href={['about', 'projects', 'devices', 'skills'].includes(pageForm.slug) ? `/${pageForm.slug}/` : `/pages/${pageForm.slug}`}
                  target="_blank"
                  class="inline-flex items-center gap-1 text-xs text-primary font-medium hover:underline"
                >
                  <span>在新窗口预览效果</span>
                  <svg class="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14"/></svg>
                </a>
              {/if}
            </div>
            <div class="flex items-center gap-3">
              <button onclick={closeEditor} disabled={editorBusy} class="px-5 py-2 rounded-full border border-[var(--outline-variant)]/40 text-xs font-medium hover:bg-[var(--surface-container)]">{at.cancel}</button>
              <button disabled={editorBusy} aria-busy={savingContent} onclick={() => submitContent(savePage)} class="px-6 py-2 rounded-full bg-primary text-on-primary text-xs font-semibold shadow hover:brightness-105">{pendingUploads ? '上传中…' : savingContent ? '保存中…' : '保存页面'}</button>
            </div>
          </div>
        </div>
      </dialog>
    {:catch}
      {@render pendingDialog("post", at.pages, closeEditor, true)}
    {/await}
  {/if}

  <!-- Adjust Points Modal -->
  {#if userPointsModalOpen && targetUser}
    <dialog use:showModalDialog out:dialogExit class="admin-modal" closedby="any"
      oncancel={e => { e.preventDefault(); userPointsModalOpen = false; }}
      aria-label="调整用户积分"
    >
      {#if errorMsg}<p class="modal-error" role="alert">{errorMsg}</p>{/if}
      <div class="bg-white dark:bg-zinc-900 bg-[var(--surface)] border border-[var(--outline-variant)]/40 rounded-3xl p-6 w-full max-w-sm shadow-2xl">
        <h3 class="text-lg font-bold mb-1">调整用户积分</h3>
        <p class="text-xs text-[var(--on-surface-variant)] mb-4">
          目标用户：<strong class="text-[var(--on-surface)]">{targetUser.username}</strong>（当前积分：{targetUser.points}）
        </p>
        <div class="mb-4">
          <label for="config-adjust-points-delta" class="text-xs font-semibold block mb-1">积分增减额度（正数为增加，负数为扣除）</label>
          <input id="config-adjust-points-delta"
            type="number"
            bind:value={adjustPointsDelta}
            placeholder="例如: 50 或 -20"
            class="w-full px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm font-bold outline-none"
          />
        </div>
        <div class="flex items-center justify-end gap-2">
          <button onclick={() => (userPointsModalOpen = false)} class="px-4 py-2 rounded-full border border-[var(--outline-variant)]/40 text-xs hover:bg-[var(--surface-container)]">取消</button>
          <button onclick={saveAdjustPoints} class="px-5 py-2 rounded-full bg-primary text-on-primary text-xs font-semibold">确认调整</button>
        </div>
      </div>
    </dialog>
  {/if}

  <!-- Friend Modal -->
  {#if returning}
    <FriendReturn lang={adminLang} record={returning} close={saved => {
      returning = null;
      if (saved) { showMessage(at.composer.friendReturned); void loadTabData("friends"); }
    }}/>
  {/if}

  {#if friendModalOpen}
    <dialog use:showModalDialog out:dialogExit class="admin-modal" closedby="any"
      oncancel={e => { e.preventDefault(); friendModalOpen = false; }}
      aria-label={editingFriend ? "编辑友链" : "添加友链"}
    >
      {#if errorMsg}<p class="modal-error" role="alert">{errorMsg}</p>{/if}
      <div class="bg-white dark:bg-zinc-900 bg-[var(--surface)] border border-[var(--outline-variant)]/40 rounded-3xl p-6 w-full max-w-md shadow-2xl">
        <div class="flex items-center justify-between pb-4 border-b border-[var(--outline-variant)]/20">
          <h2 class="text-xl font-bold">{editingFriend ? "编辑友链" : "添加友链"}</h2>
          <button type="button" aria-label={at.cancel} data-dialog-close onclick={() => (friendModalOpen = false)} class="p-1 rounded-lg hover:bg-[var(--surface-container)] text-[var(--on-surface-variant)]">
            <svg class="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/></svg>
          </button>
        </div>

        <div class="py-4 space-y-4">
          <div>
            <label for="config-friend-form-name" class="text-xs font-semibold block mb-1">站点名称 *</label>
            <input id="config-friend-form-name"
              type="text"
              bind:value={friendForm.name}
              placeholder="例如：Shirine"
              class="w-full px-3.5 py-2 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none"
            />
          </div>

          <div>
            <label for="config-friend-form-url" class="text-xs font-semibold block mb-1">站点网址 (URL) *</label>
            <input id="config-friend-form-url"
              type="text"
              bind:value={friendForm.url}
              placeholder="https://example.com"
              class="w-full px-3.5 py-2 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none font-mono"
            />
          </div>

          <div>
            <label for="config-friend-form-avatar" class="text-xs font-semibold block mb-1">站点图标 / 头像 URL *</label>
            <input id="config-friend-form-avatar"
              type="text"
              bind:value={friendForm.avatar}
              placeholder="https://example.com/avatar.png"
              class="w-full px-3.5 py-2 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none font-mono"
            />
          </div>

          <div>
            <label for="config-friend-form-desc" class="text-xs font-semibold block mb-1">站点简介描述</label>
            <textarea id="config-friend-form-desc"
              bind:value={friendForm.desc}
              rows="2"
              placeholder="一句简短的站点描述..."
              class="w-full p-3 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none"
            ></textarea>
          </div>

          <div>
            <label for="config-friend-form-status" class="text-xs font-semibold block mb-1">审核状态</label>
            <select id="config-friend-form-status"
              bind:value={friendForm.status}
              class="w-full px-3.5 py-2 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none"
            >
              <option value="approved">已批准通过 (Approved)</option>
              <option value="pending">待审核 (Pending)</option>
            </select>
          </div>
        </div>

        <div class="pt-4 border-t border-[var(--outline-variant)]/20 flex items-center justify-end gap-3">
          <button onclick={() => (friendModalOpen = false)} class="px-5 py-2 rounded-full border border-[var(--outline-variant)]/40 text-xs font-medium hover:bg-[var(--surface-container)]">取消</button>
          <button onclick={saveFriend} class="px-6 py-2 rounded-full bg-primary text-on-primary text-xs font-semibold shadow hover:brightness-105">保存友链</button>
        </div>
      </div>
    </dialog>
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

  {#if tagManagerModalOpen}
    <dialog use:showModalDialog out:dialogExit class="admin-modal tag-manager" closedby={tagBusy ? "none" : "any"}
      oncancel={e => { e.preventDefault(); closeTagManager(); }} aria-labelledby="tags-heading">
      <div class="tags-content">
        <header>
          <h2 id="tags-heading">{at.composer.taxTitle}</h2>
          <button type="button" aria-label={at.writing.close} class="m3-state-layer" data-dialog-close
            disabled={tagBusy} onclick={closeTagManager}>×</button>
        </header>
        {#if taxPlan}
          {@render listFeedback(taxSource)}
          <TaxonomyReview lang={adminLang} plan={taxPlan} moment={taxSource==="moments"} busy={tagBusy} locked={rowsLocked} merging={taxMerging}
            pending={taxPending} paused={taxPaused} onrun={applyTaxonomy} onretry={prepareRemaining}
            onpause={() => taxPaused = true} onback={() => taxPlan = undefined}/>
        {:else}
        <div class="flex flex-wrap gap-2">
          {#each ["tag", "category"] as kind}
            <button type="button" class="m3-state-layer" class:primary={kind === taxonomy} aria-pressed={kind === taxonomy}
              onclick={() => { taxonomy = kind as Taxonomy; fillMissing=false; renamingOldTag = renamingNewTag = ""; }}>
              {kind === "tag" ? at.composer.tags : at.composer.category}
            </button>
          {/each}
        </div>
        {#if taxSource === "moments"}
        <p>{at.composer.momentTaxHelp}</p>
        {:else if taxonomy === "tag"}
        <p>{copy.tagHelp}</p>
        <form onsubmit={e => { e.preventDefault(); handleAddNewTag(); }}>
          <input type="text" bind:value={newTagName} placeholder={copy.tagName} aria-label={copy.tagName} disabled={rowsLocked} />
          <button type="submit" class="primary m3-state-layer" disabled={rowsLocked || !newTagName.trim()}>{copy.addTag}</button>
        </form>
        {:else}<p>{at.composer.taxHelp}</p>{/if}
        {#if errorMsg}<p role="alert" class="text-error">{errorMsg}</p>{/if}
        {#if successMsg}<p role="status">{successMsg}</p>{/if}
        {#if tagBusy}<AdminProgress compact label={at.inbox.loading}/>{/if}
        {@render listFeedback(taxSource)}
        <ul aria-busy={tagBusy || listBusy}>
          {#if missingCount}
            <li>
              <div>
                <button class="m3-state-layer" type="button" disabled={rowsLocked}
                  onclick={() => focusTaxonomy(false,taxonomy)}>{taxonomy==="tag"?at.composer.untagged:at.composer.unclassified}</button>
                <small>{(taxSource==="moments"?at.composer.momentCount:copy.count).replace("{n}",String(missingCount))}</small>
              </div>
              {#if fillMissing}
                <form onsubmit={e => {e.preventDefault(); updateTag("",renamingNewTag);}}>
                  <input type="text" bind:value={renamingNewTag} disabled={rowsLocked} list="fill-choices"
                    aria-label={taxonomy === "tag" ? copy.tagName : at.composer.category}/>
                  <datalist id="fill-choices">{#each taxonomyRows as row}<option value={row.name}></option>{/each}</datalist>
                  <button type="submit" class="primary m3-state-layer" disabled={rowsLocked || !renamingNewTag.trim()}>{at.composer.taxReview}</button>
                  <button type="button" class="m3-state-layer" onclick={() => {fillMissing=false;renamingNewTag="";}}>{at.cancel}</button>
                </form>
              {:else}
                <button type="button" class="m3-state-layer" disabled={rowsLocked}
                  onclick={()=>{fillMissing=true;renamingOldTag=renamingNewTag="";}}>{at.composer.fillMetadata}</button>
              {/if}
            </li>
          {/if}
          {#each taxonomyRows as tag (tag.name)}
            <li>
              <div>
                <button class="m3-state-layer tax-link" type="button" disabled={rowsLocked || !tag.count}
                onclick={() => focusTaxonomy(tag.name,taxonomy)}><strong>{taxonomy === "tag" ? "#" : ""}{tag.name}</strong></button>
                <small>{(taxSource==="moments"?at.composer.momentCount:copy.count).replace("{n}", String(tag.count))}</small>
              </div>
              {#if renamingOldTag === tag.name}
                <form onsubmit={e => { e.preventDefault(); updateTag(tag.name, renamingNewTag); }}>
                  <input type="text" bind:value={renamingNewTag} disabled={rowsLocked}
                    placeholder={taxonomy === "tag" ? copy.tagName : at.composer.category} aria-label={taxonomy === "tag" ? copy.tagName : at.composer.category} />
                  <button type="submit" class="primary m3-state-layer" disabled={rowsLocked || !renamingNewTag.trim() || renamingNewTag.trim() === tag.name}>{at.composer.taxReview}</button>
                  <button type="button" class="m3-state-layer" disabled={tagBusy}
                    onclick={() => { renamingOldTag = renamingNewTag = ""; }}>{at.cancel}</button>
                </form>
              {:else}
                <div>
                  <button type="button" class="m3-state-layer" disabled={rowsLocked}
                    onclick={() => { fillMissing=false; renamingOldTag = tag.name; renamingNewTag = tag.name; }}>{copy.rename}</button>
                  <button type="button" class="remove m3-state-layer" disabled={rowsLocked}
                    onclick={() => updateTag(tag.name)}>{at.delete}</button>
                </div>
              {/if}
            </li>
          {:else}
            {#if !missingCount && !listBusy && !listFailed}<li>{taxonomy === "tag" ? copy.noTags : at.composer.taxEmpty}</li>{/if}
          {/each}
        </ul>
        {/if}
      </div>
    </dialog>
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
  .admin-modal {
    width: min(94vw, 42rem);
    padding: 0;
    border: 0;
    margin: auto;
    border-radius: 1.5rem;
    max-height: 94dvh;
    max-width: none;
    background: var(--surface);
    color: var(--on-surface);
    overscroll-behavior: contain;
  }
  .pending-dialog { width: min(94vw, 26rem); }
  .pending-dialog button[data-dialog-close] { background: var(--surface-container); }
  .tag-manager { width: min(94vw, 38rem); }
  .tags-content {
    display: flex; flex-direction: column; max-height: 92dvh; overflow-y: auto; gap: .75rem; padding: 1.25rem;
    font-size: .88rem; overflow-wrap: anywhere;
  }
  .tags-content :is(header, form, li, li > div) {
    display: flex; align-items: center; flex-wrap: wrap; gap: .5rem;
  }
  .tags-content header, .tags-content li { justify-content: space-between; }
  .tags-content h2 { font-size: 1.25rem; font-weight: 700; }
  .tags-content li form { flex: 1 0 100%; }
  .tags-content small, .tags-content p:first-of-type { color: var(--on-surface-variant); }
  .tags-content ul { overflow-y: auto; min-height: min(5rem, 28dvh); }
  .tags-content li { border-top: 1px solid var(--outline-variant); padding: .65rem .3rem; }
  .tags-content input {
    min-width: min(9rem, 100%); flex: 1; min-height: 44px; padding: .5rem .75rem; font-size: 1rem;
    background: var(--surface-container-low); border: 1px solid var(--outline-variant); border-radius: .8rem;
  }
  .tags-content button {
    min-height: 44px; min-width: 44px; border-radius: 1.5rem; padding-inline: .75rem; color: var(--primary);
  }
  .tags-content button:disabled { opacity: .5; }
  .tags-content header button { font-size: 1.3rem; }
  .tags-content .primary { background: var(--primary); color: var(--on-primary); }
  .tags-content .remove { color: var(--error); }
  .tags-content .tax-link { padding-inline: .25rem; color:var(--primary); max-width:100%; overflow-wrap:anywhere; text-align:start; }
  @media (max-height: 450px) {
    .tags-content { display: block; }
    .tags-content ul, .tags-content form { margin-top: .75rem; }
  }
  .admin-modal[data-content-editor="page"] { width: min(96vw, 64rem); }
  .admin-modal[data-content-editor="page"] > div { max-width: none; }
  .admin-modal:has(> .max-w-sm) { width: min(94vw, 24rem); }
  .admin-modal:has(> .max-w-md) { width: min(94vw, 28rem); }
  .admin-modal::backdrop { background: rgb(0 0 0 / .4); }
  .modal-error { position: sticky; top: 0; z-index: 2; padding: .8rem 1rem; background: var(--error-container); color: var(--on-error-container); }
  @media (max-width: 660px) {
    .admin-modal > div { padding: 1rem; }
    .admin-modal :is(input:not([type="checkbox"],[type="file"]),textarea,select) { font-size: 16px; min-height: 44px; }
  }
  .admin-workspace[hidden] { display: none; }
  .writing-page {
    flex: 1; min-height: 0; width: 100%; background: var(--surface); color: var(--on-surface);
  }
  .admin-record-table td {
    overflow-wrap: anywhere;
  }
  button[aria-busy]:disabled {
    cursor: progress;
    opacity: .65;
  }
  @media (max-width: 767px) {
    [data-admin-scroll] { scroll-padding-block: 1rem 9rem; }
    .admin-record-table td:first-child span:not(.break-all) {
      flex-shrink: 0;
    }
    .admin-record-table td:first-child .break-all {
      word-break: normal;
    }
    .admin-record-table, .admin-record-table tbody {
      display: block;
      width: 100%;
      min-width: 0;
    }
    .admin-record-table thead {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
    }
    .admin-record-table tbody tr {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: .6rem .9rem;
      padding: 1rem;
    }
    .admin-record-table td {
      padding: 0;
      min-width: 0;
      max-width: 100%;
    }
    .admin-record-table td:first-child, .admin-record-table td:last-child {
      flex: 0 0 100%;
    }
    .admin-record-table td[data-label]::before {
      content: attr(data-label);
      margin-inline-end: .35rem;
      font-weight: 400;
      color: var(--on-surface-variant);
    }
    .admin-record-table td:last-child:not([colspan]) {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: .4rem;
      text-align: start;
    }
    .admin-record-table td button {
      min-height: 44px;
      padding: .45rem .9rem;
      margin: 0;
      background: var(--surface-container);
      border-radius: var(--shape-corner-m, 14px);
    }
  }
</style>
