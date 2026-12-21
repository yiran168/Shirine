<script lang="ts">
  import { canEdit, canManage, workspaceAccess, type WorkspaceAccess } from "../../../../shared/workspace-access";
  import { audioCaptions, publicExcerpt } from "../../../../shared/content-excerpt";
  import { workspaceText } from "@i18n/workspace";
  import { contentTags, inputTags } from "../../../../shared/content-tags";
  import { postFormFrom } from "@utils/post-review";
  import { getContentText } from "@i18n/adminContent";
  import MascotSettings from "./MascotSettings.svelte";
  import { defaultMascotModel, defaultMascotLibrary, readMascotLibrary } from "../../../../shared/mascot-models";
  import { mascotConfigKey } from "@utils/mascot-visibility";
  import { getPermissionText } from "@i18n/permission";
  import { browserStorage } from "@utils/browser-storage";
  import { dialogExit, showModalDialog } from "@utils/modal-dialog";
  import { panelChange } from "@utils/motion";
  import { defaultCursorEffect, readCursorEffect, sameCursor, validCursorEffect, type CursorEffect } from "../../../../shared/cursor-effect";
  import GlassSettings from "./GlassSettings.svelte";
  import { publishGlass, watchGlass } from "@utils/glass";
  import { readGlass } from "../../../../shared/appearance";
  import { changedSiteCursor, publishCursorPreference } from "@utils/cursor-effects";
  import { accountSettings, changedSettings, settingsSnapshot } from "@utils/settings-patch";
  import { cursorSettings } from "@utils/cursor-settings.svelte";
  import type { CursorLabels } from "@i18n/cursor";
  import CursorEffects from "@components/organisms/CursorEffects.svelte";
  import { onDestroy, onMount, tick } from "svelte";
  import { readerPath, writingPage, writingPath, type WritingPage } from "@utils/writing-page";
  import {
    estimatedBytes, collectMediaPages, editorMediaPath, stableEditorMedia, matchesMedia, mediaName, namedPresets, mergeMediaFiles, missingPresets, orderMedia, runMediaBatch, sourceName, type MediaOrder,
    type MediaFile, type PresetFile, type UploadSource, type FailedUpload,
  } from "@utils/media-library";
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
  import { musicTrackError, trackId } from "../../../../shared/music";
  import { defaultProfileLinks } from "../../../../shared/profile-links";
  import { requireUploadStorage, storageChoices } from "../../services/storage";
  import MediaRemoval from "./MediaRemoval.svelte";
  import MediaNameDialog from "./MediaNameDialog.svelte";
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
    mediaApi,
    aiApi,
    request as apiRequest,
    uploadFile as uploadMediaFile,
  } from "../../services/api";
  import { getDiscussionText } from "@i18n/discussion";
  import { SUPPORTED_LANGUAGES, getAdminText } from "@i18n/adminI18n";
  import { compassData } from "../../data/compass";
  import { animeData } from "../../data/anime";
  import { projectsData } from "../../data/projects";
  import { devicesData } from "../../data/devices";
  import { skillsData } from "../../data/skills";
  import { timelineData } from "../../data/timeline";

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

  type TabType = "comments" | "overview" | "posts" | "albums" | "moments" | "pages" | "friends" | "projects" | "devices" | "skills" | "compass" | "anime" | "timeline" | "media" | "guide" | "users" | "settings";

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
  const reviewCount = $derived(at.inbox.unread + " · " + unreadComments);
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
  const accessible = (tab: TabType) => manager || ["overview", "posts", "albums", "moments", "pages", "comments", "media", "guide"].includes(tab);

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

  // Settings State
  const adminCursor = cursorSettings("admin");
  let siteConfigState = $state({
    cursorEffect: defaultCursorEffect(),
    title: "Shirine",
    subtitle: "A Material 3 anime blog",
    lang: "zh_CN",
    githubUrl: "https://github.com/yiran168/Shirine",
    liquidGlassMode: "none" as "none" | "subtle" | "vibrant" | "crystal",
    themeHue: 240,
    themeStyle: "tonalSpot",
    topAppBarAlign: "center",
    wallpaperMode: "banner",
    texturePreset: "starlight",
    textureOpacity: 0.12,
    bannerFocus: { desktop: "", mobile: "" },
    bannerDesktop: "/assets/images/banner/desktop/1.webp",
    bannerMobile: "/assets/images/banner/mobile/1.webp",
    bannerSubtitles: "特別なことはないけど、君がいると十分です\n今でもあなたは私の光\n君ってさ、知らないうちに我的毎日になってたよ\n君と话すと、なんか毎日がちょっと楽しくなるんだ\n今日はなんでもない日。但是、ちょっとだけいい日",
    authorName: "Shirine",
    bio: "The rain remembers what the sky forgot to say.",
    avatar: "/assets/images/demo-avatar.webp",
    profileLinks: defaultProfileLinks(),
    announcementEnable: true,
    announcementTitle: "",
    announcementContent: "The only way to do great work is to love what you do",
    announcementLinks: [
      { text: "GitHub", url: "https://github.com/yiran168/Shirine" },
      { text: "Steam", url: "https://store.steampowered.com" },
      { text: "Facebook", url: "https://www.facebook.com" },
    ] as Array<{ text: string; url: string }>,
    musicEnable: true,
    musicAutoplay: true,
    musicReturnMode: "resume",
    musicProvider: "mixed",
    musicVolume: 0.7,
    musicMetingServer: "netease",
    musicMetingId: "14164869977",
    musicTracks: [] as any[],
    compass: JSON.parse(JSON.stringify(compassData)) as any[],
    anime: JSON.parse(JSON.stringify(animeData)) as any[],
    timeline: JSON.parse(JSON.stringify(timelineData)) as any[],
    projects: JSON.parse(JSON.stringify(projectsData)) as any[],
    devices: JSON.parse(JSON.stringify(devicesData)) as any[],
    skills: JSON.parse(JSON.stringify(skillsData)) as any[],
    friendApplyInfo: {
      name: "Shirine",
      url: "https://github.com/yiran168/Shirine",
      avatar: "/assets/images/demo-avatar.webp",
      desc: "The rain remembers what the sky forgot to say.",
    },
  });

  let mascotSettings = $state<MascotSettings>();
  let savedMascot = $state(defaultMascotModel);
  let systemConfigState = $state({
    checkinMode: "random", // "fixed" | "random"
    checkinFixedPoints: 10,
    checkinRandomMin: 5,
    checkinRandomMax: 20,
    registrationEnabled: true,
    turnstileEnable: false,
    commentTurnstileEnabled: false,
    recoveryTurnstileEnabled: false,
    turnstileSiteKey: "",
    turnstileSecretKey: "",
    live2dGuestEnable: true,
    live2dAdminEnable: true,
    live2dModel: defaultMascotModel,
    live2dLang: "zh_CN",
    live2dQuotes: "欢迎来到 Shirine！\n今天也是美好的一天～\n有什么想和我聊聊的吗？\n看文章累了就伸个懒腰吧！\n点击右下角按钮可以返回顶部哦～\n我会一直在这里陪着你的！",
    live2dModels: defaultMascotLibrary(),
    aiEnabled: true,
    aiApiUrl: "https://api.openai.com/v1",
    aiApiKey: "",
    aiModel: "gpt-4o-mini",
    publicR2Url: "",
  });

  // Distinct categories for instant click-and-reuse
  const distinctProjectCategories = $derived(
    Array.from(new Set(siteConfigState.projects.map((p: any) => p.category?.trim()).filter(Boolean))) as string[]
  );
  const distinctDeviceCategories = $derived(
    Array.from(new Set([
      "desk", "mobile", "audio", "peripheral", "other",
      ...siteConfigState.devices.map((d: any) => d.category?.trim()).filter(Boolean)
    ])) as string[]
  );
  const distinctSkillCategories = $derived(
    Array.from(new Set([
      "frontend", "backend", "tooling", "design", "other",
      ...siteConfigState.skills.map((s: any) => s.category?.trim()).filter(Boolean)
    ])) as string[]
  );

  const distinctTimelineCategories = $derived(
    Array.from(new Set([
      "milestone", "career", "project", "education", "life",
      ...siteConfigState.timeline.map((t: any) => t.category?.trim()).filter(Boolean)
    ])) as string[]
  );

  // Drag and Drop reordering states
  let draggedProjectIndex = $state<number | null>(null);
  let draggedDeviceIndex = $state<number | null>(null);
  let draggedSkillIndex = $state<number | null>(null);
  let draggedCompassIndex = $state<number | null>(null);
  let draggedAnimeIndex = $state<number | null>(null);
  let draggedTimelineIndex = $state<number | null>(null);

  // Media Library state
  let fallbackR2Url = $state("");

  const PRESET_MEDIA = __SHIRINE_PRESET_MEDIA__;

  let mediaStorage = $state("");
  let mediaCanUpload = $state(false);
  function changeMediaStorage() {
    if (!removingMedia) mediaInspection = null;
    mediaLoadController?.abort();
    mediaLoading = false;
    mediaLoadError = "";
    mediaSearch = "";
    mediaFilter = "all";
    clearScan();
    bucketFiles = [];
    renaming = null;
    uploadsDuringMediaLoad.clear();
    if (currentTab === "media" && mediaStorage) void loadMediaLibrary();
  }
  let bucketFiles = $state.raw<MediaFile[]>([]);
  let presetLabels = $state.raw<Record<string, string>>({});
  let presetError = $state(false);
  const mediaFiles = $derived([...bucketFiles, ...namedPresets(PRESET_MEDIA, presetLabels)]);
  let mediaVisibleCount = $state(100);
  let mediaFilter = $state<"all" | "image" | "audio" | "preset" | "uploaded">("all");
  let mediaSearch = $state("");
  let mediaOrder = $state<MediaOrder>("recent");
  let mediaUploading = $state(false);
  let mediaInspection = $state<{ key: string; name: string; destination: string; bucket: string; inspectOnly: boolean } | null>(null);
  let removingMedia = $state(false);
  let previewModalImage = $state<string | null>(null);
  let previewCopied = $state("");
  let renaming = $state.raw<MediaFile | null>(null);
  let audioDurations = $state<Record<string, number>>({});
  let legacyNames = $state.raw<Record<string, string>>({});
  const legacyKey = "shirine_media_custom_names";
  function oldNames(): Record<string, string> {
    try {
      const cached = JSON.parse(browserStorage.getItem(legacyKey) || "{}");
      return Object.fromEntries(Object.entries(cached).filter((entry): entry is [string, string] =>
        typeof entry[1] === "string" && !!entry[1].trim()));
    } catch { return {}; }
  }
  function oldName(file: MediaFile) {
    return Object.hasOwn(legacyNames, file.key) ? legacyNames[file.key] : "";
  }
  function clearOldName(key: string) {
    const latest = oldNames();
    if (latest[key] !== legacyNames[key]) return;
    delete latest[key];
    legacyNames = latest;
    if (Object.keys(latest).length) browserStorage.setItem(legacyKey, JSON.stringify(latest));
    else browserStorage.removeItem(legacyKey);
  }
  function renamedMedia(name: string, saved: boolean) {
    const file = renaming;
    if (!file) return;
    if (file.isPreset) presetLabels = { ...presetLabels, [file.key]: name };
    else {
      const updated = { ...file, displayName: name };
      bucketFiles = bucketFiles.map(f => f.key === file.key ? updated : f);
      if (mediaLoading || uploadsDuringMediaLoad.has(file.key)) uploadsDuringMediaLoad.set(file.key, updated);
    }
    if (saved) {
      clearOldName(file.key);
      renaming = null;
      showMessage(at.library.nameSaved);
    }
  }

  function formatAudioDurationBadge(sec?: number): string {
    if (!sec || isNaN(sec) || sec <= 0) return "--:--";
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m < 10 ? "0" : ""}${m}:${s < 10 ? "0" : ""}${s}`;
  }

  let scanController: AbortController | undefined;
  let unused = $state.raw<Set<string> | null>(null);
  let scanning = $state(false);
  let scanError = $state(false);
  let scanCount = $state(0);
  let scanAge = $state(0);
  let scanTime = $state(0);
  function clearScan() {
    scanController?.abort();
    unused = null;
    scanning = scanError = false;
    scanCount = 0;
  }
  onDestroy(clearScan);
  async function scanMedia() {
    if (!manager || mediaLoading || mediaLoadError || !mediaStorage || scanning) return;
    clearScan();
    scanning = true;
    const storage = mediaStorage;
    const files = bucketFiles;
    const current = new AbortController();
    scanController = current;
    const matches = new Set<string>();
    try {
      for (let i = 0; i < files.length; i += 30) {
        const keys = files.slice(i,i+30).map(file => file.key);
        const result = await mediaApi.usage(storage, keys, current.signal);
        if (current.signal.aborted || storage !== mediaStorage) return;
        if (!result.success || !Array.isArray(result.unused)) { scanError = true; return; }
        for (const key of result.unused) matches.add(key);
        scanCount = i + keys.length;
      }
      unused = matches;
      scanTime = Date.now();
      mediaFilter = "all";
      mediaSearch = "";
      mediaOrder = "largest";
      mediaVisibleCount = 100;
    } catch {
      if (!current.signal.aborted && scanController === current) scanError = true;
    } finally { if (scanController === current) scanning = false; }
  }
  const filteredMediaFiles = $derived.by(() => {
    let list = mediaFiles || [];
    if (unused) list = list.filter(f => !f.isPreset && unused!.has(f.key) &&
      (!scanAge || Date.parse(f.uploaded) <= scanTime - scanAge * 86400000));
    if (mediaFilter === "image") {
      list = list.filter((f) => /\.(png|jpe?g|webp|gif|svg|avif|ico)$/i.test(f.key) || f.httpMetadata?.contentType?.startsWith("image/"));
    } else if (mediaFilter === "audio") {
      list = list.filter((f) => /\.(mp3|flac|wav|ogg|m4a|aac)$/i.test(f.key) || f.httpMetadata?.contentType?.startsWith("audio/"));
    } else if (mediaFilter === "preset") {
      list = list.filter((f) => f.isPreset);
    } else if (mediaFilter === "uploaded") {
      list = list.filter((f) => !f.isPreset);
    }
    if (mediaSearch.trim()) {
      const q = mediaSearch.trim().toLowerCase();
      list = list.filter(f => matchesMedia(f, q) || oldName(f).toLowerCase().includes(q));
    }
    return mediaOrder === "recent" ? list : orderMedia(list, mediaOrder);
  });

  const unusedSize = $derived(unused ? filteredMediaFiles.reduce((sum,f) => sum + estimatedBytes(f),0) : 0);
  const hasLocalNames = $derived(mediaFiles.some(f => oldName(f) && oldName(f) !== f.displayName));
  const totalMediaStorageBytes = $derived(bucketFiles.reduce((acc, f) => acc + (f.size || 0) + (f.thumbnailBytes || 0), 0));

  // AI Writing Assistant state
  let clearAiApiKey = $state(false);
  let aiPaused = $state(false);
  let aiAvailableModels = $state<string[]>([]);
  let aiFetchingModels = $state(false);

  let settingsReady = $state(false);
  let settingsFailed = $state(false);
  let settingsRequest = 0;
  const currentSettings = () => settingsSnapshot(siteConfigState, systemConfigState, clearAiApiKey);
  let savedSettings: ReturnType<typeof currentSettings> | undefined;
  let cursorConflict = $state<CursorEffect | null>(null);

  function receiveCursorChange(event: StorageEvent) {
    if (currentTab !== "settings" || !settingsReady || !savedSettings) return;
    const next = changedSiteCursor(event);
    if (!next) return;
    const current = siteConfigState.cursorEffect;
    const original = savedSettings.site.cursorEffect;
    if (sameCursor(next, original)) {
      cursorConflict = null;
    } else if (sameCursor(current, original) || sameCursor(current, next)) {
      siteConfigState.cursorEffect = next;
      savedSettings.site.cursorEffect = next;
      cursorConflict = null;
    } else {
      cursorConflict = next;
    }
  }

  function resolveCursorConflict(useLatest: boolean) {
    if (!cursorConflict || !savedSettings) return;
    savedSettings.site.cursorEffect = readCursorEffect(cursorConflict);
    if (useLatest) siteConfigState.cursorEffect = readCursorEffect(cursorConflict);
    cursorConflict = null;
    void tick().then(() => {
      const controls = document.querySelector('[data-cursor-control="site"]');
      const selected = controls?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]');
      (selected ?? controls?.querySelector("input"))?.focus({ preventScroll: true });
    });
  }

  onDestroy(() => { navigationRequest++; settingsRequest++; });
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
    if (!isAdmin || !accessible(tab) || currentTab !== tab) return;
    const revision = ++navigationRequest;
    failedTab = undefined;
    loadingTab = tab;
    let ticket = 0;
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
          configApi.getSite(),
        ]);
        if (revision !== navigationRequest) return;
        if (!friendsRes.success || !siteRes.success) failedTab = tab;
        if (friendsRes.success) friends = friendsRes.data || [];
        friendSettingsReady = Boolean(siteRes.success && siteRes.data);
        if (siteRes.success && siteRes.data?.friendApplyInfo) {
          siteConfigState = {
            ...siteConfigState,
            friendApplyInfo: {
              ...siteConfigState.friendApplyInfo,
              ...siteRes.data.friendApplyInfo,
            },
          };
        }
      } else if (tab === "users") {
        await loadUsers(userPage);
      } else if (tab === "media" && mediaStorage) {
        await loadMediaLibrary();
      } else if (tab === "settings" || tab === "compass" || tab === "anime" || tab === "projects" || tab === "devices" || tab === "skills" || tab === "timeline") {
        ticket = ++settingsRequest;
        settingsReady = false;
        settingsFailed = false;
        const [siteRes, sysRes] = await Promise.all([
          configApi.getSiteForEditing(),
          configApi.getAdminSystem(),
        ]);
        if (ticket !== settingsRequest) return;
        if (!siteRes.success || !sysRes.success || !siteRes.data || !sysRes.data) {
          settingsFailed = true;
          showMessage(copy.settingsFailure, true);
          return;
        }
        if (siteRes.success && siteRes.data) {
          const s = siteRes.data.site || {};
          const p = siteRes.data.profile || {};
          const m = siteRes.data.music || {};
          const a = siteRes.data.announcement || {};
          siteConfigState = {
            ...siteConfigState,
            title: s.title ?? siteConfigState.title,
            subtitle: s.subtitle ?? siteConfigState.subtitle,
            lang: s.lang ?? siteConfigState.lang,
            githubUrl: s.githubUrl ?? siteConfigState.githubUrl,
            liquidGlassMode: readGlass(s.liquidGlassMode),
            cursorEffect: readCursorEffect(s.cursorEffect ?? siteRes.data.cursorEffect),
            themeHue: s.themeColor?.hue ?? siteConfigState.themeHue,
            themeStyle: s.themeColor?.style ?? siteConfigState.themeStyle,
            topAppBarAlign: s.topAppBar?.contentAlign ?? siteConfigState.topAppBarAlign,
            wallpaperMode: s.wallpaperMode?.defaultMode ?? siteConfigState.wallpaperMode,
            texturePreset: s.texture?.defaultPreset ?? siteConfigState.texturePreset,
            textureOpacity: s.texture?.defaultOpacity ?? siteConfigState.textureOpacity,
            bannerFocus: { desktop: s.bannerFocus?.desktop || "", mobile: s.bannerFocus?.mobile || "" },
            bannerDesktop: Array.isArray(s.banner?.src?.desktop)
              ? s.banner.src.desktop.join("\n")
              : (s.banner?.src?.desktop ?? siteConfigState.bannerDesktop),
            bannerMobile: Array.isArray(s.banner?.src?.mobile)
              ? s.banner.src.mobile.join("\n")
              : (s.banner?.src?.mobile ?? siteConfigState.bannerMobile),
            bannerSubtitles: Array.isArray(s.banner?.homeText?.subtitle)
              ? s.banner.homeText.subtitle.join("\n")
              : siteConfigState.bannerSubtitles,
            authorName: p.name ?? siteConfigState.authorName,
            bio: p.bio ?? siteConfigState.bio,
            avatar: p.avatar ?? siteConfigState.avatar,
            profileLinks: Array.isArray(p.links) ? p.links : siteConfigState.profileLinks,
            announcementEnable: a.enable ?? siteConfigState.announcementEnable,
            announcementTitle: a.title ?? siteConfigState.announcementTitle,
            announcementContent: a.content ?? siteConfigState.announcementContent,
            announcementLinks: Array.isArray(a.links)
              ? a.links
              : (a.link && a.link.url ? [{ text: a.link.text || "GitHub", url: a.link.url }] : siteConfigState.announcementLinks),
            musicEnable: m.enable ?? siteConfigState.musicEnable,
            musicAutoplay: m.autoplay ?? true,
            musicReturnMode: m.returnMode ?? "resume",
            musicProvider: m.provider ?? siteConfigState.musicProvider,
            musicVolume: m.defaultVolume ?? siteConfigState.musicVolume,
            musicMetingServer: m.meting?.server ?? siteConfigState.musicMetingServer,
            musicMetingId: m.meting?.id ?? siteConfigState.musicMetingId,
            musicTracks: Array.isArray(m.tracks)
              ? m.tracks.map((track: any, index: number) => ({
                  ...(track && typeof track === "object" ? track : {}),
                  id: trackId(track?.id, index),
                }))
              : siteConfigState.musicTracks,
            timeline: Array.isArray(siteRes.data.timeline) ? siteRes.data.timeline : (siteConfigState.timeline?.length ? siteConfigState.timeline : JSON.parse(JSON.stringify(timelineData))),
            compass: Array.isArray(siteRes.data.compass) ? siteRes.data.compass : structuredClone(compassData),
            anime: Array.isArray(siteRes.data.anime) ? siteRes.data.anime : structuredClone(animeData),
            projects: Array.isArray(siteRes.data.projects) ? siteRes.data.projects : (siteConfigState.projects?.length ? siteConfigState.projects : JSON.parse(JSON.stringify(projectsData))),
            devices: Array.isArray(siteRes.data.devices) ? siteRes.data.devices : (siteConfigState.devices?.length ? siteConfigState.devices : JSON.parse(JSON.stringify(devicesData))),
            skills: Array.isArray(siteRes.data.skills) ? siteRes.data.skills : (siteConfigState.skills?.length ? siteConfigState.skills : JSON.parse(JSON.stringify(skillsData))),
            friendApplyInfo: siteRes.data.friendApplyInfo ?? siteConfigState.friendApplyInfo,
          };
          if (siteRes.data.fallbackR2Url) {
            fallbackR2Url = siteRes.data.fallbackR2Url;
          }
        }
        if (sysRes.success && sysRes.data) {
          const loadedQuotes = sysRes.data.live2dQuotes;
          const formattedQuotes = Array.isArray(loadedQuotes)
            ? loadedQuotes.join("\n")
            : (typeof loadedQuotes === "string" ? loadedQuotes : systemConfigState.live2dQuotes);
          const customR2 = typeof sysRes.data.publicR2Url === "string" ? sysRes.data.publicR2Url : "";
          clearAiApiKey = false;
          aiAvailableModels = [];
          aiPaused = sysRes.data.aiEnabled === false;
          savedMascot = sysRes.data.live2dModel || defaultMascotModel;
          systemConfigState = {
            ...systemConfigState,
            ...sysRes.data,
            registrationEnabled: sysRes.data.registrationEnabled ?? true,
            recoveryTurnstileEnabled: sysRes.data.recoveryTurnstileEnabled ?? sysRes.data.turnstileEnable ?? false,
            commentTurnstileEnabled: sysRes.data.commentTurnstileEnabled ?? sysRes.data.turnstileEnable ?? false,
            live2dModel: savedMascot,
            live2dModels: readMascotLibrary(sysRes.data.live2dModels),
            live2dQuotes: formattedQuotes,
            publicR2Url: customR2,
          };
          if (sysRes.data.fallbackR2Url) {
            fallbackR2Url = sysRes.data.fallbackR2Url;
          }
        }
        savedSettings = currentSettings();
        document.body.dataset.liquidGlass = siteConfigState.liquidGlassMode;
        cursorConflict = null;
        settingsReady = true;
      }
    } catch (err) {
      if (revision !== navigationRequest) return;
      if (ticket) {
        if (ticket !== settingsRequest) return;
        settingsReady = false;
        settingsFailed = true;
        showMessage(copy.settingsFailure, true);
        return;
      }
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
      if (removingMedia || commentSending) return;
      if (isSavingAllSettings) return showMessage(at.waitForTransfer, true);
      if (settingsChanged() && !window.confirm(at.discardEdits)) return;
      if (currentTab === "comments") { commentStart = "sources"; sourceFilter = undefined; }
      if (currentTab !== "overview") resumeSlot = "";
      mediaInspection = null;
      renaming = null;
      if (activeEditor && !closeEditor()) return;
      document.querySelector<HTMLElement>("[data-admin-scroll]")?.scrollTo({ top: 0, behavior: "instant" });
      previewModalImage = null;
      contentList.cancel();
      listFailed = false;
      userRequest++;
      navigationRequest++;
      cancelAlbumRead();
      loadingTab = failedTab = undefined;
      settingsRequest++;
      editorRequest++;
      listBusy = false;
      if (currentTab === "media") { mediaLoadController?.abort(); clearScan(); }
    }
    if (tab === "settings" && currentTab === "settings" && (isSavingAllSettings || settingsChanged())) return;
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
      void tick().then(() => {
        const panel = document.getElementById("ai-service");
        panel?.scrollIntoView({block:"start"});
        panel?.focus({preventScroll:true});
      });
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
    const stopGlass = watchGlass(next => {
      if (!savedSettings || !settingsReady || currentTab !== "settings") return;
      if (siteConfigState.liquidGlassMode === savedSettings.site.liquidGlassMode)
        siteConfigState.liquidGlassMode = next;
      savedSettings.site.liquidGlassMode = next;
    });
    window.addEventListener("storage", receiveCursorChange);
    window.addEventListener("keydown", cancelLoading);
    return () => {
      editorRequest++;
      writerLoad.cancel();
      stopGlass();
      window.removeEventListener("storage", receiveCursorChange);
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

  // --- Music Operations ---
  function addMusicTrack() {
    siteConfigState.musicTracks = [
      ...siteConfigState.musicTracks,
      {
        id: "track-" + Date.now(),
        title: "新音乐曲目",
        artist: "未知歌手",
        cover: "/assets/images/music/dazbee.webp",
        source: "/assets/music/url/dazbee.mp3",
        duration: 240,
      },
    ];
  }

  function removeMusicTrack(index: number) {
    siteConfigState.musicTracks = siteConfigState.musicTracks.filter((_, i) => i !== index);
  }

  function handleAudioTrackUpload(e: Event, track: any) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (file) {
      const src = URL.createObjectURL(file);
      const release = () => URL.revokeObjectURL(src);
      try {
        const probe = new Audio();
        probe.preload = "metadata";
        probe.onloadedmetadata = () => {
          release();
          if (probe.duration && !isNaN(probe.duration) && isFinite(probe.duration)) {
            track.duration = Math.round(probe.duration);
          }
        };
        probe.onerror = release;
        probe.onabort = release;
        probe.src = src;
      } catch { release(); }
    }
    handleGenericUpload(e, (url) => {
      track.source = url;
    });
  }

  function probeTrackDuration(track: any) {
    if (!track.source) {
      showMessage("请先输入或上传音频链接", true);
      return;
    }
    try {
      const probe = new Audio(track.source);
      probe.preload = "metadata";
      probe.onloadedmetadata = () => {
        if (probe.duration && !isNaN(probe.duration) && isFinite(probe.duration)) {
          track.duration = Math.round(probe.duration);
          showMessage(`探测音频时长成功: ${Math.floor(track.duration / 60)}分${track.duration % 60}秒`);
        } else {
          showMessage("未能解析该音频时长，可手动在输入框中填写秒数", true);
        }
      };
      probe.onerror = () => {
        showMessage("无法探测该音频（可能存在跨域限制），请手动输入秒数", true);
      };
      probe.load();
    } catch {
      showMessage("探测音频时长异常，请手动输入秒数", true);
    }
  }

  // --- Profile Links Operations ---
  const profilePresets = [
    ...defaultProfileLinks(),
    { name: "Facebook", icon: "fa6-brands:facebook", url: "https://www.facebook.com" },
    { name: "Telegram", icon: "fa6-brands:telegram", url: "https://t.me" },
  ];
  function profileLinkHint(icon: string) {
    if (icon === "fa6-brands:bilibili") return "https://space.bilibili.com/你的 UID";
    if (icon === "fa6-brands:qq") return "粘贴 QQ 个人或群聊分享链接";
    if (icon === "feishu") return "粘贴飞书个人名片或群聊分享链接";
    return "https://...";
  }
  function addProfileLink(preset?: { name: string; icon: string; url: string }) {
    siteConfigState.profileLinks = [
      ...siteConfigState.profileLinks,
      preset ? { ...preset } : { name: "GitHub", icon: "fa6-brands:github", url: "https://github.com" },
    ];
  }

  function removeProfileLink(index: number) {
    siteConfigState.profileLinks = siteConfigState.profileLinks.filter((_, i) => i !== index);
  }

  // --- Announcement Multi-Links Operations ---
  function addAnnouncementLinkPreset(name: "github" | "steam" | "facebook") {
    let preset = { text: "GitHub", url: "https://github.com/yiran168/Shirine" };
    if (name === "steam") {
      preset = { text: "Steam", url: "https://store.steampowered.com" };
    } else if (name === "facebook") {
      preset = { text: "Facebook", url: "https://www.facebook.com" };
    }
    const current = siteConfigState.announcementLinks || [];
    if (!current.some((l) => l.text.toLowerCase() === preset.text.toLowerCase())) {
      siteConfigState.announcementLinks = [...current, preset];
    }
  }

  function addCustomAnnouncementLink() {
    siteConfigState.announcementLinks = [
      ...(siteConfigState.announcementLinks || []),
      { text: "自定义链接", url: "https://" },
    ];
  }

  function removeAnnouncementLink(index: number) {
    siteConfigState.announcementLinks = siteConfigState.announcementLinks.filter((_, i) => i !== index);
  }

  async function saveCompassSettings() {
    if (!settingsReady) return showMessage("请先成功加载设置，再保存修改", true);
    try {
      const res = await configApi.updateSite({ compass: siteConfigState.compass });
      if (res.success) {
        showMessage("站点罗盘导航分类与网址已保存成功！刷新前台 /compass/ 即可查看最新内容");
      } else {
        showMessage(res.error || "保存站点罗盘失败", true);
      }
    } catch (err: any) {
      showMessage(err.message, true);
    }
  }

  async function saveAnimeSettings() {
    if (!settingsReady) return showMessage("请先成功加载设置，再保存修改", true);
    try {
      const res = await configApi.updateSite({ anime: siteConfigState.anime });
      if (res.success) {
        showMessage("追番列表与进度已保存成功！刷新前台 /anime/ 即可查看最新内容");
      } else {
        showMessage(res.error || "保存番剧列表失败", true);
      }
    } catch (err: any) {
      showMessage(err.message, true);
    }
  }

  function resetCompassToDefault() {
    siteConfigState.compass = JSON.parse(JSON.stringify(compassData));
    showMessage("已恢复全部 6 个默认罗盘预设分组，请点击右上角保存生效");
  }

  function resetAnimeToDefault() {
    siteConfigState.anime = JSON.parse(JSON.stringify(animeData));
    showMessage("已恢复全部 5 部默认番剧预设条目，请点击右上角保存生效");
  }

  // --- Compass Operations ---
  function addCompassShelf() {
    siteConfigState.compass = [
      ...siteConfigState.compass,
      {
        key: "shelf_" + Date.now().toString(36),
        name: "新建导航分组",
        icon: "material-symbols:folder-outline-rounded",
        blurb: "分组说明描述",
        entries: [
          { label: "示例站点", href: "https://example.com", note: "站点描述", icon: "material-symbols:link-rounded" },
        ],
      },
    ];
  }

  function removeCompassShelf(shelfIndex: number) {
    siteConfigState.compass = siteConfigState.compass.filter((_, i) => i !== shelfIndex);
  }

  function addCompassEntry(shelfIndex: number) {
    const shelf = siteConfigState.compass[shelfIndex];
    if (!shelf) return;
    shelf.entries = [
      ...(shelf.entries || []),
      {
        label: "新站点",
        href: "https://",
        note: "一句话说明",
        icon: "material-symbols:link-rounded",
      },
    ];
    siteConfigState.compass = [...siteConfigState.compass];
  }

  function removeCompassEntry(shelfIndex: number, entryIndex: number) {
    const shelf = siteConfigState.compass[shelfIndex];
    if (!shelf || !shelf.entries) return;
    shelf.entries = shelf.entries.filter((_: any, i: number) => i !== entryIndex);
    siteConfigState.compass = [...siteConfigState.compass];
  }

  // --- Anime Operations ---
  function addAnimeItem() {
    siteConfigState.anime = [
      ...siteConfigState.anime,
      {
        title: "新番剧",
        cover: "/assets/images/demo-avatar.webp",
        link: "https://",
        status: "watching",
        rating: 9.0,
        progress: { watched: 1, total: 12 },
        description: "番剧感想...",
        year: String(new Date().getFullYear()),
        studio: "动画公司",
        genres: ["动画", "日常"],
      },
    ];
  }

  function removeAnimeItem(index: number) {
    siteConfigState.anime = siteConfigState.anime.filter((_, i) => i !== index);
  }

  function moveAnimeItem(index: number, direction: "up" | "down") {
    const list = [...siteConfigState.anime];
    const targetIdx = direction === "up" ? index - 1 : index + 1;
    if (targetIdx < 0 || targetIdx >= list.length) return;
    const temp = list[index];
    list[index] = list[targetIdx];
    list[targetIdx] = temp;
    siteConfigState.anime = list;
  }

  function moveCompassShelf(index: number, direction: "up" | "down") {
    const list = [...siteConfigState.compass];
    const targetIdx = direction === "up" ? index - 1 : index + 1;
    if (targetIdx < 0 || targetIdx >= list.length) return;
    const temp = list[index];
    list[index] = list[targetIdx];
    list[targetIdx] = temp;
    siteConfigState.compass = list;
  }

  function moveCompassEntry(shelfIndex: number, entryIndex: number, direction: "up" | "down") {
    const shelf = siteConfigState.compass[shelfIndex];
    if (!shelf || !shelf.entries) return;
    const list = [...shelf.entries];
    const targetIdx = direction === "up" ? entryIndex - 1 : entryIndex + 1;
    if (targetIdx < 0 || targetIdx >= list.length) return;
    const temp = list[entryIndex];
    list[entryIndex] = list[targetIdx];
    list[targetIdx] = temp;
    shelf.entries = list;
    siteConfigState.compass = [...siteConfigState.compass];
  }

  // --- Projects Operations ---
  function addProjectItem() {
    siteConfigState.projects = [
      ...siteConfigState.projects,
      {
        key: "proj_" + Date.now().toString(36),
        title: "新项目",
        summary: "项目简要描述...",
        category: "theme",
        phase: "building",
        technologies: ["TypeScript", "Svelte"],
        icon: "material-symbols:deployed-code-outline-rounded",
        cover: "/assets/images/demo-avatar.webp",
        coverAlt: "项目封面预览",
        featured: false,
        pinned: false,
        website: "",
        repository: "https://github.com",
        year: String(new Date().getFullYear()),
        enable: true,
      },
    ];
  }

  function removeProjectItem(index: number) {
    siteConfigState.projects = siteConfigState.projects.filter((_, i) => i !== index);
  }

  function moveProjectItem(index: number, direction: "up" | "down") {
    const list = [...siteConfigState.projects];
    const targetIdx = direction === "up" ? index - 1 : index + 1;
    if (targetIdx < 0 || targetIdx >= list.length) return;
    const temp = list[index];
    list[index] = list[targetIdx];
    list[targetIdx] = temp;
    siteConfigState.projects = list;
  }

  async function saveProjectsSettings() {
    if (!settingsReady) return showMessage("请先成功加载设置，再保存修改", true);
    try {
      const res = await configApi.updateSite({ projects: siteConfigState.projects });
      if (res.success) {
        showMessage("精选项目列表已保存成功！前台刷新即现");
      } else {
        showMessage(res.error || "保存项目列表失败", true);
      }
    } catch (err: any) {
      showMessage(err.message, true);
    }
  }

  // --- Devices Operations ---
  function addDeviceItem() {
    siteConfigState.devices = [
      ...siteConfigState.devices,
      {
        id: "dev_" + Date.now().toString(36),
        name: "新设备",
        brand: "Apple",
        category: "desk",
        status: "active",
        specs: "配置说明",
        description: "日常工作与使用体验描述...",
        icon: "material-symbols:laptop-mac-rounded",
        image: "",
        featured: false,
        year: String(new Date().getFullYear()),
        link: "https://",
        enable: true,
      },
    ];
  }

  function removeDeviceItem(index: number) {
    siteConfigState.devices = siteConfigState.devices.filter((_, i) => i !== index);
  }

  function moveDeviceItem(index: number, direction: "up" | "down") {
    const list = [...siteConfigState.devices];
    const targetIdx = direction === "up" ? index - 1 : index + 1;
    if (targetIdx < 0 || targetIdx >= list.length) return;
    const temp = list[index];
    list[index] = list[targetIdx];
    list[targetIdx] = temp;
    siteConfigState.devices = list;
  }

  async function saveDevicesSettings() {
    if (!settingsReady) return showMessage("请先成功加载设置，再保存修改", true);
    try {
      const res = await configApi.updateSite({ devices: siteConfigState.devices });
      if (res.success) {
        showMessage("设备清单已保存成功！前台刷新即现");
      } else {
        showMessage(res.error || "保存设备清单失败", true);
      }
    } catch (err: any) {
      showMessage(err.message, true);
    }
  }

  // --- Skills Operations ---
  function addSkillItem() {
    siteConfigState.skills = [
      ...siteConfigState.skills,
      {
        name: "新技能",
        description: "技能描述与熟练度说明...",
        icon: "simple-icons:typescript",
        category: "frontend",
        level: "advanced",
        enable: true,
      },
    ];
  }

  function removeSkillItem(index: number) {
    siteConfigState.skills = siteConfigState.skills.filter((_, i) => i !== index);
  }

  function moveSkillItem(index: number, direction: "up" | "down") {
    const list = [...siteConfigState.skills];
    const targetIdx = direction === "up" ? index - 1 : index + 1;
    if (targetIdx < 0 || targetIdx >= list.length) return;
    const temp = list[index];
    list[index] = list[targetIdx];
    list[targetIdx] = temp;
    siteConfigState.skills = list;
  }

  async function saveSkillsSettings() {
    if (!settingsReady) return showMessage("请先成功加载设置，再保存修改", true);
    try {
      const res = await configApi.updateSite({ skills: siteConfigState.skills });
      if (res.success) {
        showMessage("技能清单已保存成功！前台刷新即现");
      } else {
        showMessage(res.error || "保存技能清单失败", true);
      }
    } catch (err: any) {
      showMessage(err.message, true);
    }
  }

  // --- Friend Apply Info Operation ---
  async function saveFriendApplyInfo() {
    if (!friendSettingsReady) return showMessage("请先成功加载友链设置，再保存修改", true);
    try {
      const res = await configApi.updateSite({ friendApplyInfo: siteConfigState.friendApplyInfo });
      if (res.success) {
        showMessage("本站友链申请信息已保存成功！前台申请窗口即刻生效");
      } else {
        showMessage(res.error || "保存申请信息失败", true);
      }
    } catch (err: any) {
      showMessage(err.message, true);
    }
  }

  // --- Timeline Operations ---
  function addTimelineItem() {
    siteConfigState.timeline = [
      {
        title: "新事件节点",
        date: new Date().toISOString().slice(0, 7).replace("-", "."),
        category: "milestone",
        subtitle: "自我突破",
        location: "",
        description: "记录新的事件、职位或项目成就...",
        highlights: ["关键成就要点 1", "关键成就要点 2"],
        tags: ["Astro", "Svelte"],
        icon: "material-symbols:rocket-launch-rounded",
        featured: false,
        enable: true,
      },
      ...siteConfigState.timeline,
    ];
  }

  function removeTimelineItem(index: number) {
    siteConfigState.timeline = siteConfigState.timeline.filter((_, i) => i !== index);
  }

  function moveTimelineItem(index: number, direction: "up" | "down") {
    const list = [...siteConfigState.timeline];
    const targetIdx = direction === "up" ? index - 1 : index + 1;
    if (targetIdx < 0 || targetIdx >= list.length) return;
    const temp = list[index];
    list[index] = list[targetIdx];
    list[targetIdx] = temp;
    siteConfigState.timeline = list;
  }

  async function saveTimelineSettings() {
    if (!settingsReady) return showMessage("请先成功加载设置，再保存修改", true);
    try {
      const res = await configApi.updateSite({ timeline: siteConfigState.timeline });
      if (res.success) {
        showMessage("时间线配置已保存成功！前台刷新即现");
      } else {
        showMessage(res.error || "保存时间线配置失败", true);
      }
    } catch (err: any) {
      showMessage(err.message, true);
    }
  }

  // --- Drag and Drop Handlers ---
  function dropFeature(kind: "compass" | "anime", target: number) {
    const from = kind === "compass" ? draggedCompassIndex : draggedAnimeIndex;
    if (from !== null && from !== target) {
      const list = [...siteConfigState[kind]];
      list.splice(target, 0, list.splice(from, 1)[0]);
      siteConfigState[kind] = list;
    }
    draggedCompassIndex = null; draggedAnimeIndex = null;
  }

  function handleProjectDrop(targetIdx: number) {
    if (draggedProjectIndex === null || draggedProjectIndex === targetIdx) return;
    const list = [...siteConfigState.projects];
    const item = list.splice(draggedProjectIndex, 1)[0];
    list.splice(targetIdx, 0, item);
    siteConfigState.projects = list;
    draggedProjectIndex = null;
  }

  function handleDeviceDrop(targetIdx: number) {
    if (draggedDeviceIndex === null || draggedDeviceIndex === targetIdx) return;
    const list = [...siteConfigState.devices];
    const item = list.splice(draggedDeviceIndex, 1)[0];
    list.splice(targetIdx, 0, item);
    siteConfigState.devices = list;
    draggedDeviceIndex = null;
  }

  function handleSkillDrop(targetIdx: number) {
    if (draggedSkillIndex === null || draggedSkillIndex === targetIdx) return;
    const list = [...siteConfigState.skills];
    const item = list.splice(draggedSkillIndex, 1)[0];
    list.splice(targetIdx, 0, item);
    siteConfigState.skills = list;
    draggedSkillIndex = null;
  }

  function handleTimelineDrop(targetIdx: number) {
    if (draggedTimelineIndex === null || draggedTimelineIndex === targetIdx) return;
    const list = [...siteConfigState.timeline];
    const item = list.splice(draggedTimelineIndex, 1)[0];
    list.splice(targetIdx, 0, item);
    siteConfigState.timeline = list;
    draggedTimelineIndex = null;
  }

  // --- Clipboard & Upload Helpers ---
  let uploadsDuringMediaLoad = new Map<string, MediaFile>();
  async function uploadFile(file: File, destination = mediaStorage) {
    const bucket = await requireUploadStorage(destination);
    const result = await uploadMediaFile(file, bucket);
    if (result.success && result.url && result.key) {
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
      clearScan();
      uploadsDuringMediaLoad.set(uploaded.key, uploaded);
      bucketFiles = mergeMediaFiles([...bucketFiles, uploaded], []);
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

  // --- Media Library Operations ---
  let mediaLoading = $state(false);
  const waitingForTab = $derived(loadingTab === currentTab ||
    (listBusy && ["posts","moments","users"].includes(currentTab)) ||
    (currentTab === "media" && mediaLoading));
  let mediaLoadError = $state("");
  let mediaLoadController: AbortController | undefined;
  onDestroy(() => mediaLoadController?.abort());
  async function loadMediaLibrary() {
    clearScan();
    mediaLoadController?.abort();
    const controller = new AbortController();
    mediaLoadController = controller;
    const previousUploads = bucketFiles;
    legacyNames = editor ? oldNames() : {};
    presetError = false;
    void mediaApi.presetNames(controller.signal).then(result => {
      if (controller.signal.aborted) return;
      if (result.success) presetLabels = result.names;
      else presetError = true;
    });
    uploadsDuringMediaLoad = new Map();
    mediaVisibleCount = 100;
    mediaLoadError = "";
    mediaLoading = true;
    try {
      const selectedStorage = mediaStorage || undefined;
      await collectMediaPages((cursor,signal)=>mediaApi.list(cursor,signal,selectedStorage), (files, complete) => {
        bucketFiles = mergeMediaFiles([
          ...(complete ? [] : previousUploads), ...files, ...uploadsDuringMediaLoad.values(),
        ], []);
      }, controller.signal);
    } catch (err: any) {
      if (controller.signal.aborted) return;
      console.error(err);
      mediaLoadError = err.message || "媒体列表加载失败";
      showMessage(mediaLoadError, true);
    } finally {
      if (mediaLoadController === controller) mediaLoading = false;
    }
  }

  function inspectMedia(file: MediaFile, inspectOnly: boolean) {
    if (file.isPreset || !mediaStorage || removingMedia) return;
    const bucket = mediaStorage === "r2" ? "Cloudflare R2"
      : $storageChoices.config?.channels.find(c => c.id === mediaStorage)?.name || mediaStorage;
    mediaInspection = {
      key: file.key, destination: mediaStorage, bucket, inspectOnly,
      name: mediaName(file),
    };
  }

  function removedMedia() {
    if (!mediaInspection) return;
    const { key, destination } = mediaInspection;
    mediaInspection = null;
    showMessage(at.mediaRemoved);
    clearOldName(key);
    if (mediaStorage !== destination || currentTab !== "media") return;
    bucketFiles = bucketFiles.filter(file => file.key !== key);
    uploadsDuringMediaLoad.delete(key);
    void loadMediaLibrary();
  }

  function formatFileSize(bytes: number): string {
    if (!bytes || bytes <= 0) return "0 B";
    const k = 1024;
    const sizes = ["B", "KB", "MB", "GB"];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return `${(bytes / Math.pow(k, i)).toFixed(1)} ${sizes[i]}`;
  }

  type BatchStatus = { done: number; total: number; skipped: number; failures: FailedUpload[] };
  let batchResults = $state.raw<Record<string, BatchStatus>>({});
  let batchProgress = $state<{ destination: string; index: number; name: string; total: number } | null>(null);
  let mediaSyncing = $state(false);
  const currentBatch = $derived(batchResults[mediaStorage]);
  const batchBusy = $derived(mediaUploading || mediaSyncing);

  function clearBatch(destination: string) {
    const next = { ...batchResults };
    delete next[destination];
    batchResults = next;
  }

  function handleMediaLibraryUpload(e: Event) {
    const input = e.target as HTMLInputElement;
    const files = Array.from(input.files || []);
    input.value = "";
    if (files.length) void submitMedia(files);
  }

  async function submitMedia(sources: UploadSource[], retry = false) {
    if (!mediaStorage || !mediaCanUpload || batchBusy) return;
    const destination = mediaStorage;
    const presets = sources.some(file => "key" in file);
    if (presets && (mediaLoading || mediaLoadError)) {
      showMessage("请先完整加载当前存储桶，再同步预设。", true);
      return;
    }
    const previous = currentBatch;
    const toSync = new Set(missingPresets(sources.filter((file): file is PresetFile => "key" in file), bucketFiles));
    const pending = sources.filter(source => !("key" in source) || toSync.has(source));
    const skipped = sources.length - pending.length;
    mediaSyncing = presets;
    mediaUploading = !presets;
    try {
      const failures = await runMediaBatch(pending, destination, uploadFile, (index, name) => {
        batchProgress = { destination, index, name, total: pending.length };
      });
      const done = pending.length - failures.length;
      const retained = retry ? [] : (previous?.failures || []).filter(f => !("key" in f.source) || !presets);
      const remaining = [...retained, ...failures];
      batchResults = { ...batchResults, [destination]: { done, total: pending.length, skipped, failures: remaining } };
      if (currentTab !== "media" || mediaStorage !== destination) return;
      if (done) {
        // Reveal successful uploads even when the list was filtered to presets.
        mediaFilter = "uploaded";
        mediaSearch = "";
        await loadMediaLibrary();
      }
    } finally {
      batchProgress = null;
      mediaSyncing = false;
      mediaUploading = false;
    }
  }

  function syncPresetsToStorage() {
    void submitMedia(PRESET_MEDIA);
  }

  // --- AI Writing Assistant Operations ---
  async function fetchAiModels() {
    if (aiPaused || !systemConfigState.aiEnabled || clearAiApiKey || aiFetchingModels) return;
    const apiUrl = systemConfigState.aiApiUrl;
    const apiKey = systemConfigState.aiApiKey;
    aiFetchingModels = true;
    try {
      const res = await aiApi.getModels({ apiUrl, apiKey });
      if (systemConfigState.aiApiUrl !== apiUrl || systemConfigState.aiApiKey !== apiKey ||
        aiPaused || !systemConfigState.aiEnabled || clearAiApiKey) return;
      if (res.success && Array.isArray(res.models) && res.models.length > 0) {
        aiAvailableModels = res.models;
        showMessage(at.assistantSettings.loaded.replace("{n}", String(res.models.length)));
      } else {
        showMessage(res.error || at.assistantSettings.failure, true);
      }
    } catch (err: any) {
      showMessage(err.message || at.assistantSettings.failure, true);
    } finally {
      aiFetchingModels = false;
    }
  }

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
    return currentTab === "settings" && settingsReady && savedSettings &&
      JSON.stringify(savedSettings) !== JSON.stringify(currentSettings());
  }

  const pendingTransfer = $derived(importingArticle || editorBusy || deletingContent || tagBusy || batchBusy || removingMedia || commentSending);
  $effect(() => {
    if (!isAdmin || signingOut || !(activeEditor || pendingTransfer || pendingReply || currentTab === "settings")) return;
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
    if (
      !confirm(
        overwrite
          ? "确定要恢复预设示例数据吗？此操作将重置数据库中现有的示例文章、相册、动态和友链。"
          : "确定将系统预设的示例数据（22 篇文章、6 条动态、精选相册与照片、3 个友链、4 首预设音乐）同步导入到数据库吗？"
      )
    )
      return;

    try {
      const res = await adminApi.seedPresets(overwrite);
      if (res.success) {
        showMessage("预设示例数据已成功同步到 D1 数据库！前台刷新即现，后台可自由编辑删除");
        if (currentTab === "overview") await overview?.refresh();
        else await loadTabData(currentTab);
      } else {
        showMessage(res.error || "同步失败", true);
      }
    } catch (err: any) {
      showMessage(err.message, true);
    }
  }

  let isSavingAllSettings = $state(false);

  // The two APIs save independently. Advance each baseline only after its
  // own request succeeds, and never replace edits made while awaiting it.
  async function saveSettings(scope: "all" | "domain" | "accounts" = "all") {
    if (!settingsReady || !savedSettings) return showMessage("请先成功加载设置，再保存修改", true);
    if (isSavingAllSettings) return;
    const baseline = savedSettings;
    const snapshot = currentSettings();
    const domainOnly = scope === "domain";
    if (scope === "accounts") {
      snapshot.system = accountSettings(baseline.system, snapshot.system);
    }
    const sitePatch = changedSettings(baseline.site, snapshot.site);
    const systemPatch = changedSettings(baseline.system, snapshot.system);
    const request = settingsRequest;
    if (scope === "all") {
      if (cursorConflict) return showCursorConflict();
      const mascotError = mascotSettings?.check();
      if (mascotError) return showMessage(mascotError, true);
      if (sitePatch.musicTracks) {
        const error = musicTrackError(sitePatch.musicTracks);
        if (error) return showMessage(error, true);
      }
    }
    if (!domainOnly) {
      if (Object.keys(systemPatch).some(key => key.startsWith("turnstile") || key === "commentTurnstileEnabled" || key === "recoveryTurnstileEnabled")
          && (snapshot.system.turnstileEnable || snapshot.system.commentTurnstileEnabled || snapshot.system.recoveryTurnstileEnabled)
          && (!snapshot.system.turnstileSiteKey.trim() || !snapshot.system.turnstileSecretKey.trim())) {
        return showMessage(at.verifyKeysRequired, true);
      }
      // Never send a replacement credential to a provider selected in another tab.
      if (systemPatch.aiApiKey) systemPatch.aiApiUrl = snapshot.system.aiApiUrl;
      if (systemPatch.turnstileSecretKey) systemPatch.turnstileSiteKey = snapshot.system.turnstileSiteKey;
    }
    const saveSite = domainOnly ? sitePatch.publicR2Url !== undefined : scope === "all" && Object.keys(sitePatch).length > 0;
    const saveSystem = !domainOnly && Object.keys(systemPatch).length > 0;
    if (!saveSite && !saveSystem) return showMessage(copy.settingsSame);
    isSavingAllSettings = true;
    try {
      if (saveSite) {
        // The site endpoint also updates the historical domain in system_configs.
        const fields = domainOnly ? { publicR2Url: sitePatch.publicR2Url } : sitePatch;
        const result = await configApi.updateSite(!domainOnly && sitePatch.cursorEffect
          ? { ...fields, previousCursorEffect: baseline.site.cursorEffect } : fields);
        if (!result.success) {
          if (request !== settingsRequest) return;
          if (result.code === "CURSOR_CONFLICT" && validCursorEffect(result.current)) {
            cursorConflict = readCursorEffect(result.current);
            return showCursorConflict();
          }
          return showMessage(result.error || "保存失败", true);
        }
        Object.assign(baseline.site, fields);
        if (!domainOnly && sitePatch.liquidGlassMode) publishGlass(sitePatch.liquidGlassMode);
        if (!domainOnly && sitePatch.cursorEffect) {
          publishCursorPreference(sitePatch.cursorEffect);
          if (request === settingsRequest && cursorConflict && sameCursor(cursorConflict, sitePatch.cursorEffect)) {
            cursorConflict = null;
          }
        }
      }
      if (saveSystem) {
        const result = await configApi.updateSystem(systemPatch);
        if (!result.success) {
          if (request === settingsRequest) showMessage(result.code === "TURNSTILE_KEYS_REQUIRED" ? at.verifyKeysRequired : result.error || "保存失败", true);
          return;
        }
        const mascotChanged = Object.keys(systemPatch).some(key => key.startsWith("live2d"));
        if (mascotChanged) {
          window.dispatchEvent(new CustomEvent("shirine-config-updated"));
          browserStorage.setItem(mascotConfigKey, String(Date.now()));
        }
        if (request !== settingsRequest) return;
        const sent = snapshot.system;
        const state = systemConfigState;
        if (mascotChanged) {
          savedMascot = sent.live2dModel;
          state.live2dModel = savedMascot;
          state.live2dModels = sent.live2dModels;
        }
        if (sent.clearAiApiKey || systemPatch.aiEnabled !== undefined) {
          aiPaused = sent.clearAiApiKey || !sent.aiEnabled;
          if (aiPaused) aiAvailableModels = [];
        }
        if (sent.clearAiApiKey) {
          if (state.aiEnabled === sent.aiEnabled) state.aiEnabled = false;
          sent.aiEnabled = false;
          clearAiApiKey = false;
          sent.clearAiApiKey = false;
        }
        const mask = "••••••••";
        for (const key of ["aiApiKey", "turnstileSecretKey"] as const) {
          const masked = key === "aiApiKey" && systemPatch.clearAiApiKey ? "" : sent[key] ? mask : baseline.system[key];
          if (state[key] === sent[key]) state[key] = masked;
          sent[key] = masked;
        }
        baseline.system = sent;
      }
      if (request === settingsRequest) {
        showMessage(scope === "accounts" ? at.accountSettingsSaved :
          domainOnly ? "R2 存储桶自定义域名已保存并即刻生效！" : "全站外观设定、存储配置、音乐曲目、背景图与系统设置已保存生效！");
      }
    } catch (err: any) {
      if (request === settingsRequest) showMessage(err.message, true);
    } finally {
      isSavingAllSettings = false;
    }
  }

  function showCursorConflict() {
    showMessage(copy.cursorConflict, true);
    void tick().then(() => document.querySelector<HTMLElement>("[data-cursor-conflict]")?.focus());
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
      <!-- Sidebar Navigation -->
      <aside class="admin-navigation w-full md:w-64 border-r border-[var(--outline-variant)]/20 bg-[var(--surface-container-lowest)] p-4 md:pb-20 flex md:flex-col gap-1 overflow-x-auto shrink-0 md:h-full md:overflow-y-auto relative z-20 pointer-events-auto">
        <button
          onclick={() => switchTab("overview")}
          aria-current={currentTab === "overview" ? "page" : undefined}
          class="flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm font-medium transition-all text-left whitespace-nowrap {currentTab === 'overview' ? 'bg-primary text-on-primary shadow-sm' : 'hover:bg-[var(--surface-container)] text-[var(--on-surface-variant)]'}"
        >
          <svg class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z"/></svg>
          <span>{at.overview}</span>
        </button>

        <button
          onclick={() => switchTab("posts")}
          aria-current={currentTab === "posts" ? "page" : undefined}
          class="flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm font-medium transition-all text-left whitespace-nowrap {currentTab === 'posts' ? 'bg-primary text-on-primary shadow-sm' : 'hover:bg-[var(--surface-container)] text-[var(--on-surface-variant)]'}"
        >
          <svg class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 20H5a2 2 0 01-2-2V6a2 2 0 012-2h10a2 2 0 012 2v1m2 13a2 2 0 01-2-2V7m2 13a2 2 0 002-2V9a2 2 0 00-2-2h-2m-4-3H9M7 16h6M7 8h6v4H7V8z"/></svg>
          <span>{at.posts}</span>
        </button>

        <button
          onclick={() => switchTab("albums")}
          aria-current={currentTab === "albums" ? "page" : undefined}
          class="flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm font-medium transition-all text-left whitespace-nowrap {currentTab === 'albums' ? 'bg-primary text-on-primary shadow-sm' : 'hover:bg-[var(--surface-container)] text-[var(--on-surface-variant)]'}"
        >
          <svg class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"/></svg>
          <span>{at.albums}</span>
        </button>

        <button
          onclick={() => switchTab("moments")}
          aria-current={currentTab === "moments" ? "page" : undefined}
          class="flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm font-medium transition-all text-left whitespace-nowrap {currentTab === 'moments' ? 'bg-primary text-on-primary shadow-sm' : 'hover:bg-[var(--surface-container)] text-[var(--on-surface-variant)]'}"
        >
          <svg class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"/></svg>
          <span>{at.moments}</span>
        </button>

        <button
          onclick={() => switchTab("pages")}
          aria-current={currentTab === "pages" ? "page" : undefined}
          class="flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm font-medium transition-all text-left whitespace-nowrap {currentTab === 'pages' ? 'bg-primary text-on-primary shadow-sm' : 'hover:bg-[var(--surface-container)] text-[var(--on-surface-variant)]'}"
        >
          <svg class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z"/></svg>
          <span>{at.pages}</span>
        </button>

        {#if manager}
          <button
            onclick={() => switchTab("friends")}
            aria-current={currentTab === "friends" ? "page" : undefined}
            class="flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm font-medium transition-all text-left whitespace-nowrap {currentTab === 'friends' ? 'bg-primary text-on-primary shadow-sm' : 'hover:bg-[var(--surface-container)] text-[var(--on-surface-variant)]'}"
          >
            <svg class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1"/></svg>
            <span>{at.friends}</span>
          </button>

          <button
            onclick={() => switchTab("projects")}
            aria-current={currentTab === "projects" ? "page" : undefined}
            class="flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm font-medium transition-all text-left whitespace-nowrap {currentTab === 'projects' ? 'bg-primary text-on-primary shadow-sm' : 'hover:bg-[var(--surface-container)] text-[var(--on-surface-variant)]'}"
          >
            <svg class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10"/></svg>
            <span>{at.projects}</span>
          </button>

          <button
            onclick={() => switchTab("devices")}
            aria-current={currentTab === "devices" ? "page" : undefined}
            class="flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm font-medium transition-all text-left whitespace-nowrap {currentTab === 'devices' ? 'bg-primary text-on-primary shadow-sm' : 'hover:bg-[var(--surface-container)] text-[var(--on-surface-variant)]'}"
          >
            <svg class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"/></svg>
            <span>{at.devices}</span>
          </button>

          <button
            onclick={() => switchTab("skills")}
            aria-current={currentTab === "skills" ? "page" : undefined}
            class="flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm font-medium transition-all text-left whitespace-nowrap {currentTab === 'skills' ? 'bg-primary text-on-primary shadow-sm' : 'hover:bg-[var(--surface-container)] text-[var(--on-surface-variant)]'}"
          >
            <svg class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/></svg>
            <span>{at.skills}</span>
          </button>

          <button
            onclick={() => switchTab("compass")}
            aria-current={currentTab === "compass" ? "page" : undefined}
            class="flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm font-medium transition-all text-left whitespace-nowrap {currentTab === 'compass' ? 'bg-primary text-on-primary shadow-sm' : 'hover:bg-[var(--surface-container)] text-[var(--on-surface-variant)]'}"
          >
            <svg class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 20l-5.447-2.724A1 1 0 013 16.382V5.618a1 1 0 011.447-.894L9 7m0 13l6-3m-6 3V7m6 10l4.553 2.276A1 1 0 0021 18.382V7.618a1 1 0 00-.553-.894L15 4m0 13V4m0 0L9 7"/></svg>
            <span>{at.compass}</span>
          </button>

          <button
            onclick={() => switchTab("anime")}
            aria-current={currentTab === "anime" ? "page" : undefined}
            class="flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm font-medium transition-all text-left whitespace-nowrap {currentTab === 'anime' ? 'bg-primary text-on-primary shadow-sm' : 'hover:bg-[var(--surface-container)] text-[var(--on-surface-variant)]'}"
          >
            <svg class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z"/></svg>
            <span>{at.anime}</span>
          </button>

          <button
            onclick={() => switchTab("timeline")}
            aria-current={currentTab === "timeline" ? "page" : undefined}
            class="flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm font-medium transition-all text-left whitespace-nowrap {currentTab === 'timeline' ? 'bg-primary text-on-primary shadow-sm' : 'hover:bg-[var(--surface-container)] text-[var(--on-surface-variant)]'}"
          >
            <svg class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
            <span>{at.timeline}</span>
          </button>
        {/if}

        <button
          onclick={() => switchTab("comments")}
          aria-describedby={unreadComments ? "sidebar-review-count" : undefined}
          title={unreadComments ? reviewCount : undefined}
          aria-current={currentTab === "comments" ? "page" : undefined}
          class="flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm font-medium transition-all text-left whitespace-nowrap {currentTab === 'comments' ? 'bg-primary text-on-primary shadow-sm' : 'hover:bg-[var(--surface-container)] text-[var(--on-surface-variant)]'}"
        >
          <svg class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 9h8m-8 4h5M5 18H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-9l-6 4z"/></svg>
          <span>{at.inbox.title}</span>
          {#if unreadComments}
            <span aria-hidden="true" class="review-count">{unreadComments > 99 ? "99+" : unreadComments}</span>
            <span hidden id="sidebar-review-count">{reviewCount}</span>
          {/if}
        </button>
        <button
          onclick={() => switchTab("media")}
          aria-current={currentTab === "media" ? "page" : undefined}
          class="flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm font-medium transition-all text-left whitespace-nowrap {currentTab === 'media' ? 'bg-primary text-on-primary shadow-sm' : 'hover:bg-[var(--surface-container)] text-[var(--on-surface-variant)]'}"
        >
          <svg class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"/></svg>
          <span>{at.media}</span>
        </button>

        <button
          onclick={() => switchTab("guide")}
          aria-current={currentTab === "guide" ? "page" : undefined}
          class="flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm font-medium transition-all text-left whitespace-nowrap {currentTab === 'guide' ? 'bg-primary text-on-primary shadow-sm' : 'hover:bg-[var(--surface-container)] text-[var(--on-surface-variant)]'}"
        >
          <svg class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253"/></svg>
          <span>{at.guide}</span>
        </button>

        {#if manager}
          <a data-no-swup onclick={navigate} href={`/admin/ai/?lang=${adminLang}`} class="m3-state-layer flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm font-medium whitespace-nowrap text-[var(--on-surface-variant)]">
            <svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linejoin="round" aria-hidden="true">
              <rect x="3" y="3" width="18" height="18" rx="5"/><path d="m6.5 9 3 3-3 3M12 15h5M14 8h4m-2-2v4"/>
            </svg>
            <span>{levels.ai}</span>
          </a>
          <button
            onclick={() => switchTab("users")}
            aria-current={currentTab === "users" ? "page" : undefined}
            class="flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm font-medium transition-all text-left whitespace-nowrap {currentTab === 'users' ? 'bg-primary text-on-primary shadow-sm' : 'hover:bg-[var(--surface-container)] text-[var(--on-surface-variant)]'}"
          >
            <svg class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z"/></svg>
            <span>{at.users}</span>
          </button>

          <button
            onclick={() => switchTab("settings")}
            aria-current={currentTab === "settings" ? "page" : undefined}
            class="flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm font-medium transition-all text-left whitespace-nowrap {currentTab === 'settings' ? 'bg-primary text-on-primary shadow-sm' : 'hover:bg-[var(--surface-container)] text-[var(--on-surface-variant)]'}"
          >
            <svg class="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/></svg>
            <span>{at.settings}</span>
          </button>
        {/if}
      </aside>

      <!-- Main Workspace -->
      <main bind:this={listElement} use:panelChange={writing ? "" : currentTab}
        aria-busy={waitingForTab} data-admin-scroll={!writing || undefined} tabindex="-1" class="flex-1 min-w-0 p-4 sm:p-6 md:p-8 overflow-y-auto min-h-0">
        {#if waitingForTab}
          <div class="workspace-progress" role="progressbar" aria-label={getUserMenuText(adminLang).loadingPanel}></div>
        {/if}
        {#if failedTab === currentTab || (settingsFailed && ["compass","anime","projects","devices","skills","timeline"].includes(currentTab))}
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
                  bind:value={siteConfigState.friendApplyInfo.name}
                  placeholder="如 Shirine"
                  class="w-full px-3 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-xs font-bold outline-none"
                />
              </div>
              <div>
                <label for="config-site-friend-apply-info-url" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">本站网址</label>
                <input id="config-site-friend-apply-info-url"
                  type="text"
                  bind:value={siteConfigState.friendApplyInfo.url}
                  placeholder="https://..."
                  class="w-full px-3 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-xs outline-none font-mono"
                />
              </div>
              <div>
                <label for="config-site-friend-apply-info-avatar" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">站点头像 URL</label>
                <input id="config-site-friend-apply-info-avatar"
                  type="text"
                  bind:value={siteConfigState.friendApplyInfo.avatar}
                  placeholder="/assets/images/demo-avatar.webp"
                  class="w-full px-3 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-xs outline-none"
                />
              </div>
              <div>
                <label for="config-site-friend-apply-info-desc" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">站点描述</label>
                <input id="config-site-friend-apply-info-desc"
                  type="text"
                  bind:value={siteConfigState.friendApplyInfo.desc}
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

        {:else if currentTab === "projects"}
          <!-- Projects Management Panel -->
          <div class="flex items-center justify-between mb-6">
            <div>
              <h1 class="text-2xl font-bold">🚀 精选项目管理 (Projects)</h1>
              <p class="text-xs text-[var(--on-surface-variant)] mt-1">管理前台 /projects/ 的卡片式精选项目，支持全字段编辑、上下排序与实时增删</p>
            </div>
            <div class="flex items-center gap-3">
              <a
                href="/projects/"
                target="_blank"
                class="px-4 py-2 rounded-full border border-[var(--outline-variant)]/40 hover:bg-[var(--surface-container)] text-xs font-semibold transition-all"
              >
                预览前台项目 ↗
              </a>
              <button
                type="button"
                onclick={saveProjectsSettings}
                class="px-6 py-2.5 rounded-full bg-primary text-on-primary text-xs font-semibold shadow hover:brightness-105 active:scale-98 transition-all flex items-center gap-1.5"
              >
                <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/></svg>
                <span>保存项目设置</span>
              </button>
            </div>
          </div>

          <div class="space-y-6">
            <div class="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm">
              <div class="flex items-center justify-between mb-2">
                <h2 class="text-base font-bold flex items-center gap-2">
                  <span>项目列表 ({siteConfigState.projects.length} 个)</span>
                </h2>
                <button
                  type="button"
                  onclick={addProjectItem}
                  class="px-4 py-1.5 rounded-lg bg-primary/10 text-primary text-xs font-semibold hover:bg-primary/20 transition-all flex items-center gap-1"
                >
                  + 新增项目
                </button>
              </div>
              <p class="text-xs text-[var(--on-surface-variant)] mb-4">前台采用美观的卡片网格布局（带分类筛选、徽章、技术栈标签与外链）。条目修改后点击保存即可生效。</p>

              {#if siteConfigState.projects && siteConfigState.projects.length > 0}
                <div class="space-y-4">
                  {#each siteConfigState.projects as item, idx}
                    <div role="group"
                      draggable="true"
                      ondragstart={() => (draggedProjectIndex = idx)}
                      ondragover={(e) => { e.preventDefault(); }}
                      ondrop={() => handleProjectDrop(idx)}
                      class="p-5 rounded-2xl bg-[var(--surface-container-low)] border border-[var(--outline-variant)]/20 space-y-3 transition-shadow {draggedProjectIndex === idx ? 'opacity-50 border-primary' : ''}"
                    >
                      <div class="flex items-center justify-between gap-3 pb-2 border-b border-[var(--outline-variant)]/10">
                        <div class="flex items-center gap-2">
                          <span class="cursor-grab text-[var(--on-surface-variant)] hover:text-primary select-none text-xs font-mono" title="按住拖拽排序">⋮⋮</span>
                          <span class="w-6 h-6 rounded-full bg-primary/15 text-primary text-xs font-bold flex items-center justify-center">#{idx + 1}</span>
                          <span class="font-bold text-sm text-[var(--on-surface)]">{item.title || "未命名项目"}</span>
                          {#if item.pinned}<span class="text-[10px] px-2 py-0.5 rounded-full bg-primary/15 text-primary font-semibold flex items-center gap-1">📌 置顶</span>{/if}
                          {#if item.featured}<span class="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-600 font-semibold flex items-center gap-1">⭐ 精选</span>{/if}
                          {#if item.enable === false}<span class="text-[10px] px-2 py-0.5 rounded-full bg-error/15 text-error font-semibold">已禁用</span>{/if}
                        </div>
                        <div class="flex items-center gap-1">
                          <button
                            type="button"
                            onclick={() => moveProjectItem(idx, "up")}
                            disabled={idx === 0}
                            class="p-1.5 text-[var(--on-surface-variant)] hover:bg-[var(--surface-container)] rounded-lg transition-colors disabled:opacity-30"
                            title="上移"
                          >
                            <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 15l7-7 7 7"/></svg>
                          </button>
                          <button
                            type="button"
                            onclick={() => moveProjectItem(idx, "down")}
                            disabled={idx === siteConfigState.projects.length - 1}
                            class="p-1.5 text-[var(--on-surface-variant)] hover:bg-[var(--surface-container)] rounded-lg transition-colors disabled:opacity-30"
                            title="下移"
                          >
                            <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"/></svg>
                          </button>
                          <button
                            type="button"
                            onclick={() => removeProjectItem(idx)}
                            class="p-1.5 text-error hover:bg-error/10 rounded-lg transition-colors"
                            title="删除项目"
                          >
                            <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
                          </button>
                        </div>
                      </div>

                      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                        <div>
                          <label for="config-project-key-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">项目唯一标识 (Key)</label>
                          <input id="config-project-key-{idx}"
                            type="text"
                            bind:value={item.key}
                            placeholder="如 shirine"
                            class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] font-mono outline-none"
                          />
                        </div>
                        <div>
                          <label for="config-project-title-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">项目名称 (Title)</label>
                          <input id="config-project-title-{idx}"
                            type="text"
                            bind:value={item.title}
                            placeholder="项目名"
                            class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] font-bold outline-none"
                          />
                        </div>
                        <div>
                          <label for="config-project-category-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">所属分类 (Category)</label>
                          <input id="config-project-category-{idx}"
                            type="text"
                            list="project-categories-list"
                            bind:value={item.category}
                            placeholder="如 theme / android / web"
                            class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none"
                          />
                          <datalist id="project-categories-list">
                            {#each distinctProjectCategories as cat}
                              <option value={cat}>{cat}</option>
                            {/each}
                          </datalist>
                          {#if distinctProjectCategories.length > 0}
                            <div class="flex flex-wrap gap-1 mt-1.5">
                              {#each distinctProjectCategories as cat}
                                <button
                                  type="button"
                                  onclick={() => (item.category = cat)}
                                  class="text-[9px] px-2 py-0.5 rounded-md transition-colors {item.category === cat ? 'bg-primary text-on-primary font-bold' : 'bg-[var(--surface-container-high)] text-[var(--on-surface-variant)] hover:bg-primary/20 hover:text-primary'}"
                                >
                                  {cat}
                                </button>
                              {/each}
                            </div>
                          {/if}
                        </div>
                        <div>
                          <label for="config-project-phase-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">研发阶段 (Phase)</label>
                          <select id="config-project-phase-{idx}"
                            bind:value={item.phase}
                            class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none"
                          >
                            <option value="building">建设中 (building)</option>
                            <option value="shipped">已发布 (shipped)</option>
                            <option value="planning">规划中 (planning)</option>
                            <option value="archived">已归档 (archived)</option>
                          </select>
                        </div>
                      </div>

                      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                        <div>
                          <label for="config-project-cover-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">封面图片 URL (Cover)</label>
                          <input id="config-project-cover-{idx}"
                            type="text"
                            bind:value={item.cover}
                            placeholder="/assets/projects/..."
                            class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none"
                          />
                        </div>
                        <div>
                          <label for="config-project-website-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">项目官网/访问链接 (Website)</label>
                          <input id="config-project-website-{idx}"
                            type="text"
                            bind:value={item.website}
                            placeholder="https://..."
                            class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none font-mono"
                          />
                        </div>
                        <div>
                          <label for="config-project-repository-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">开源仓库或链接 (Repository)</label>
                          <input id="config-project-repository-{idx}"
                            type="text"
                            bind:value={item.repository}
                            placeholder="https://github.com/..."
                            class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none font-mono"
                          />
                        </div>
                        <div>
                          <label for="config-project-icon-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">图标 (Iconify)</label>
                          <input id="config-project-icon-{idx}"
                            type="text"
                            bind:value={item.icon}
                            placeholder="material-symbols:deployed-code-outline-rounded"
                            class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none font-mono"
                          />
                        </div>
                      </div>

                      <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                        <div class="sm:col-span-2">
                          <label for="config-project-technologies-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">技术栈标签 (Technologies，以英文逗号分隔)</label>
                          <input id="config-project-technologies-{idx}"
                            type="text"
                            value={Array.isArray(item.technologies) ? item.technologies.join(", ") : (item.technologies || "")}
                            oninput={(e) => {
                              item.technologies = (e.target as HTMLInputElement).value
                                .split(/[,，]/)
                                .map((s) => s.trim())
                                .filter(Boolean);
                            }}
                            placeholder="TypeScript, Astro, Svelte, Tailwind CSS"
                            class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none"
                          />
                        </div>
                        <div>
                          <label for="config-project-year-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">年份 (Year)</label>
                          <input id="config-project-year-{idx}"
                            type="text"
                            bind:value={item.year}
                            placeholder="2026"
                            class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none"
                          />
                        </div>
                      </div>

                      <div class="grid grid-cols-1 gap-3 text-xs">
                        <div>
                          <label for="config-project-summary-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">项目描述 (Summary)</label>
                          <input id="config-project-summary-{idx}"
                            type="text"
                            bind:value={item.summary}
                            placeholder="项目一句话介绍与亮点..."
                            class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none"
                          />
                        </div>
                      </div>

                      <div class="flex items-center gap-6 pt-1 text-xs">
                        <label class="flex items-center gap-2 cursor-pointer font-medium">
                          <input type="checkbox" bind:checked={item.pinned} class="w-4 h-4 text-primary rounded" />
                          <span>📌 置顶排序 (Pinned)</span>
                        </label>
                        <label class="flex items-center gap-2 cursor-pointer font-medium">
                          <input type="checkbox" bind:checked={item.featured} class="w-4 h-4 text-amber-500 rounded" />
                          <span>⭐ 设为精选 (Featured)</span>
                        </label>
                        <label class="flex items-center gap-2 cursor-pointer font-medium">
                          <input
                            type="checkbox"
                            checked={item.enable !== false}
                            onchange={(e) => { item.enable = (e.target as HTMLInputElement).checked; }}
                            class="w-4 h-4 text-primary rounded"
                          />
                          <span>在前台展示此项目</span>
                        </label>
                      </div>
                    </div>
                  {/each}
                </div>
              {:else}
                <p class="text-xs text-[var(--on-surface-variant)] italic py-2">暂无项目条目，请点击右上角「+ 新增项目」</p>
              {/if}
            </div>

            <button
              type="button"
              onclick={saveProjectsSettings}
              class="px-8 py-3 rounded-full bg-primary text-on-primary font-bold text-sm shadow-md hover:brightness-105 active:scale-98 transition-all flex items-center gap-2"
            >
              <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/></svg>
              <span>保存项目设置</span>
            </button>
          </div>

        {:else if currentTab === "devices"}
          <!-- Devices Management Panel -->
          <div class="flex items-center justify-between mb-6">
            <div>
              <h1 class="text-2xl font-bold">💻 我的设备管理 (Devices)</h1>
              <p class="text-xs text-[var(--on-surface-variant)] mt-1">管理前台 /devices/ 的工作台数字设备，支持规格参数、状态与实时增删排序</p>
            </div>
            <div class="flex items-center gap-3">
              <a
                href="/devices/"
                target="_blank"
                class="px-4 py-2 rounded-full border border-[var(--outline-variant)]/40 hover:bg-[var(--surface-container)] text-xs font-semibold transition-all"
              >
                预览前台设备 ↗
              </a>
              <button
                type="button"
                onclick={saveDevicesSettings}
                class="px-6 py-2.5 rounded-full bg-primary text-on-primary text-xs font-semibold shadow hover:brightness-105 active:scale-98 transition-all flex items-center gap-1.5"
              >
                <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/></svg>
                <span>保存设备设置</span>
              </button>
            </div>
          </div>

          <div class="space-y-6">
            <div class="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm">
              <div class="flex items-center justify-between mb-2">
                <h2 class="text-base font-bold flex items-center gap-2">
                  <span>设备列表 ({siteConfigState.devices.length} 台)</span>
                </h2>
                <button
                  type="button"
                  onclick={addDeviceItem}
                  class="px-4 py-1.5 rounded-lg bg-primary/10 text-primary text-xs font-semibold hover:bg-primary/20 transition-all flex items-center gap-1"
                >
                  + 新增设备
                </button>
              </div>
              <p class="text-xs text-[var(--on-surface-variant)] mb-4">前台采用卡片网格布局，清晰分类呈现桌面工作台、移动设备、音频设备及外设参数。</p>

              {#if siteConfigState.devices && siteConfigState.devices.length > 0}
                <div class="space-y-4">
                  {#each siteConfigState.devices as item, idx}
                    <div role="group"
                      draggable="true"
                      ondragstart={() => (draggedDeviceIndex = idx)}
                      ondragover={(e) => { e.preventDefault(); }}
                      ondrop={() => handleDeviceDrop(idx)}
                      class="p-5 rounded-2xl bg-[var(--surface-container-low)] border border-[var(--outline-variant)]/20 space-y-3 transition-shadow {draggedDeviceIndex === idx ? 'opacity-50 border-primary' : ''}"
                    >
                      <div class="flex items-center justify-between gap-3 pb-2 border-b border-[var(--outline-variant)]/10">
                        <div class="flex items-center gap-2">
                          <span class="cursor-grab text-[var(--on-surface-variant)] hover:text-primary select-none text-xs font-mono" title="按住拖拽排序">⋮⋮</span>
                          <span class="w-6 h-6 rounded-full bg-primary/15 text-primary text-xs font-bold flex items-center justify-center">#{idx + 1}</span>
                          <span class="font-bold text-sm text-[var(--on-surface)]">{item.name || "未命名设备"}</span>
                          {#if item.brand}<span class="text-xs text-[var(--on-surface-variant)]">({item.brand})</span>{/if}
                          {#if item.featured}<span class="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-600 font-semibold">精选</span>{/if}
                          {#if item.enable === false}<span class="text-[10px] px-2 py-0.5 rounded-full bg-error/15 text-error font-semibold">已禁用</span>{/if}
                        </div>
                        <div class="flex items-center gap-1">
                          <button
                            type="button"
                            onclick={() => moveDeviceItem(idx, "up")}
                            disabled={idx === 0}
                            class="p-1.5 text-[var(--on-surface-variant)] hover:bg-[var(--surface-container)] rounded-lg transition-colors disabled:opacity-30"
                            title="上移"
                          >
                            <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 15l7-7 7 7"/></svg>
                          </button>
                          <button
                            type="button"
                            onclick={() => moveDeviceItem(idx, "down")}
                            disabled={idx === siteConfigState.devices.length - 1}
                            class="p-1.5 text-[var(--on-surface-variant)] hover:bg-[var(--surface-container)] rounded-lg transition-colors disabled:opacity-30"
                            title="下移"
                          >
                            <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"/></svg>
                          </button>
                          <button
                            type="button"
                            onclick={() => removeDeviceItem(idx)}
                            class="p-1.5 text-error hover:bg-error/10 rounded-lg transition-colors"
                            title="删除设备"
                          >
                            <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
                          </button>
                        </div>
                      </div>

                      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                        <div>
                          <label for="config-device-id-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">设备标识 (ID)</label>
                          <input id="config-device-id-{idx}"
                            type="text"
                            bind:value={item.id}
                            placeholder="如 macbook-pro"
                            class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] font-mono outline-none"
                          />
                        </div>
                        <div>
                          <label for="config-device-name-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">设备名称 (Name)</label>
                          <input id="config-device-name-{idx}"
                            type="text"
                            bind:value={item.name}
                            placeholder="MacBook Pro 16寸"
                            class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] font-bold outline-none"
                          />
                        </div>
                        <div>
                          <label for="config-device-brand-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">品牌 (Brand)</label>
                          <input id="config-device-brand-{idx}"
                            type="text"
                            bind:value={item.brand}
                            placeholder="如 Apple / Sony"
                            class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none"
                          />
                        </div>
                        <div>
                          <label for="config-device-category-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">类别 (Category)</label>
                          <input id="config-device-category-{idx}"
                            type="text"
                            list="device-categories-list"
                            bind:value={item.category}
                            placeholder="如 desk / mobile / audio / peripheral"
                            class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none"
                          />
                          <datalist id="device-categories-list">
                            {#each distinctDeviceCategories as cat}
                              <option value={cat}>{cat}</option>
                            {/each}
                          </datalist>
                          {#if distinctDeviceCategories.length > 0}
                            <div class="flex flex-wrap gap-1 mt-1.5">
                              {#each distinctDeviceCategories as cat}
                                <button
                                  type="button"
                                  onclick={() => (item.category = cat)}
                                  class="text-[9px] px-2 py-0.5 rounded-md transition-colors {item.category === cat ? 'bg-primary text-on-primary font-bold' : 'bg-[var(--surface-container-high)] text-[var(--on-surface-variant)] hover:bg-primary/20 hover:text-primary'}"
                                >
                                  {cat}
                                </button>
                              {/each}
                            </div>
                          {/if}
                        </div>
                      </div>

                      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                        <div>
                          <label for="config-device-status-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">使用状态 (Status)</label>
                          <select id="config-device-status-{idx}"
                            bind:value={item.status}
                            class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none"
                          >
                            <option value="active">主力在用 (active)</option>
                            <option value="backup">备用闲置 (backup)</option>
                            <option value="wishlist">心愿清单 (wishlist)</option>
                            <option value="retired">已退役 (retired)</option>
                          </select>
                        </div>
                        <div>
                          <label for="config-device-specs-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">配置参数 (Specs)</label>
                          <input id="config-device-specs-{idx}"
                            type="text"
                            bind:value={item.specs}
                            placeholder="如 M3 Max / 64GB / 2TB"
                            class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none"
                          />
                        </div>
                        <div>
                          <label for="config-device-icon-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">图标 (Iconify)</label>
                          <input id="config-device-icon-{idx}"
                            type="text"
                            bind:value={item.icon}
                            placeholder="material-symbols:laptop-mac-rounded"
                            class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none font-mono"
                          />
                        </div>
                        <div>
                          <label for="config-device-year-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">购置年份 (Year)</label>
                          <input id="config-device-year-{idx}"
                            type="text"
                            bind:value={item.year}
                            placeholder="2024"
                            class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none"
                          />
                        </div>
                      </div>

                      <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                        <div>
                          <label for="config-device-image-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">设备封面图片 URL (Image, 可选)</label>
                          <input id="config-device-image-{idx}"
                            type="text"
                            bind:value={item.image}
                            placeholder="/assets/devices/..."
                            class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none"
                          />
                        </div>
                        <div>
                          <label for="config-device-description-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">使用感受与体验 (Description)</label>
                          <input id="config-device-description-{idx}"
                            type="text"
                            bind:value={item.description}
                            placeholder="日常使用体验与评价..."
                            class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none"
                          />
                        </div>
                        <div>
                          <label for="config-device-link-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">外链或购买地址 (Link, 可选)</label>
                          <input id="config-device-link-{idx}"
                            type="text"
                            bind:value={item.link}
                            placeholder="https://..."
                            class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none font-mono"
                          />
                        </div>
                      </div>

                      <div class="flex items-center gap-6 pt-1 text-xs">
                        <label class="flex items-center gap-2 cursor-pointer font-medium">
                          <input type="checkbox" bind:checked={item.featured} class="w-4 h-4 text-primary rounded" />
                          <span>设为主力精选</span>
                        </label>
                        <label class="flex items-center gap-2 cursor-pointer font-medium">
                          <input
                            type="checkbox"
                            checked={item.enable !== false}
                            onchange={(e) => { item.enable = (e.target as HTMLInputElement).checked; }}
                            class="w-4 h-4 text-primary rounded"
                          />
                          <span>在前台展示此设备</span>
                        </label>
                      </div>
                    </div>
                  {/each}
                </div>
              {:else}
                <p class="text-xs text-[var(--on-surface-variant)] italic py-2">暂无设备条目，请点击右上角「+ 新增设备」</p>
              {/if}
            </div>

            <button
              type="button"
              onclick={saveDevicesSettings}
              class="px-8 py-3 rounded-full bg-primary text-on-primary font-bold text-sm shadow-md hover:brightness-105 active:scale-98 transition-all flex items-center gap-2"
            >
              <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/></svg>
              <span>保存设备设置</span>
            </button>
          </div>

        {:else if currentTab === "skills"}
          <!-- Skills Management Panel -->
          <div class="flex items-center justify-between mb-6">
            <div>
              <h1 class="text-2xl font-bold">🛠️ 技能清单管理 (Skills)</h1>
              <p class="text-xs text-[var(--on-surface-variant)] mt-1">管理前台 /skills/ 的技术栈清单，支持分类熟练度、图标与实时增删排序</p>
            </div>
            <div class="flex items-center gap-3">
              <a
                href="/skills/"
                target="_blank"
                class="px-4 py-2 rounded-full border border-[var(--outline-variant)]/40 hover:bg-[var(--surface-container)] text-xs font-semibold transition-all"
              >
                预览前台技能 ↗
              </a>
              <button
                type="button"
                onclick={saveSkillsSettings}
                class="px-6 py-2.5 rounded-full bg-primary text-on-primary text-xs font-semibold shadow hover:brightness-105 active:scale-98 transition-all flex items-center gap-1.5"
              >
                <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/></svg>
                <span>保存技能设置</span>
              </button>
            </div>
          </div>

          <div class="space-y-6">
            <div class="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm">
              <div class="flex items-center justify-between mb-2">
                <h2 class="text-base font-bold flex items-center gap-2">
                  <span>技能列表 ({siteConfigState.skills.length} 项)</span>
                </h2>
                <button
                  type="button"
                  onclick={addSkillItem}
                  class="px-4 py-1.5 rounded-lg bg-primary/10 text-primary text-xs font-semibold hover:bg-primary/20 transition-all flex items-center gap-1"
                >
                  + 新增技能
                </button>
              </div>
              <p class="text-xs text-[var(--on-surface-variant)] mb-4">前台采用卡片网格布局，带技术分类与熟练度色块标识。</p>

              {#if siteConfigState.skills && siteConfigState.skills.length > 0}
                <div class="space-y-3">
                  {#each siteConfigState.skills as item, idx}
                    <div role="group"
                      draggable="true"
                      ondragstart={() => (draggedSkillIndex = idx)}
                      ondragover={(e) => { e.preventDefault(); }}
                      ondrop={() => handleSkillDrop(idx)}
                      class="p-4 rounded-2xl bg-[var(--surface-container-low)] border border-[var(--outline-variant)]/20 space-y-2 transition-shadow {draggedSkillIndex === idx ? 'opacity-50 border-primary' : ''}"
                    >
                      <div class="flex items-center justify-between gap-3 pb-2 border-b border-[var(--outline-variant)]/10">
                        <div class="flex items-center gap-2">
                          <span class="cursor-grab text-[var(--on-surface-variant)] hover:text-primary select-none text-xs font-mono" title="按住拖拽排序">⋮⋮</span>
                          <span class="w-6 h-6 rounded-full bg-primary/15 text-primary text-xs font-bold flex items-center justify-center">#{idx + 1}</span>
                          <span class="font-bold text-sm text-[var(--on-surface)]">{item.name || "未命名技能"}</span>
                          {#if item.level}<span class="text-[10px] px-2 py-0.5 rounded-full bg-primary/15 text-primary font-semibold">{item.level}</span>{/if}
                          {#if item.enable === false}<span class="text-[10px] px-2 py-0.5 rounded-full bg-error/15 text-error font-semibold">已禁用</span>{/if}
                        </div>
                        <div class="flex items-center gap-1">
                          <button
                            type="button"
                            onclick={() => moveSkillItem(idx, "up")}
                            disabled={idx === 0}
                            class="p-1.5 text-[var(--on-surface-variant)] hover:bg-[var(--surface-container)] rounded-lg transition-colors disabled:opacity-30"
                            title="上移"
                          >
                            <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 15l7-7 7 7"/></svg>
                          </button>
                          <button
                            type="button"
                            onclick={() => moveSkillItem(idx, "down")}
                            disabled={idx === siteConfigState.skills.length - 1}
                            class="p-1.5 text-[var(--on-surface-variant)] hover:bg-[var(--surface-container)] rounded-lg transition-colors disabled:opacity-30"
                            title="下移"
                          >
                            <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"/></svg>
                          </button>
                          <button
                            type="button"
                            onclick={() => removeSkillItem(idx)}
                            class="p-1.5 text-error hover:bg-error/10 rounded-lg transition-colors"
                            title="删除技能"
                          >
                            <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
                          </button>
                        </div>
                      </div>

                      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                        <div>
                          <label for="config-skill-name-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">技能名称 (Name)</label>
                          <input id="config-skill-name-{idx}"
                            type="text"
                            bind:value={item.name}
                            placeholder="如 TypeScript"
                            class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] font-bold outline-none"
                          />
                        </div>
                        <div>
                          <label for="config-skill-category-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">所属技术类别 (Category)</label>
                          <input id="config-skill-category-{idx}"
                            type="text"
                            list="skill-categories-list"
                            bind:value={item.category}
                            placeholder="如 frontend / backend / tooling / design"
                            class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none"
                          />
                          <datalist id="skill-categories-list">
                            {#each distinctSkillCategories as cat}
                              <option value={cat}>{cat}</option>
                            {/each}
                          </datalist>
                          {#if distinctSkillCategories.length > 0}
                            <div class="flex flex-wrap gap-1 mt-1.5">
                              {#each distinctSkillCategories as cat}
                                <button
                                  type="button"
                                  onclick={() => (item.category = cat)}
                                  class="text-[9px] px-2 py-0.5 rounded-md transition-colors {item.category === cat ? 'bg-primary text-on-primary font-bold' : 'bg-[var(--surface-container-high)] text-[var(--on-surface-variant)] hover:bg-primary/20 hover:text-primary'}"
                                >
                                  {cat}
                                </button>
                              {/each}
                            </div>
                          {/if}
                        </div>
                        <div>
                          <label for="config-skill-level-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">熟练程度 (Level)</label>
                          <select id="config-skill-level-{idx}"
                            bind:value={item.level}
                            class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none font-medium"
                          >
                            <option value="expert">精通 (expert)</option>
                            <option value="advanced">熟练 (advanced)</option>
                            <option value="intermediate">掌握 (intermediate)</option>
                            <option value="beginner">入门 (beginner)</option>
                          </select>
                        </div>
                        <div>
                          <label for="config-skill-icon-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">图标 (Iconify)</label>
                          <input id="config-skill-icon-{idx}"
                            type="text"
                            bind:value={item.icon}
                            placeholder="simple-icons:typescript"
                            class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none font-mono"
                          />
                        </div>
                      </div>

                      <div class="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs pt-1">
                        <div class="sm:col-span-3">
                          <label for="config-skill-description-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">技能描述 (Description)</label>
                          <input id="config-skill-description-{idx}"
                            type="text"
                            bind:value={item.description}
                            placeholder="简短描述应用场景与经验..."
                            class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none"
                          />
                        </div>
                        <div class="flex items-end pb-1.5">
                          <label class="flex items-center gap-2 cursor-pointer font-medium">
                            <input
                              type="checkbox"
                              checked={item.enable !== false}
                              onchange={(e) => { item.enable = (e.target as HTMLInputElement).checked; }}
                              class="w-4 h-4 text-primary rounded"
                            />
                            <span>在前台展示此项</span>
                          </label>
                        </div>
                      </div>
                    </div>
                  {/each}
                </div>
              {:else}
                <p class="text-xs text-[var(--on-surface-variant)] italic py-2">暂无技能条目，请点击右上角「+ 新增技能」</p>
              {/if}
            </div>

            <button
              type="button"
              onclick={saveSkillsSettings}
              class="px-8 py-3 rounded-full bg-primary text-on-primary font-bold text-sm shadow-md hover:brightness-105 active:scale-98 transition-all flex items-center gap-2"
            >
              <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/></svg>
              <span>保存技能设置</span>
            </button>
          </div>

        {:else if currentTab === "compass"}
          <!-- Compass Settings Panel -->
          <div class="flex items-center justify-between mb-6">
            <div>
              <h1 class="text-2xl font-bold">🧭 站点罗盘导航 (Compass)</h1>
              <p class="text-xs text-[var(--on-surface-variant)] mt-1">管理前台 /compass/ 站点罗盘导航的分组与网址磁贴，支持实时增删改查</p>
            </div>
            <div class="flex items-center gap-3">
              <button
                type="button"
                onclick={resetCompassToDefault}
                class="px-4 py-2 rounded-full border border-[var(--outline-variant)]/40 hover:bg-[var(--surface-container)] text-xs font-semibold transition-all text-[var(--on-surface-variant)] hover:text-primary"
                title="恢复全套 4 个罗盘官方默认预设分组"
              >
                🔄 恢复默认预设
              </button>
              <a
                href="/compass/"
                target="_blank"
                class="px-4 py-2 rounded-full border border-[var(--outline-variant)]/40 hover:bg-[var(--surface-container)] text-xs font-semibold transition-all"
              >
                预览前台罗盘 ↗
              </a>
              <button
                type="button"
                onclick={saveCompassSettings}
                class="px-6 py-2.5 rounded-full bg-primary text-on-primary text-xs font-semibold shadow hover:brightness-105 active:scale-98 transition-all flex items-center gap-1.5"
              >
                <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/></svg>
                <span>保存罗盘设置</span>
              </button>
            </div>
          </div>

          <div class="space-y-6 max-w-4xl">
            <div class="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm">
              <div class="flex items-center justify-between mb-3">
                <h2 class="text-lg font-bold">罗盘分组与站点磁贴</h2>
                <button
                  type="button"
                  onclick={addCompassShelf}
                  class="px-3.5 py-1.5 rounded-lg bg-primary/10 text-primary text-xs font-semibold hover:bg-primary/20 transition-all flex items-center gap-1"
                >
                  + 新增导航分组
                </button>
              </div>

              {#if siteConfigState.compass && siteConfigState.compass.length > 0}
                <div class="space-y-4">
                  {#each siteConfigState.compass as shelf, shelfIdx}
                    <div role="group" ondragover={(e) => e.preventDefault()} ondrop={(e) => { e.preventDefault(); dropFeature("compass", shelfIdx); }}
                      class="p-4 rounded-2xl bg-[var(--surface-container-low)] border border-[var(--outline-variant)]/20 space-y-3" style:opacity={draggedCompassIndex === shelfIdx ? .5 : 1}>
                      <button type="button" draggable="true" ondragstart={(e) => { draggedCompassIndex = shelfIdx; e.dataTransfer?.setData("text/plain", String(shelfIdx)); }}
                        ondragend={() => draggedCompassIndex = null} title="按住拖拽排序" aria-label="按住拖拽排序"
                        class="min-w-11 min-h-11 cursor-grab text-[var(--on-surface-variant)] rounded-lg hover:bg-primary/10">⠿</button>
                      <div class="flex items-center justify-between gap-3 pb-2 border-b border-[var(--outline-variant)]/10">
                        <div class="grid grid-cols-1 sm:grid-cols-3 gap-2 flex-1">
                          <div>
                            <label for="config-shelf-name-{shelfIdx}" class="text-[10px] text-[var(--on-surface-variant)] block">分组名称</label>
                            <input id="config-shelf-name-{shelfIdx}"
                              type="text"
                              bind:value={shelf.name}
                              placeholder="如 Development"
                              class="w-full px-3 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] text-xs font-bold outline-none"
                            />
                          </div>
                          <div>
                            <label for="config-shelf-key-{shelfIdx}" class="text-[10px] text-[var(--on-surface-variant)] block">分组唯一 Key</label>
                            <input id="config-shelf-key-{shelfIdx}"
                              type="text"
                              bind:value={shelf.key}
                              placeholder="如 dev"
                              class="w-full px-3 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] text-xs font-mono outline-none"
                            />
                          </div>
                          <div>
                            <label for="config-shelf-blurb-{shelfIdx}" class="text-[10px] text-[var(--on-surface-variant)] block">分组描述 (Blurb)</label>
                            <input id="config-shelf-blurb-{shelfIdx}"
                              type="text"
                              bind:value={shelf.blurb}
                              placeholder="分组副说明"
                              class="w-full px-3 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] text-xs outline-none"
                            />
                          </div>
                        </div>
                        <div class="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onclick={() => moveCompassShelf(shelfIdx, "up")}
                            disabled={shelfIdx === 0}
                            class="p-1.5 text-[var(--on-surface-variant)] hover:bg-[var(--surface-container)] rounded-lg transition-colors disabled:opacity-30"
                            title="上移分组"
                          >
                            <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 15l7-7 7 7"/></svg>
                          </button>
                          <button
                            type="button"
                            onclick={() => moveCompassShelf(shelfIdx, "down")}
                            disabled={shelfIdx === siteConfigState.compass.length - 1}
                            class="p-1.5 text-[var(--on-surface-variant)] hover:bg-[var(--surface-container)] rounded-lg transition-colors disabled:opacity-30"
                            title="下移分组"
                          >
                            <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"/></svg>
                          </button>
                          <button
                            type="button"
                            onclick={() => addCompassEntry(shelfIdx)}
                            class="px-2.5 py-1.5 rounded-lg bg-primary text-on-primary text-xs font-medium hover:brightness-105 transition-all"
                            title="添加一条站点"
                          >
                            + 添站
                          </button>
                          <button
                            type="button"
                            onclick={() => removeCompassShelf(shelfIdx)}
                            class="p-1.5 text-error hover:bg-error/10 rounded-lg transition-colors"
                            title="删除整个分组"
                          >
                            <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
                          </button>
                        </div>
                      </div>

                      <!-- Entries -->
                      {#if shelf.entries && shelf.entries.length > 0}
                        <div class="space-y-2">
                          {#each shelf.entries as entry, entryIdx}
                            <div class="flex flex-wrap sm:flex-nowrap items-center gap-2 p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--outline-variant)]/20 text-xs">
                              <div class="w-full sm:w-1/4">
                                <label for="config-entry-label-{shelfIdx}-{entryIdx}" class="text-[9px] text-[var(--on-surface-variant)] block">网站名称</label>
                                <input id="config-entry-label-{shelfIdx}-{entryIdx}"
                                  type="text"
                                  bind:value={entry.label}
                                  placeholder="GitHub"
                                  class="w-full px-2.5 py-1 rounded-md border border-[var(--outline-variant)]/20 bg-[var(--surface-container-low)] outline-none"
                                />
                              </div>
                              <div class="w-full sm:w-1/3">
                                <label for="config-entry-href-{shelfIdx}-{entryIdx}" class="text-[9px] text-[var(--on-surface-variant)] block">网址 URL</label>
                                <input id="config-entry-href-{shelfIdx}-{entryIdx}"
                                  type="text"
                                  bind:value={entry.href}
                                  placeholder="https://..."
                                  class="w-full px-2.5 py-1 rounded-md border border-[var(--outline-variant)]/20 bg-[var(--surface-container-low)] outline-none font-mono"
                                />
                              </div>
                              <div class="w-full sm:w-1/4">
                                <label for="config-entry-note-{shelfIdx}-{entryIdx}" class="text-[9px] text-[var(--on-surface-variant)] block">简短说明</label>
                                <input id="config-entry-note-{shelfIdx}-{entryIdx}"
                                  type="text"
                                  bind:value={entry.note}
                                  placeholder="代码托管与开源协作"
                                  class="w-full px-2.5 py-1 rounded-md border border-[var(--outline-variant)]/20 bg-[var(--surface-container-low)] outline-none"
                                />
                              </div>
                              <div class="w-full sm:w-1/6">
                                <label for="config-entry-icon-{shelfIdx}-{entryIdx}" class="text-[9px] text-[var(--on-surface-variant)] block">图标 (Iconify)</label>
                                <input id="config-entry-icon-{shelfIdx}-{entryIdx}"
                                  type="text"
                                  bind:value={entry.icon}
                                  placeholder="fa6-brands:github"
                                  class="w-full px-2.5 py-1 rounded-md border border-[var(--outline-variant)]/20 bg-[var(--surface-container-low)] outline-none font-mono"
                                />
                              </div>
                              <div class="flex items-center gap-0.5 mt-3 shrink-0">
                                <button
                                  type="button"
                                  onclick={() => moveCompassEntry(shelfIdx, entryIdx, "up")}
                                  disabled={entryIdx === 0}
                                  class="p-1 text-[var(--on-surface-variant)] hover:bg-[var(--surface-container)] rounded-md transition-colors disabled:opacity-30"
                                  title="上移站点"
                                >
                                  <svg class="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 15l7-7 7 7"/></svg>
                                </button>
                                <button
                                  type="button"
                                  onclick={() => moveCompassEntry(shelfIdx, entryIdx, "down")}
                                  disabled={entryIdx === shelf.entries.length - 1}
                                  class="p-1 text-[var(--on-surface-variant)] hover:bg-[var(--surface-container)] rounded-md transition-colors disabled:opacity-30"
                                  title="下移站点"
                                >
                                  <svg class="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"/></svg>
                                </button>
                                <button
                                  type="button"
                                  onclick={() => removeCompassEntry(shelfIdx, entryIdx)}
                                  class="p-1 text-error hover:bg-error/10 rounded-md transition-colors"
                                  title="删除此站点"
                                >
                                  <svg class="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/></svg>
                                </button>
                              </div>
                            </div>
                          {/each}
                        </div>
                      {:else}
                        <p class="text-xs text-[var(--on-surface-variant)] italic">该分组下暂无站点磁贴，请点击右上角「+ 添站」添加</p>
                      {/if}
                    </div>
                  {/each}
                </div>
              {:else}
                <p class="text-xs text-[var(--on-surface-variant)] italic py-2">暂无罗盘分组，请点击右上角「+ 新增导航分组」</p>
              {/if}
            </div>

            <button
              type="button"
              onclick={saveCompassSettings}
              class="px-8 py-3 rounded-full bg-primary text-on-primary font-bold text-sm shadow-md hover:brightness-105 active:scale-98 transition-all flex items-center gap-2"
            >
              <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/></svg>
              <span>保存罗盘设置</span>
            </button>
          </div>

        {:else if currentTab === "anime"}
          <!-- Anime Settings Panel -->
          <div class="flex items-center justify-between mb-6">
            <div>
              <h1 class="text-2xl font-bold">📺 番剧追番清单 (Anime)</h1>
              <p class="text-xs text-[var(--on-surface-variant)] mt-1">管理前台 /anime/ 番剧清单的追番状态、评分与播放进度，支持实时增删改查</p>
            </div>
            <div class="flex items-center gap-3">
              <button
                type="button"
                onclick={resetAnimeToDefault}
                class="px-4 py-2 rounded-full border border-[var(--outline-variant)]/40 hover:bg-[var(--surface-container)] text-xs font-semibold transition-all text-[var(--on-surface-variant)] hover:text-primary"
                title="恢复全套 5 部番剧官方默认预设条目"
              >
                🔄 恢复默认预设
              </button>
              <a
                href="/anime/"
                target="_blank"
                class="px-4 py-2 rounded-full border border-[var(--outline-variant)]/40 hover:bg-[var(--surface-container)] text-xs font-semibold transition-all"
              >
                预览前台番剧 ↗
              </a>
              <button
                type="button"
                onclick={saveAnimeSettings}
                class="px-6 py-2.5 rounded-full bg-primary text-on-primary text-xs font-semibold shadow hover:brightness-105 active:scale-98 transition-all flex items-center gap-1.5"
              >
                <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/></svg>
                <span>保存追番列表</span>
              </button>
            </div>
          </div>

          <div class="space-y-6 max-w-4xl">
            <div class="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm">
              <div class="flex items-center justify-between mb-3">
                <h2 class="text-lg font-bold">追番列表</h2>
                <button
                  type="button"
                  onclick={addAnimeItem}
                  class="px-3.5 py-1.5 rounded-lg bg-primary/10 text-primary text-xs font-semibold hover:bg-primary/20 transition-all flex items-center gap-1"
                >
                  + 新增追番条目
                </button>
              </div>

              {#if siteConfigState.anime && siteConfigState.anime.length > 0}
                <div class="space-y-3">
                  {#each siteConfigState.anime as item, idx}
                    <div role="group" ondragover={(e) => e.preventDefault()} ondrop={(e) => { e.preventDefault(); dropFeature("anime", idx); }}
                      class="p-4 rounded-2xl bg-[var(--surface-container-low)] border border-[var(--outline-variant)]/20 space-y-3" style:opacity={draggedAnimeIndex === idx ? .5 : 1}>
                      <button type="button" draggable="true" ondragstart={(e) => { draggedAnimeIndex = idx; e.dataTransfer?.setData("text/plain", String(idx)); }}
                        ondragend={() => draggedAnimeIndex = null} title="按住拖拽排序" aria-label="按住拖拽排序"
                        class="min-w-11 min-h-11 cursor-grab text-[var(--on-surface-variant)] rounded-lg hover:bg-primary/10">⠿</button>
                      <div class="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3">
                        <div class="flex items-center gap-3 flex-1">
                          <img
                            src={item.cover || "/assets/images/demo-avatar.webp"}
                            alt={item.title}
                            class="w-12 h-16 rounded-lg object-cover bg-[var(--surface-container)] shrink-0"
                          />
                          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 flex-1">
                            <div>
                              <label for="config-anime-title-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block">番剧名称</label>
                              <input id="config-anime-title-{idx}"
                                type="text"
                                bind:value={item.title}
                                placeholder="番剧中文/原名"
                                class="w-full px-2.5 py-1 rounded-md border border-[var(--outline-variant)]/30 bg-[var(--surface)] text-xs font-bold outline-none"
                              />
                            </div>
                            <div>
                              <label for="config-anime-status-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block">追番状态</label>
                              <select id="config-anime-status-{idx}"
                                bind:value={item.status}
                                class="w-full px-2.5 py-1 rounded-md border border-[var(--outline-variant)]/30 bg-[var(--surface)] text-xs outline-none"
                              >
                                <option value="watching">在看 (watching)</option>
                                <option value="completed">看过 (completed)</option>
                                <option value="planned">想看 (planned)</option>
                                <option value="onHold">搁置 (onHold)</option>
                                <option value="dropped">抛弃 (dropped)</option>
                              </select>
                            </div>
                            <div>
                              <label for="config-anime-rating-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block">个人评分 (0-10)</label>
                              <input id="config-anime-rating-{idx}"
                                type="number"
                                step="0.1"
                                min="0"
                                max="10"
                                bind:value={item.rating}
                                class="w-full px-2.5 py-1 rounded-md border border-[var(--outline-variant)]/30 bg-[var(--surface)] text-xs font-bold text-amber-500 outline-none"
                              />
                            </div>
                            <div>
                              <label for="config-anime-progress-watched-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block">进度 (已看 / 总集数)</label>
                              <div class="flex items-center gap-1">
                                <input id="config-anime-progress-watched-{idx}"
                                  type="number"
                                  bind:value={item.progress.watched}
                                  class="w-1/2 px-2 py-1 rounded-md border border-[var(--outline-variant)]/30 bg-[var(--surface)] text-xs outline-none text-center"
                                />
                                <span class="text-xs text-[var(--on-surface-variant)]">/</span>
                                <input aria-label="总集数"
                                  type="number"
                                  bind:value={item.progress.total}
                                  class="w-1/2 px-2 py-1 rounded-md border border-[var(--outline-variant)]/30 bg-[var(--surface)] text-xs outline-none text-center"
                                />
                              </div>
                            </div>
                          </div>
                        </div>
                        <div class="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onclick={() => moveAnimeItem(idx, "up")}
                            disabled={idx === 0}
                            class="p-1.5 text-[var(--on-surface-variant)] hover:bg-[var(--surface-container)] rounded-lg transition-colors disabled:opacity-30"
                            title="上移"
                          >
                            <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 15l7-7 7 7"/></svg>
                          </button>
                          <button
                            type="button"
                            onclick={() => moveAnimeItem(idx, "down")}
                            disabled={idx === siteConfigState.anime.length - 1}
                            class="p-1.5 text-[var(--on-surface-variant)] hover:bg-[var(--surface-container)] rounded-lg transition-colors disabled:opacity-30"
                            title="下移"
                          >
                            <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"/></svg>
                          </button>
                          <button
                            type="button"
                            onclick={() => removeAnimeItem(idx)}
                            class="p-1.5 text-error hover:bg-error/10 rounded-lg transition-colors"
                            title="删除此番剧条目"
                          >
                            <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
                          </button>
                        </div>
                      </div>

                      <div class="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 border-t border-[var(--outline-variant)]/10 text-xs">
                        <div>
                          <label for="config-anime-cover-{idx}" class="text-[9px] text-[var(--on-surface-variant)] block">封面图片 URL</label>
                          <input id="config-anime-cover-{idx}"
                            type="text"
                            bind:value={item.cover}
                            placeholder="/assets/anime/..."
                            class="w-full px-2.5 py-1 rounded-md border border-[var(--outline-variant)]/20 bg-[var(--surface)] outline-none"
                          />
                        </div>
                        <div>
                          <label for="config-anime-link-{idx}" class="text-[9px] text-[var(--on-surface-variant)] block">外链播放/Bangumi 地址</label>
                          <input id="config-anime-link-{idx}"
                            type="text"
                            bind:value={item.link}
                            placeholder="https://..."
                            class="w-full px-2.5 py-1 rounded-md border border-[var(--outline-variant)]/20 bg-[var(--surface)] outline-none font-mono"
                          />
                        </div>
                        <div>
                          <label for="config-anime-description-{idx}" class="text-[9px] text-[var(--on-surface-variant)] block">一句话短评/感想</label>
                          <input id="config-anime-description-{idx}"
                            type="text"
                            bind:value={item.description}
                            placeholder="番剧简评..."
                            class="w-full px-2.5 py-1 rounded-md border border-[var(--outline-variant)]/20 bg-[var(--surface)] outline-none"
                          />
                        </div>
                      </div>
                    </div>
                  {/each}
                </div>
              {:else}
                <p class="text-xs text-[var(--on-surface-variant)] italic py-2">暂无追番条目，请点击右上角「+ 新增追番条目」</p>
              {/if}
            </div>

            <button
              type="button"
              onclick={saveAnimeSettings}
              class="px-8 py-3 rounded-full bg-primary text-on-primary font-bold text-sm shadow-md hover:brightness-105 active:scale-98 transition-all flex items-center gap-2"
            >
              <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/></svg>
              <span>保存追番列表</span>
            </button>
          </div>

        {:else if currentTab === "settings"}
          <!-- Settings Panel -->
          <div class="mb-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h1 class="text-2xl font-bold">系统与全站配置</h1>
              <p class="text-xs text-[var(--on-surface-variant)] mt-1">配置每日签到积分规则、Cloudflare Turnstile 人机验证、看板娘及全站核心设定</p>
            </div>
            <button
              type="button"
              onclick={() => saveSettings()}
              aria-busy={isSavingAllSettings} disabled={isSavingAllSettings || !settingsReady}
              class="px-6 py-2.5 rounded-full bg-primary text-on-primary font-bold text-sm shadow-md hover:brightness-105 active:scale-98 transition-all flex items-center gap-2 shrink-0 self-start sm:self-auto disabled:opacity-50"
            >
              {#if isSavingAllSettings}
                <svg class="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"></path></svg>
                <span>保存中...</span>
              {:else}
                <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/></svg>
                <span>保存所有外观与系统设定</span>
              {/if}
            </button>
          </div>

          <div class="space-y-6 max-w-3xl">
            <section class="rounded-3xl bg-[var(--surface)] p-4 sm:p-6 border border-[var(--outline-variant)]/30 shadow-sm" aria-labelledby="cursor-settings-title">
              <h2 id="cursor-settings-title" class="text-lg font-bold mb-3">{assetLabels.cursor.title}</h2>
              <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div class="min-w-0 rounded-2xl p-3 sm:p-4 bg-[var(--surface-container-low)]">
                  {#if settingsReady}
                    <CursorEffects scope="site" title={copy.cursorSite} labels={assetLabels.cursor}
                      value={siteConfigState.cursorEffect} onchange={value => siteConfigState.cursorEffect = value} />
                    {#if cursorConflict}
                      <div data-cursor-conflict tabindex="-1" role="alert"
                        class="mt-3 rounded-xl bg-[var(--surface)] p-3 text-sm break-words">
                        <p>{copy.cursorConflict}</p>
                        <div class="mt-2 flex flex-wrap gap-2">
                          <button type="button" class="m3-state-layer min-h-11 rounded-xl px-3 py-2 text-primary text-left"
                            disabled={isSavingAllSettings} onclick={() => resolveCursorConflict(true)}>
                            {copy.cursorUseLatest}
                            <span class="block text-xs">{cursorConflict.enabled
                              ? assetLabels.cursor.styles[cursorConflict.style] + " · " + cursorConflict.intensity + "%"
                              : copy.cursorOff}</span>
                          </button>
                          <button type="button" class="m3-state-layer min-h-11 rounded-xl px-3 py-2 text-primary"
                            disabled={isSavingAllSettings} onclick={() => resolveCursorConflict(false)}>{copy.cursorKeepMine}</button>
                        </div>
                      </div>
                    {/if}
                  {:else}
                    <h3 class="font-semibold text-sm">{copy.cursorSite}</h3>
                    {#if settingsFailed}
                      <button type="button" data-retry-settings onclick={() => loadTabData("settings")}
                        class="m3-state-layer mt-2 min-h-11 text-sm font-semibold text-primary px-4 rounded-full bg-[var(--surface)]">
                        {getUserMenuText(adminLang).retry}
                      </button>
                    {:else}
                      <AdminProgress compact label={at.opening.section.replace("{section}", at.settings)}/>
                    {/if}
                  {/if}
                  <p class="text-xs text-[var(--on-surface-variant)] mt-3 leading-relaxed">{copy.cursorSiteHint}</p>
                </div>
                <div class="min-w-0 rounded-2xl p-3 sm:p-4 bg-[var(--surface-container-low)]">
                  <CursorEffects scope="admin" title={copy.cursorAdmin} labels={assetLabels.cursor}
                    value={adminCursor.current} support={adminCursor.support} onchange={adminCursor.set} />
                  <p class="text-xs text-[var(--on-surface-variant)] mt-3 leading-relaxed">{copy.cursorAdminHint}</p>
                </div>
              </div>
            </section>
            {#snippet accountSwitch(key: "registrationEnabled" | "turnstileEnable" | "commentTurnstileEnabled" | "recoveryTurnstileEnabled", label: string, hint?: string)}
              <label class="flex min-h-12 items-center justify-between gap-4 cursor-pointer">
                <span class="text-sm font-medium">{label}</span>
                <span class="relative inline-flex shrink-0">
                  <input type="checkbox" role="switch" id={"config-" + key} class="sr-only peer"
                    aria-describedby={hint} bind:checked={systemConfigState[key]} />
                  <span class="w-11 h-6 rounded-full bg-[var(--outline-variant)] peer-focus-visible:ring-2 peer-focus-visible:ring-primary peer-focus-visible:ring-offset-2 peer-checked:after:translate-x-5 after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:bg-white after:rounded-full after:size-5 after:transition-transform peer-checked:bg-primary"></span>
                </span>
              </label>
            {/snippet}

            <section class="p-4 sm:p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm" aria-labelledby="account-settings-title">
              <h2 class="text-lg font-bold mb-1" id="account-settings-title">{at.accountSettings}</h2>
              {@render accountSwitch("registrationEnabled", at.registrationEnabled, "registration-hint")}
              <p id="registration-hint" class="text-xs leading-relaxed text-[var(--on-surface-variant)]">{at.registrationHint}</p>

              <h3 class="text-base font-bold mt-5 pt-4 border-t border-[var(--outline-variant)]/40">Cloudflare {at.turnstile}</h3>
              {@render accountSwitch("turnstileEnable", at.verifyAccounts)}
              {@render accountSwitch("recoveryTurnstileEnabled", at.composer.verifyRecovery)}
              {@render accountSwitch("commentTurnstileEnabled", at.verifyComments, "verify-comments-hint")}
              <p id="verify-comments-hint" class="text-xs leading-relaxed text-[var(--on-surface-variant)] mb-4">{at.verifyCommentsHint}</p>
              {#if systemConfigState.turnstileEnable || systemConfigState.commentTurnstileEnabled || systemConfigState.recoveryTurnstileEnabled}
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label for="config-system-turnstile-site-key" class="text-xs font-semibold block mb-1.5">{at.siteKeyLabel} (Site Key)</label>
                    <input id="config-system-turnstile-site-key"
                      type="text"
                      bind:value={systemConfigState.turnstileSiteKey}
                      placeholder="0x4AAAAAA..."
                      class="w-full px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none"
                    />
                  </div>
                  <div>
                    <label for="config-system-turnstile-secret-key" class="text-xs font-semibold block mb-1.5">{at.secretKeyLabel} (Secret Key)</label>
                    <input id="config-system-turnstile-secret-key"
                      type="password"
                      bind:value={systemConfigState.turnstileSecretKey}
                      placeholder="0x4AAAAAA..."
                      class="w-full px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none"
                    />
                  </div>
                </div>
              {/if}
              <button type="button" id="save-account-settings" onclick={() => saveSettings("accounts")}
                aria-busy={isSavingAllSettings} disabled={isSavingAllSettings || !settingsReady}
                class="mt-2 min-h-11 px-5 py-2.5 rounded-full bg-primary text-on-primary text-sm font-bold hover:brightness-105 active:scale-98 transition-all disabled:opacity-50">
                {at.saveAccountSettings}
              </button>
            </section>

            {#await import("./account-settings")}
              {@render moduleStatus(at.accountSettings)}
            {:then { OAuthSettings, EmailSettings, SmsSettings, NotificationSettings }}
              <OAuthSettings />
              <EmailSettings lang={adminLang} />
              <NotificationSettings lang={adminLang} />
              <SmsSettings />
            {:catch}
              {@render moduleStatus(at.accountSettings, true)}
            {/await}
            <!-- Check-in Points Policy -->
            <div class="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm">
              <h2 class="text-lg font-bold mb-1 flex items-center gap-2">
                <span>🎁 每日签到与积分引擎规则</span>
              </h2>
              <p class="text-xs text-[var(--on-surface-variant)] mb-4">
                配置普通用户每日签到获取积分的计算模式。支持固定积分或在指定闭区间随机获取积分。
              </p>

              <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label for="config-system-checkin-mode" class="text-xs font-semibold block mb-1.5">签到积分发放模式</label>
                  <select id="config-system-checkin-mode"
                    bind:value={systemConfigState.checkinMode}
                    class="w-full px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none"
                  >
                    <option value="fixed">固定积分模式 (Fixed)</option>
                    <option value="random">随机区间模式 (Random Range [min, max])</option>
                  </select>
                </div>

                {#if systemConfigState.checkinMode === 'fixed'}
                  <div>
                    <label for="config-system-checkin-fixed-points" class="text-xs font-semibold block mb-1.5">每次签到发放固定积分</label>
                    <input id="config-system-checkin-fixed-points"
                      type="number"
                      bind:value={systemConfigState.checkinFixedPoints}
                      min="1"
                      class="w-full px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none"
                    />
                  </div>
                {:else}
                  <div class="grid grid-cols-2 gap-2">
                    <div>
                      <label for="config-system-checkin-random-min" class="text-xs font-semibold block mb-1.5">最小积分 (Min)</label>
                      <input id="config-system-checkin-random-min"
                        type="number"
                        bind:value={systemConfigState.checkinRandomMin}
                        min="1"
                        class="w-full px-3 py-2.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none"
                      />
                    </div>
                    <div>
                      <label for="config-system-checkin-random-max" class="text-xs font-semibold block mb-1.5">最大积分 (Max)</label>
                      <input id="config-system-checkin-random-max"
                        type="number"
                        bind:value={systemConfigState.checkinRandomMax}
                        min="1"
                        class="w-full px-3 py-2.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none"
                      />
                    </div>
                  </div>
                {/if}
              </div>
            </div>

            {#await import("./StorageSettings.svelte")}
              {@render moduleStatus(at.media)}
            {:then { default: StorageSettings }}
              <StorageSettings ondefaultchange={(id) => { mediaStorage = id; changeMediaStorage(); }} />
            {:catch}
              {@render moduleStatus(at.media, true)}
            {/await}
            <!-- Storage & Cloud Services Settings -->
            <div class="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm">
              <div class="flex items-center justify-between mb-1">
                <h2 class="text-lg font-bold flex items-center gap-2">
                  <span>☁️ 存储与服务配置</span>
                </h2>
                <button
                  type="button"
                  onclick={() => saveSettings("domain")}
                  aria-busy={isSavingAllSettings} disabled={isSavingAllSettings || !settingsReady}
                  class="px-3.5 py-1.5 rounded-xl bg-primary/10 hover:bg-primary/20 text-primary text-xs font-semibold flex items-center gap-1.5 transition-colors"
                >
                  <svg class="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/></svg>
                  <span>保存历史域名配置</span>
                </button>
              </div>
              <p class="text-xs text-[var(--on-surface-variant)] mb-4">
                兼容历史 R2 图片链接，前台资源统一通过受保护的站内地址访问。
              </p>

              <div>
                <label for="config-system-public-r2-url" class="text-xs font-semibold block mb-1.5">历史 R2 资源域名</label>
                <div class="flex items-center gap-2">
                  <input id="config-system-public-r2-url"
                    type="text"
                    bind:value={systemConfigState.publicR2Url}
                    placeholder="https://assets.yourdomain.com"
                    class="flex-1 px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none font-mono"
                  />
                  {#if systemConfigState.publicR2Url}
                    <button
                      type="button"
                      onclick={() => copyToClipboard(systemConfigState.publicR2Url)}
                      class="p-2.5 rounded-xl border border-[var(--outline-variant)]/30 hover:bg-[var(--surface-container)] text-[var(--on-surface-variant)] shrink-0"
                      title="复制域名"
                    >
                      📋
                    </button>
                  {/if}
                </div>
                <p class="text-[11px] text-[var(--on-surface-variant)] mt-1.5 leading-relaxed">
                  填写旧图片曾使用的域名（例如 <code>https://assets.yourdomain.com</code>），用于识别并转换已有链接。留空时使用部署时配置的历史域名；无需开启存储桶公共访问。
                </p>
                {#if !systemConfigState.publicR2Url && fallbackR2Url}
                  <p class="text-[11px] text-[var(--on-surface-variant)] opacity-75 mt-1 font-mono">
                    当前生效回退节点: {fallbackR2Url}
                  </p>
                {/if}
              </div>
            </div>

            <MascotSettings bind:this={mascotSettings} bind:settings={systemConfigState} saved={savedMascot}
              lang={adminLang} busy={!settingsReady || isSavingAllSettings} />

            <!-- AI Writing Assistant Settings -->
            <div id="ai-service" tabindex="-1" class="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm">
              <div class="flex items-center justify-between mb-1">
                <h2 class="text-lg font-bold flex items-center gap-2">
                  <span>{at.assistantSettings.title}</span>
                </h2>
                <button
                  type="button"
                  onclick={fetchAiModels}
                  disabled={aiFetchingModels || clearAiApiKey || !systemConfigState.aiEnabled || aiPaused}
                  class="px-3.5 py-1.5 rounded-xl bg-primary/10 hover:bg-primary/20 text-primary text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-50"
                >
                  {#if aiFetchingModels}
                    <svg class="w-3.5 h-3.5 animate-spin" fill="none" viewBox="0 0 24 24"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"></path></svg>
                    <span>{at.assistantSettings.loading}</span>
                  {:else}
                    <svg class="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"/></svg>
                    <span>{at.assistantSettings.getModels}</span>
                  {/if}
                </button>
              </div>
              <p class="text-xs text-[var(--on-surface-variant)] mb-4">
                {at.assistantSettings.hint}
              </p>
              <label class="flex items-center gap-2 mb-2 text-sm font-semibold">
                <input id="config-system-ai-enabled" type="checkbox" disabled={clearAiApiKey} bind:checked={systemConfigState.aiEnabled} />
                {at.assistantSettings.enabled}
              </label>
              <p class="text-xs text-[var(--on-surface-variant)] mb-4" role="status">
                {aiPaused && systemConfigState.aiEnabled ? at.assistantSettings.saveFirst : at.assistantSettings.pauseHint}
              </p>

              <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
                <div>
                  <label for="config-system-ai-api-url" class="text-xs font-semibold block mb-1.5">{at.assistantSettings.endpoint}</label>
                  <input id="config-system-ai-api-url"
                    type="text"
                    bind:value={systemConfigState.aiApiUrl}
                    oninput={() => { aiAvailableModels = []; }}
                    placeholder="https://api.openai.com/v1"
                    class="w-full px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none font-mono"
                  />
                </div>
                <div>
                  <label for="config-system-ai-api-key" class="text-xs font-semibold block mb-1.5">{at.assistantSettings.key}</label>
                  <input id="config-system-ai-api-key"
                    type="password"
                    bind:value={systemConfigState.aiApiKey}
                    oninput={() => { aiAvailableModels = []; }}
                    autocomplete="new-password" disabled={clearAiApiKey}
                    placeholder="sk-..."
                    class="w-full px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none font-mono"
                  />
                </div>
              </div>

              <label class="flex items-center gap-2 mb-4 text-xs">
                <input type="checkbox" bind:checked={clearAiApiKey} />
                {at.assistantSettings.clear}
              </label>
              <div>
                <label for="config-system-ai-model" class="text-xs font-semibold block mb-1.5">{at.assistantSettings.model}</label>
                <div class="flex items-center gap-2">
                  <input id="config-system-ai-model"
                    type="text"
                    bind:value={systemConfigState.aiModel}
                    placeholder="gpt-4o-mini"
                    class="w-full px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none font-mono"
                  />
                </div>
              </div>

              {#if aiAvailableModels.length > 0 && !clearAiApiKey && systemConfigState.aiEnabled}
                <div class="mt-3">
                  <span class="text-[11px] text-[var(--on-surface-variant)] block mb-1">{at.assistantSettings.models}</span>
                  <div class="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto p-2 rounded-xl bg-[var(--surface-container-low)] border border-[var(--outline-variant)]/20">
                    {#each aiAvailableModels as mod}
                      <button
                        type="button"
                        onclick={() => (systemConfigState.aiModel = mod)}
                        class="text-[10px] px-2.5 py-1 rounded-lg transition-colors font-mono {systemConfigState.aiModel === mod ? 'bg-primary text-on-primary font-bold' : 'bg-[var(--surface)] text-[var(--on-surface-variant)] hover:bg-primary/20 hover:text-primary'}"
                      >
                        {mod}
                      </button>
                    {/each}
                  </div>
                </div>
              {/if}
            </div>

            {#if settingsReady}
              {#await import("./NavigationSettings.svelte")}
                {@render moduleStatus(at.composer.navTitle)}
              {:then { default: NavigationSettings }}
                <NavigationSettings lang={adminLang} githubUrl={siteConfigState.githubUrl} />
              {:catch}
                {@render moduleStatus(at.composer.navTitle, true)}
              {/await}
            {/if}
            <!-- Site Core Settings -->
            <div class="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm">
              <h2 class="text-lg font-bold mb-1 flex items-center gap-2">
                <span>🎨 博客基础设定</span>
              </h2>
              <p class="text-xs text-[var(--on-surface-variant)] mb-4">博客品牌、标题及 Material 3 调色盘主色相</p>

              <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label for="config-site-title" class="text-xs font-semibold block mb-1.5">博客标题 (Title)</label>
                  <input id="config-site-title"
                    type="text"
                    bind:value={siteConfigState.title}
                    class="w-full px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none"
                  />
                </div>
                <div>
                  <label for="config-site-subtitle" class="text-xs font-semibold block mb-1.5">副标题 (Subtitle)</label>
                  <input id="config-site-subtitle"
                    type="text"
                    bind:value={siteConfigState.subtitle}
                    class="w-full px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none"
                  />
                </div>
                <div>
                  <label for="config-site-theme-hue" class="text-xs font-semibold block mb-1.5">主色相色调 (Hue 0–360)</label>
                  <div class="flex items-center gap-3">
                    <input id="config-site-theme-hue"
                      type="range"
                      min="0"
                      max="360"
                      bind:value={siteConfigState.themeHue}
                      class="flex-1 accent-primary"
                    />
                    <span class="text-xs font-bold w-8">{siteConfigState.themeHue}°</span>
                  </div>
                </div>
                <div>
                  <label for="config-site-top-app-bar-align" class="text-xs font-semibold block mb-1.5">顶栏对齐布局</label>
                  <select id="config-site-top-app-bar-align"
                    bind:value={siteConfigState.topAppBarAlign}
                    class="w-full px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none"
                  >
                    <option value="center">居中对齐 (Center)</option>
                    <option value="left">靠左对齐 (Left)</option>
                  </select>
                </div>
                <div>
                  <label for="config-site-lang" class="text-xs font-semibold block mb-1.5">{at.defaultLang}</label>
                  <select id="config-site-lang"
                    bind:value={siteConfigState.lang}
                    class="w-full px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none"
                  >
                    {#each SUPPORTED_LANGUAGES as l}
                      <option value={l.code}>{l.name} ({l.code})</option>
                    {/each}
                  </select>
                </div>
              </div>
            </div>

            <!-- Banner & Wallpaper Settings -->
            <div class="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm">
              <h2 class="text-lg font-bold mb-1 flex items-center gap-2">
                <span>🖼️ 横幅背景与壁纸主题</span>
              </h2>
              <p class="text-xs text-[var(--on-surface-variant)] mb-4">自定义首页顶部横幅、手机端壁纸及打字机打字特效字幕</p>

              <div class="space-y-4">
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <div class="flex items-center justify-between mb-1.5 flex-wrap min-w-0">
                      <label for="config-site-banner-desktop" class="text-xs font-semibold block">桌面端横幅图片 URL（支持多图，每行一张）</label>
                      <StoragePicker bind:value={mediaStorage} onchange={changeMediaStorage} label="上传到" uploadOnly />
                      <label class="cursor-pointer text-[10px] px-2 py-0.5 rounded-md bg-primary/10 text-primary hover:bg-primary/20 transition-colors font-medium flex items-center gap-1">
                        <span>📤 上传到存储桶</span>
                        <input type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" class="hidden" onchange={(e) => handleGenericUpload(e, (url) => {
                          siteConfigState.bannerDesktop = siteConfigState.bannerDesktop ? `${siteConfigState.bannerDesktop}\n${url}` : url;
                        })} />
                      </label>
                    </div>
                    <textarea id="config-site-banner-desktop"
                      bind:value={siteConfigState.bannerDesktop}
                      rows="3"
                      placeholder="/assets/images/banner/desktop/1.webp 或 https://...&#10;支持多图，每行一张"
                      class="w-full px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none font-mono"
                    ></textarea>
                    <CoverFocus lang={adminLang} kind="desktop" source={siteConfigState.bannerDesktop} bind:value={siteConfigState.bannerFocus.desktop} />
                  </div>
                  <div>
                    <div class="flex items-center justify-between mb-1.5 flex-wrap min-w-0">
                      <label for="config-site-banner-mobile" class="text-xs font-semibold block">移动端横幅图片 URL（支持多图，每行一张）</label>
                      <StoragePicker bind:value={mediaStorage} onchange={changeMediaStorage} label="上传到" uploadOnly />
                      <label class="cursor-pointer text-[10px] px-2 py-0.5 rounded-md bg-primary/10 text-primary hover:bg-primary/20 transition-colors font-medium flex items-center gap-1">
                        <span>📤 上传到存储桶</span>
                        <input type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" class="hidden" onchange={(e) => handleGenericUpload(e, (url) => {
                          siteConfigState.bannerMobile = siteConfigState.bannerMobile ? `${siteConfigState.bannerMobile}\n${url}` : url;
                        })} />
                      </label>
                    </div>
                    <textarea id="config-site-banner-mobile"
                      bind:value={siteConfigState.bannerMobile}
                      rows="3"
                      placeholder="/assets/images/banner/mobile/1.webp 或 https://...&#10;支持多图，每行一张"
                      class="w-full px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none font-mono"
                    ></textarea>
                    <CoverFocus lang={adminLang} kind="mobile" source={siteConfigState.bannerMobile} bind:value={siteConfigState.bannerFocus.mobile} />
                  </div>
                </div>

                <div class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
                  <div>
                    <label for="config-site-wallpaper-mode" class="text-xs font-semibold block mb-1.5">全站壁纸呈现模式</label>
                    <select id="config-site-wallpaper-mode"
                      bind:value={siteConfigState.wallpaperMode}
                      class="w-full px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none"
                    >
                      <option value="banner">仅横幅壁纸 (Banner)</option>
                      <option value="full">全屏壁纸铺展 (Full)</option>
                      <option value="none">纯色极简无壁纸 (None)</option>
                    </select>
                  </div>
                  <div>
                    <label for="config-site-texture-preset" class="text-xs font-semibold block mb-1.5">背景纹理叠加 (Texture)</label>
                    <select id="config-site-texture-preset"
                      bind:value={siteConfigState.texturePreset}
                      class="w-full px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none"
                    >
                      <option value="starlight">星光细砂 (Starlight)</option>
                      <option value="dot">波点阵列 (Dot)</option>
                      <option value="grid">极细网格 (Grid)</option>
                      <option value="none">无纹理 (None)</option>
                    </select>
                  </div>

                  <div>
                    <label for="settings-github-url" class="text-xs font-semibold block mb-1.5">更多菜单 · GitHub 跳转地址</label>
                    <input id="settings-github-url" type="url" bind:value={siteConfigState.githubUrl}
                      placeholder="https://github.com/your-name" class="w-full px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm" />
                  </div>
                  <div>
                    <label for="config-site-texture-opacity" class="text-xs font-semibold block mb-1.5">纹理不透明度 ({Math.round(siteConfigState.textureOpacity * 100)}%)</label>
                    <input id="config-site-texture-opacity"
                      type="range"
                      min="0"
                      max="0.5"
                      step="0.01"
                      bind:value={siteConfigState.textureOpacity}
                      class="w-full accent-primary mt-2"
                    />
                  </div>
                </div>

                <div>
                  <label for="config-site-banner-subtitles" class="text-xs font-semibold block mb-1.5">首页打字机轮播台词（每行一条）</label>
                  <textarea id="config-site-banner-subtitles"
                    bind:value={siteConfigState.bannerSubtitles}
                    rows="4"
                    placeholder="输入打字机轮播台词，每行一条..."
                    class="w-full p-3.5 rounded-2xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none font-mono"
                  ></textarea>
                </div>
              </div>
            </div>

            <GlassSettings lang={adminLang} disabled={!settingsReady || isSavingAllSettings}
              bind:mode={siteConfigState.liquidGlassMode} />

            <!-- Profile & Bio Settings -->
            <div class="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm">
              <h2 class="text-lg font-bold mb-1 flex items-center gap-2">
                <span>👤 站长名片与个人资料</span>
              </h2>
              <p class="text-xs text-[var(--on-surface-variant)] mb-4">修改侧边栏个人名片的作者名字、头像地址以及简介描述</p>

              <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label for="config-site-author-name" class="text-xs font-semibold block mb-1.5">站长昵称 / 姓名</label>
                  <input id="config-site-author-name"
                    type="text"
                    bind:value={siteConfigState.authorName}
                    class="w-full px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none"
                  />
                </div>
                <div>
                  <div class="flex items-center justify-between mb-1.5 flex-wrap min-w-0">
                    <label for="config-site-avatar" class="text-xs font-semibold block">头像图片 URL</label>
                    <StoragePicker bind:value={mediaStorage} onchange={changeMediaStorage} label="上传到" uploadOnly />
                    <label class="cursor-pointer text-[10px] px-2 py-0.5 rounded-md bg-primary/10 text-primary hover:bg-primary/20 transition-colors font-medium flex items-center gap-1">
                      <span>📤 上传新头像</span>
                      <input type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" class="hidden" onchange={(e) => handleGenericUpload(e, (url) => { siteConfigState.avatar = url; })} />
                    </label>
                  </div>
                  <div class="flex items-center gap-2">
                    <input id="config-site-avatar"
                      type="text"
                      bind:value={siteConfigState.avatar}
                      class="w-full px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none"
                    />
                    {#if siteConfigState.avatar}
                      <button
                        type="button"
                        onclick={() => copyToClipboard(siteConfigState.avatar)}
                        class="p-2.5 rounded-xl border border-[var(--outline-variant)]/30 hover:bg-[var(--surface-container)] text-[var(--on-surface-variant)] shrink-0"
                        title="复制头像链接"
                      >
                        📋
                      </button>
                    {/if}
                  </div>
                </div>
              </div>

              <div class="mt-4">
                <label for="config-site-bio" class="text-xs font-semibold block mb-1.5">个性签名 / 自我介绍 Bio</label>
                <textarea id="config-site-bio"
                  bind:value={siteConfigState.bio}
                  rows="2"
                  class="w-full p-3 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none"
                ></textarea>
              </div>

              <!-- Social Links Editor -->
              <div class="mt-6 pt-5 border-t border-[var(--outline-variant)]/20">
                <div class="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between mb-2">
                  <div>
                    <h3 class="text-xs font-bold text-primary uppercase tracking-wider">社交平台与外链跳转 (Social Links)</h3>
                    <p class="text-[11px] text-[var(--on-surface-variant)]">配置名片底部的社交图标与地址，支持飞书、GitHub、Steam、B 站、QQ 等。可将官网地址改成你的分享链接，地址留空即可隐藏。</p>
                  </div>
                  <button
                    type="button"
                    onclick={() => addProfileLink()}
                    class="shrink-0 whitespace-nowrap min-h-10 sm:min-h-0 px-3 py-1.5 rounded-lg bg-primary/10 text-primary text-xs font-semibold hover:bg-primary/20 transition-all flex items-center gap-1"
                  >
                    + 添加新链接
                  </button>
                </div>

                <!-- Quick Presets -->
                <div class="flex flex-wrap items-center gap-1.5 mb-3">
                  <span class="text-[11px] text-[var(--on-surface-variant)]">快速添加：</span>
                  {#each profilePresets as preset}
                    <button
                      type="button"
                      onclick={() => addProfileLink(preset)}
                      class="min-h-10 sm:min-h-0 px-2.5 py-1 rounded-md bg-[var(--surface-container-high)] text-xs hover:bg-[var(--surface-container-highest)] transition-colors"
                    >
                      {preset.name === "Twitter" ? "Twitter/X" : preset.name}
                    </button>
                  {/each}
                </div>

                {#if siteConfigState.profileLinks && siteConfigState.profileLinks.length > 0}
                  <div class="space-y-2">
                    {#each siteConfigState.profileLinks as link, idx}
                      <div class="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:flex items-center gap-2 p-2.5 rounded-xl bg-[var(--surface-container-low)] border border-[var(--outline-variant)]/20 text-xs">
                        <div class="min-w-0 sm:w-1/4">
                          <label for={`social-name-${idx}`} class="text-[11px] text-[var(--on-surface-variant)] block mb-0.5">平台名称</label>
                          <input
                            id={`social-name-${idx}`}
                            type="text"
                            aria-label={`平台名称 ${idx + 1}`}
                            bind:value={link.name}
                            placeholder="如 GitHub"
                            class="w-full min-h-10 sm:min-h-0 px-2.5 py-1 rounded-md border border-[var(--outline-variant)]/30 bg-[var(--surface)] text-xs outline-none"
                          />
                        </div>
                        <div class="min-w-0 sm:w-1/4">
                          <label for={`social-icon-${idx}`} class="text-[11px] text-[var(--on-surface-variant)] block mb-0.5">图标名称</label>
                          <input
                            id={`social-icon-${idx}`}
                            type="text"
                            aria-label={`图标名称 ${idx + 1}`}
                            bind:value={link.icon}
                            placeholder="fa6-brands:github"
                            class="w-full min-h-10 sm:min-h-0 px-2.5 py-1 rounded-md border border-[var(--outline-variant)]/30 bg-[var(--surface)] text-xs outline-none font-mono"
                          />
                        </div>
                        <div class="col-span-3 min-w-0 sm:flex-1">
                          <label for={`social-url-${idx}`} class="text-[11px] text-[var(--on-surface-variant)] block mb-0.5">跳转 URL</label>
                          <input
                            id={`social-url-${idx}`}
                            type="text"
                            aria-label={`${link.name} 跳转 URL`}
                            bind:value={link.url}
                            placeholder={profileLinkHint(link.icon)}
                            class="w-full min-h-10 sm:min-h-0 px-2.5 py-1 rounded-md border border-[var(--outline-variant)]/30 bg-[var(--surface)] text-xs outline-none font-mono"
                          />
                        </div>
                        <button
                          type="button"
                          onclick={() => removeProfileLink(idx)}
                          class="col-start-3 row-start-1 mt-3 min-h-10 min-w-10 sm:min-h-0 sm:min-w-0 grid place-items-center p-1.5 text-error hover:bg-error/10 rounded-md transition-colors"
                          aria-label={`删除 ${link.name} 链接`}
                          title="删除此社交链接"
                        >
                          <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
                        </button>
                      </div>
                    {/each}
                  </div>
                {:else}
                  <p class="text-xs text-[var(--on-surface-variant)] italic py-1">暂未配置社交链接，点击上方预设或按钮添加</p>
                {/if}
              </div>
            </div>

            <!-- Announcement Settings -->
            <div class="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm">
              <div class="flex items-center justify-between mb-2">
                <h2 class="text-lg font-bold flex items-center gap-2">
                  <span>📢 侧边栏公告栏 (Announcement)</span>
                </h2>
                <label class="relative inline-flex items-center cursor-pointer">
                  <input type="checkbox" bind:checked={siteConfigState.announcementEnable} class="sr-only peer" />
                  <div class="w-11 h-6 bg-surface-container peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-primary"></div>
                </label>
              </div>
              <p class="text-xs text-[var(--on-surface-variant)] mb-4">在前台侧边栏顶部展示全站置顶重要通知或标语</p>

              {#if siteConfigState.announcementEnable}
                <div class="space-y-4">
                  <div>
                    <label for="config-site-announcement-title" class="text-xs font-semibold block mb-1.5">公告栏自定义标题 (可留空)</label>
                    <input id="config-site-announcement-title"
                      type="text"
                      bind:value={siteConfigState.announcementTitle}
                      placeholder="特别公告"
                      class="w-full px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none"
                    />
                  </div>
                  <div>
                    <label for="config-site-announcement-content" class="text-xs font-semibold block mb-1.5">公告正文内容</label>
                    <textarea id="config-site-announcement-content"
                      bind:value={siteConfigState.announcementContent}
                      rows="3"
                      placeholder="在此输入公告通知内容..."
                      class="w-full p-3 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none"
                    ></textarea>
                  </div>
                  <!-- Announcement Jump Links List -->
                  <div class="space-y-3">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span class="text-xs font-semibold block">公告跳转按钮列表</span>
                        <span class="text-[10px] text-[var(--on-surface-variant)]">支持同时配置多个跳转链接（如 GitHub、Steam、Facebook 等）</span>
                      </div>
                      <div class="flex flex-wrap items-center gap-1.5">
                        <span class="text-[10px] text-[var(--on-surface-variant)]">快捷添加：</span>
                        <button
                          type="button"
                          onclick={() => addAnnouncementLinkPreset("github")}
                          class="px-2 py-0.5 rounded bg-[var(--surface-container-high)] text-[11px] hover:bg-[var(--surface-container-highest)] transition-colors"
                        >
                          + GitHub
                        </button>
                        <button
                          type="button"
                          onclick={() => addAnnouncementLinkPreset("steam")}
                          class="px-2 py-0.5 rounded bg-[var(--surface-container-high)] text-[11px] hover:bg-[var(--surface-container-highest)] transition-colors"
                        >
                          + Steam
                        </button>
                        <button
                          type="button"
                          onclick={() => addAnnouncementLinkPreset("facebook")}
                          class="px-2 py-0.5 rounded bg-[var(--surface-container-high)] text-[11px] hover:bg-[var(--surface-container-highest)] transition-colors"
                        >
                          + Facebook
                        </button>
                        <button
                          type="button"
                          onclick={addCustomAnnouncementLink}
                          class="px-2 py-0.5 rounded bg-primary/10 text-primary text-[11px] hover:bg-primary/20 transition-colors"
                        >
                          + 自定义
                        </button>
                      </div>
                    </div>

                    {#if siteConfigState.announcementLinks && siteConfigState.announcementLinks.length > 0}
                      <div class="space-y-2">
                        {#each siteConfigState.announcementLinks as link, idx}
                          <div class="flex items-center gap-2 p-2.5 rounded-xl bg-[var(--surface-container-low)] border border-[var(--outline-variant)]/20 text-xs">
                            <div class="w-1/3">
                              <label for="config-notice-link-text-{idx}" class="text-[9px] text-[var(--on-surface-variant)] block mb-0.5">按钮名称</label>
                              <input id="config-notice-link-text-{idx}"
                                type="text"
                                bind:value={link.text}
                                placeholder="如 GitHub"
                                class="w-full px-2.5 py-1 rounded-md border border-[var(--outline-variant)]/30 bg-[var(--surface)] text-xs font-semibold outline-none"
                              />
                            </div>
                            <div class="flex-1">
                              <label for="config-notice-link-url-{idx}" class="text-[9px] text-[var(--on-surface-variant)] block mb-0.5">跳转 URL</label>
                              <input id="config-notice-link-url-{idx}"
                                type="text"
                                bind:value={link.url}
                                placeholder="https://..."
                                class="w-full px-2.5 py-1 rounded-md border border-[var(--outline-variant)]/30 bg-[var(--surface)] text-xs outline-none font-mono"
                              />
                            </div>
                            <button
                              type="button"
                              onclick={() => removeAnnouncementLink(idx)}
                              class="mt-3 p-1.5 text-error hover:bg-error/10 rounded-md transition-colors"
                              title="删除此跳转链接"
                            >
                              <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
                            </button>
                          </div>
                        {/each}
                      </div>
                    {:else}
                      <p class="text-xs text-[var(--on-surface-variant)] italic py-1">暂无跳转链接，点击上方快捷按钮添加</p>
                    {/if}
                  </div>
                </div>
              {/if}
            </div>

            <!-- Music Player Settings -->
            <div class="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm">
              <div class="flex items-center justify-between mb-2">
                <h2 class="text-lg font-bold flex items-center gap-2">
                  <span>🎵 {at.musicPlayer}</span>
                </h2>
                <label class="relative inline-flex items-center cursor-pointer">
                  <input type="checkbox" aria-label={at.musicPlayer} bind:checked={siteConfigState.musicEnable} class="sr-only peer" />
                  <div class="w-11 h-6 bg-surface-container peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-primary"></div>
                </label>
              </div>
              <p class="text-xs text-[var(--on-surface-variant)] mb-4">{at.musicSources}</p>

              {#if siteConfigState.musicEnable}
                <div class="space-y-4">
                  <label class="flex gap-3 items-start cursor-pointer rounded-2xl bg-[var(--surface-container-low)] p-4">
                    <input type="checkbox" class="w-4 h-4 mt-0.5 accent-primary shrink-0" bind:checked={siteConfigState.musicAutoplay} />
                    <span class="grid gap-1 text-xs">
                      <strong>{at.musicAutoplay}</strong>
                      <span class="text-[var(--on-surface-variant)]">{at.autoplayHelp}</span>
                    </span>
                  </label>
                  <div class="grid gap-1.5">
                    <label for="config-site-music-return" class="text-xs font-semibold">{at.musicReturn}</label>
                    <select id="config-site-music-return" bind:value={siteConfigState.musicReturnMode}
                      class="w-full min-w-0 px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm">
                      <option value="resume">{at.musicResume}</option>
                      <option value="restart">{at.musicRestart}</option>
                      <option value="first">{at.musicFirst}</option>
                    </select>
                    <p class="text-xs text-[var(--on-surface-variant)]">{at.returnHelp}</p>
                  </div>
                  <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label for="config-site-music-provider" class="text-xs font-semibold block mb-1.5">播放源模式</label>
                      <select id="config-site-music-provider"
                        bind:value={siteConfigState.musicProvider}
                        class="w-full px-4 py-2.5 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-sm outline-none"
                      >
                        <option value="mixed">混合模式 (Meting歌单 + 自定义曲目)</option>
                        <option value="meting">仅 Meting 在线歌单</option>
                        <option value="local">仅自定义本地曲目</option>
                      </select>
                    </div>
                    <div>
                      <label for="config-site-music-volume" class="text-xs font-semibold block mb-1.5">默认播放音量 ({Math.round(siteConfigState.musicVolume * 100)}%)</label>
                      <input id="config-site-music-volume"
                        type="range"
                        min="0"
                        max="1"
                        step="0.05"
                        bind:value={siteConfigState.musicVolume}
                        class="w-full accent-primary mt-2"
                      />
                    </div>
                  </div>

                  {#if siteConfigState.musicProvider === 'meting' || siteConfigState.musicProvider === 'mixed'}
                    <div class="p-4 rounded-2xl bg-[var(--surface-container-low)] border border-[var(--outline-variant)]/20 space-y-3">
                      <h3 class="text-xs font-bold text-primary">Meting 歌单配置</h3>
                      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label for="config-site-music-meting-server" class="text-xs font-semibold block mb-1">音乐平台 Server</label>
                          <select id="config-site-music-meting-server"
                            bind:value={siteConfigState.musicMetingServer}
                            class="w-full px-3 py-2 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface)] text-sm outline-none"
                          >
                            <option value="netease">网易云音乐 (netease)</option>
                            <option value="tencent">QQ 音乐 (tencent)</option>
                            <option value="kugou">酷狗音乐 (kugou)</option>
                          </select>
                        </div>
                        <div>
                          <label for="config-site-music-meting-id" class="text-xs font-semibold block mb-1">歌单 ID (Playlist ID)</label>
                          <input id="config-site-music-meting-id"
                            type="text"
                            bind:value={siteConfigState.musicMetingId}
                            placeholder="例如: 8152976493"
                            class="w-full px-3 py-2 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface)] text-sm outline-none"
                          />
                        </div>
                      </div>
                    </div>
                  {/if}

                  {#if siteConfigState.musicProvider === 'local' || siteConfigState.musicProvider === 'mixed'}
                    <div class="space-y-3">
                      <div class="flex items-center justify-between">
                        <span class="text-xs font-bold text-[var(--on-surface)]">自定义音乐列表 ({siteConfigState.musicTracks?.length || 0} 首)</span>
                        <button
                          onclick={addMusicTrack}
                          class="px-3 py-1.5 rounded-xl bg-primary/10 hover:bg-primary/20 text-primary text-xs font-semibold flex items-center gap-1 transition-colors"
                        >
                          <svg class="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4"/></svg>
                          <span>添加新曲目</span>
                        </button>
                      </div>

                      <div class="space-y-2 max-h-80 overflow-y-auto pr-1">
                        {#each siteConfigState.musicTracks as track, idx}
                          <div class="p-3.5 rounded-2xl bg-[var(--surface-container-low)] border border-[var(--outline-variant)]/20 flex flex-col sm:flex-row items-start sm:items-center gap-3">
                            <img src={track.cover || "/assets/images/music/dazbee.webp"} alt={track.title} class="w-10 h-10 rounded-xl object-cover shrink-0 bg-surface" />
                            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 flex-1 w-full">
                              <input
                                type="text"
                                bind:value={track.title}
                                placeholder="曲目标题"
                                class="px-3 py-1.5 rounded-lg border border-[var(--outline-variant)]/20 bg-[var(--surface)] text-xs font-semibold outline-none"
                              />
                              <input
                                type="text"
                                bind:value={track.artist}
                                placeholder="艺术家 / 歌手"
                                class="px-3 py-1.5 rounded-lg border border-[var(--outline-variant)]/20 bg-[var(--surface)] text-xs outline-none"
                              />
                              <div class="flex items-center gap-1 flex-wrap min-w-0">
                                <input
                                  type="text"
                                  bind:value={track.source}
                                  onchange={() => probeTrackDuration(track)}
                                  placeholder="音频 URL (/assets/music/... 或 https://...)"
                                  class="flex-1 px-3 py-1.5 rounded-lg border border-[var(--outline-variant)]/20 bg-[var(--surface)] text-xs outline-none font-mono min-w-0"
                                />
                                <StoragePicker bind:value={mediaStorage} onchange={changeMediaStorage} label="上传到" uploadOnly />
                                <label class="cursor-pointer p-1.5 rounded-lg bg-primary/10 text-primary hover:bg-primary/20 transition-colors text-[10px] shrink-0 font-medium" title="上传音频文件 (.mp3, .flac, .wav, .ogg, .m4a)">
                                  <span>🎵 上传</span>
                                  <input type="file" accept="audio/*,.mp3,.flac,.wav,.ogg,.m4a,.aac" class="hidden" onchange={(e) => handleAudioTrackUpload(e, track)} />
                                </label>
                                {#if track.source}
                                  <button type="button" onclick={() => copyToClipboard(track.source)} class="p-1.5 rounded-lg border border-[var(--outline-variant)]/20 hover:bg-[var(--surface-container)] text-[var(--on-surface-variant)] text-[10px] shrink-0" title="复制音频链接">
                                    📋
                                  </button>
                                {/if}
                              </div>
                              <div class="flex items-center gap-1.5">
                                <input
                                  type="number"
                                  min="0"
                                  bind:value={track.duration}
                                  placeholder="时长(秒)"
                                  class="w-24 px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/20 bg-[var(--surface)] text-xs outline-none font-mono"
                                  title="音频时长(秒)"
                                />
                                <button
                                  type="button"
                                  onclick={() => probeTrackDuration(track)}
                                  class="px-2 py-1.5 rounded-lg bg-primary/10 hover:bg-primary/20 text-primary text-[10px] font-semibold shrink-0 transition-colors"
                                  title="探测已填写的音频链接时长"
                                >
                                  ⏱️ 探测时长
                                </button>
                                {#if track.duration}
                                  <span class="text-[10px] text-[var(--on-surface-variant)]">
                                    ({Math.floor(track.duration / 60)}:{String(track.duration % 60).padStart(2, "0")})
                                  </span>
                                {/if}
                              </div>
                              <div class="flex items-center gap-1 flex-wrap min-w-0">
                                <input
                                  type="text"
                                  bind:value={track.cover}
                                  placeholder="封面图片 URL"
                                  class="flex-1 px-3 py-1.5 rounded-lg border border-[var(--outline-variant)]/20 bg-[var(--surface)] text-xs outline-none font-mono min-w-0"
                                />
                                <StoragePicker bind:value={mediaStorage} onchange={changeMediaStorage} label="上传到" uploadOnly />
                                <label class="cursor-pointer p-1.5 rounded-lg bg-primary/10 text-primary hover:bg-primary/20 transition-colors text-[10px] shrink-0 font-medium" title="上传封面图片">
                                  <span>🖼️ 上传</span>
                                  <input type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" class="hidden" onchange={(e) => handleGenericUpload(e, (url) => { track.cover = url; })} />
                                </label>
                                {#if track.cover}
                                  <button type="button" onclick={() => copyToClipboard(track.cover)} class="p-1.5 rounded-lg border border-[var(--outline-variant)]/20 hover:bg-[var(--surface-container)] text-[var(--on-surface-variant)] text-[10px] shrink-0" title="复制封面链接">
                                    📋
                                  </button>
                                {/if}
                              </div>
                              <details class="mt-1 text-xs">
                                <summary class="cursor-pointer py-2 font-medium text-[var(--primary)]">{at.composer.trackLyrics}</summary>
                                <textarea rows="5" maxlength="10000" aria-label={at.composer.trackLyrics}
                                  placeholder={at.composer.lyricsHint} bind:value={track.lyrics}
                                  class="w-full p-3 rounded-xl border border-[var(--outline-variant)]/40 bg-[var(--surface-container-low)] text-sm leading-relaxed"></textarea>
                                <p class="mt-1 text-[var(--on-surface-variant)]">{at.composer.lyricsHint}</p>
                              </details>
                            </div>
                            <button
                              onclick={() => removeMusicTrack(idx)}
                              class="p-2 text-error hover:bg-error/10 rounded-xl transition-colors shrink-0"
                              title="移除此曲目"
                            >
                              <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
                            </button>
                          </div>
                        {/each}
                      </div>
                    </div>
                  {/if}
                </div>
              {/if}
            </div>



            <!-- Seed & Presets Sync Management -->
            <div class="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm">
              <h2 class="text-lg font-bold mb-1 flex items-center gap-2">
                <span>📦 预设示例数据与数据库同步</span>
              </h2>
              <p class="text-xs text-[var(--on-surface-variant)] mb-4">
                一键将 22 篇示例博文、6 条随想动态、精选画廊相册、友链及背景图同步写入 D1 数据库。数据库为前台唯一事实来源，所有预设均可在后台增删改查。
              </p>

              <div class="flex flex-wrap gap-3">
                <button
                  onclick={() => handleSeedPresets(false)}
                  class="px-5 py-2.5 rounded-full border border-primary/40 bg-primary/10 text-primary font-semibold text-xs hover:bg-primary/20 active:scale-98 transition-all flex items-center gap-2"
                >
                  <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"/></svg>
                  <span>补充同步预设数据 (不覆盖已有数据)</span>
                </button>
                <button
                  onclick={() => handleSeedPresets(true)}
                  class="px-5 py-2.5 rounded-full border border-error/40 bg-error/10 text-error font-semibold text-xs hover:bg-error/20 active:scale-98 transition-all flex items-center gap-2"
                >
                  <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"/></svg>
                  <span>一键重置恢复全部预设示例</span>
                </button>
              </div>
            </div>

            <!-- Save Button -->
            <button
              onclick={() => saveSettings()}
              aria-busy={isSavingAllSettings} disabled={isSavingAllSettings || !settingsReady}
              class="px-8 py-3 rounded-full bg-primary text-on-primary font-bold text-sm shadow-md hover:brightness-105 active:scale-98 transition-all flex items-center gap-2 disabled:opacity-50"
            >
              {#if isSavingAllSettings}
                <svg class="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"></path></svg>
                <span>保存中...</span>
              {:else}
                <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/></svg>
                <span>保存所有外观与系统设定</span>
              {/if}
            </button>
          </div>

        {:else if currentTab === "timeline"}
          <!-- Timeline Management Panel -->
          <div class="flex items-center justify-between mb-6">
            <div>
              <h1 class="text-2xl font-bold">⏳ 时间线事件管理 (Timeline)</h1>
              <p class="text-xs text-[var(--on-surface-variant)] mt-1">管理前台 /timeline/ 发展历程与里程碑节点，支持拖拽排序、分类标签、亮点成就及实时增删</p>
            </div>
            <div class="flex items-center gap-3">
              <a
                href="/timeline/"
                target="_blank"
                class="px-4 py-2 rounded-full border border-[var(--outline-variant)]/40 hover:bg-[var(--surface-container)] text-xs font-semibold transition-all"
              >
                预览前台时间线 ↗
              </a>
              <button
                type="button"
                onclick={saveTimelineSettings}
                class="px-6 py-2.5 rounded-full bg-primary text-on-primary text-xs font-semibold shadow hover:brightness-105 active:scale-98 transition-all flex items-center gap-1.5"
              >
                <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/></svg>
                <span>保存时间线设置</span>
              </button>
            </div>
          </div>

          <div class="space-y-6">
            <div class="p-6 rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm">
              <div class="flex items-center justify-between mb-2">
                <h2 class="text-base font-bold flex items-center gap-2">
                  <span>时间线节点列表 ({siteConfigState.timeline.length} 个)</span>
                </h2>
                <button
                  type="button"
                  onclick={addTimelineItem}
                  class="px-4 py-1.5 rounded-lg bg-primary/10 text-primary text-xs font-semibold hover:bg-primary/20 transition-all flex items-center gap-1"
                >
                  + 新增事件节点
                </button>
              </div>
              <p class="text-xs text-[var(--on-surface-variant)] mb-4">前台采用精致轴线设计，按时间倒序清晰展示个人经历、项目发布及关键突破。</p>

              {#if siteConfigState.timeline && siteConfigState.timeline.length > 0}
                <div class="space-y-4">
                  {#each siteConfigState.timeline as item, idx}
                    <div role="group"
                      draggable="true"
                      ondragstart={() => (draggedTimelineIndex = idx)}
                      ondragover={(e) => { e.preventDefault(); }}
                      ondrop={() => handleTimelineDrop(idx)}
                      class="p-5 rounded-2xl bg-[var(--surface-container-low)] border border-[var(--outline-variant)]/20 space-y-3 transition-shadow {draggedTimelineIndex === idx ? 'opacity-50 border-primary' : ''}"
                    >
                      <div class="flex items-center justify-between gap-3 pb-2 border-b border-[var(--outline-variant)]/10">
                        <div class="flex items-center gap-2 flex-wrap">
                          <span class="cursor-grab text-[var(--on-surface-variant)] hover:text-primary select-none text-xs font-mono" title="按住拖拽排序">⋮⋮</span>
                          <span class="w-6 h-6 rounded-full bg-primary/15 text-primary text-xs font-bold flex items-center justify-center">#{idx + 1}</span>
                          <span class="font-bold text-sm text-[var(--on-surface)]">{item.title || "未命名节点"}</span>
                          {#if item.date}<span class="text-xs text-primary font-mono font-semibold">({item.date})</span>{/if}
                          {#if item.category}<span class="text-[10px] px-2 py-0.5 rounded-full bg-[var(--surface-container-high)] text-[var(--on-surface-variant)] font-medium">{item.category}</span>{/if}
                          {#if item.featured}<span class="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-600 font-semibold">精选高亮</span>{/if}
                          {#if item.enable === false}<span class="text-[10px] px-2 py-0.5 rounded-full bg-error/15 text-error font-semibold">已禁用</span>{/if}
                        </div>
                        <div class="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onclick={() => moveTimelineItem(idx, "up")}
                            disabled={idx === 0}
                            class="p-1.5 text-[var(--on-surface-variant)] hover:bg-[var(--surface-container)] rounded-lg transition-colors disabled:opacity-30"
                            title="上移"
                          >
                            <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 15l7-7 7 7"/></svg>
                          </button>
                          <button
                            type="button"
                            onclick={() => moveTimelineItem(idx, "down")}
                            disabled={idx === siteConfigState.timeline.length - 1}
                            class="p-1.5 text-[var(--on-surface-variant)] hover:bg-[var(--surface-container)] rounded-lg transition-colors disabled:opacity-30"
                            title="下移"
                          >
                            <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7"/></svg>
                          </button>
                          <button
                            type="button"
                            onclick={() => removeTimelineItem(idx)}
                            class="p-1.5 text-error hover:bg-error/10 rounded-lg transition-colors"
                            title="删除此节点"
                          >
                            <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
                          </button>
                        </div>
                      </div>

                      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                        <div>
                          <label for="config-timeline-title-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">事件标题 (Title) *</label>
                          <input id="config-timeline-title-{idx}"
                            type="text"
                            bind:value={item.title}
                            placeholder="如 Architecture Upgrade"
                            class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none font-bold"
                          />
                        </div>
                        <div>
                          <label for="config-timeline-date-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">发生时间 (Date) *</label>
                          <input id="config-timeline-date-{idx}"
                            type="text"
                            bind:value={item.date}
                            placeholder="如 2026.08 或 2025.03 – 至今"
                            class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none font-mono"
                          />
                        </div>
                        <div>
                          <label for="config-timeline-subtitle-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">副标题/机构 (Subtitle)</label>
                          <input id="config-timeline-subtitle-{idx}"
                            type="text"
                            bind:value={item.subtitle}
                            placeholder="如 Technology Lab 或 开源项目"
                            class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none"
                          />
                        </div>
                        <div>
                          <label for="config-timeline-location-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">地点/坐标 (Location)</label>
                          <input id="config-timeline-location-{idx}"
                            type="text"
                            bind:value={item.location}
                            placeholder="如 Tokyo, Japan"
                            class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none"
                          />
                        </div>
                      </div>

                      <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                        <div>
                          <label for="config-timeline-category-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">事件分类 (Category)</label>
                          <input id="config-timeline-category-{idx}"
                            type="text"
                            list="timeline-category-list"
                            bind:value={item.category}
                            placeholder="milestone / career / project / education / life"
                            class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none"
                          />
                          <datalist id="timeline-category-list">
                            {#each distinctTimelineCategories as cat}
                              <option value={cat}></option>
                            {/each}
                          </datalist>
                          {#if distinctTimelineCategories.length > 0}
                            <div class="flex flex-wrap gap-1 mt-1.5">
                              {#each distinctTimelineCategories as cat}
                                <button
                                  type="button"
                                  onclick={() => (item.category = cat)}
                                  class="text-[9px] px-2 py-0.5 rounded-md transition-colors {item.category === cat ? 'bg-primary text-on-primary font-bold' : 'bg-[var(--surface-container-high)] text-[var(--on-surface-variant)] hover:bg-primary/20 hover:text-primary'}"
                                >
                                  {cat}
                                </button>
                              {/each}
                            </div>
                          {/if}
                        </div>
                        <div>
                          <label for="config-timeline-icon-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">图标 (Iconify)</label>
                          <input id="config-timeline-icon-{idx}"
                            type="text"
                            bind:value={item.icon}
                            placeholder="material-symbols:rocket-launch-rounded"
                            class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none font-mono"
                          />
                        </div>
                        <div>
                          <label for="config-timeline-tags-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">技术或标签 (Tags，以英文逗号分隔)</label>
                          <input id="config-timeline-tags-{idx}"
                            type="text"
                            value={Array.isArray(item.tags) ? item.tags.join(", ") : (item.tags || "")}
                            oninput={(e) => {
                              item.tags = (e.target as HTMLInputElement).value
                                .split(/[,，]/)
                                .map((s) => s.trim())
                                .filter(Boolean);
                            }}
                            placeholder="Astro, Svelte 5, M3E, Tailwind"
                            class="w-full px-2.5 py-1.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none"
                          />
                        </div>
                      </div>

                      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                        <div>
                          <label for="config-timeline-description-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">详细描述 (Description)</label>
                          <textarea id="config-timeline-description-{idx}"
                            bind:value={item.description}
                            rows="3"
                            placeholder="记录该事件节点的详细内容、心得感悟与历程背景..."
                            class="w-full p-2.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none resize-none"
                          ></textarea>
                        </div>
                        <div>
                          <label for="config-timeline-highlights-{idx}" class="text-[10px] text-[var(--on-surface-variant)] block font-medium">成就有利点/核心亮点 (Highlights，每行一条)</label>
                          <textarea id="config-timeline-highlights-{idx}"
                            value={Array.isArray(item.highlights) ? item.highlights.join("\n") : (item.highlights || "")}
                            oninput={(e) => {
                              item.highlights = (e.target as HTMLTextAreaElement).value
                                .split("\n")
                                .map((s) => s.trim())
                                .filter(Boolean);
                            }}
                            rows="3"
                            placeholder="亮点 1: 升级了全新核心架构&#10;亮点 2: 提高了运行效率 40%"
                            class="w-full p-2.5 rounded-lg border border-[var(--outline-variant)]/30 bg-[var(--surface)] outline-none font-mono"
                          ></textarea>
                        </div>
                      </div>

                      <div class="flex items-center gap-6 pt-1 text-xs">
                        <label class="flex items-center gap-2 cursor-pointer font-medium">
                          <input type="checkbox" bind:checked={item.featured} class="w-4 h-4 text-amber-500 rounded" />
                          <span>⭐ 设为重要里程碑高亮 (Featured)</span>
                        </label>
                        <label class="flex items-center gap-2 cursor-pointer font-medium">
                          <input
                            type="checkbox"
                            checked={item.enable !== false}
                            onchange={(e) => { item.enable = (e.target as HTMLInputElement).checked; }}
                            class="w-4 h-4 text-primary rounded"
                          />
                          <span>在前台展示此时间线节点</span>
                        </label>
                      </div>
                    </div>
                  {/each}
                </div>
              {:else}
                <p class="text-xs text-[var(--on-surface-variant)] italic py-2">暂无时间线节点，请点击右上角「+ 新增事件节点」</p>
              {/if}
            </div>

            <button
              type="button"
              onclick={saveTimelineSettings}
              class="px-8 py-3 rounded-full bg-primary text-on-primary font-bold text-sm shadow-md hover:brightness-105 active:scale-98 transition-all flex items-center gap-2"
            >
              <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/></svg>
              <span>保存时间线设置</span>
            </button>
          </div>

        {:else if currentTab === "comments"}
          {#await import("./DiscussionModeration.svelte")}
            {@render moduleStatus(at.inbox.title)}
          {:then { default: DiscussionModeration }}
            <DiscussionModeration {manager} {editor} bind:sourceFilter lang={adminLang} initial={commentStart} unread={unreadComments} onunread={updateUnread}
              {navigate} bind:drafts={replyDrafts} bind:sending={commentSending} />
          {:catch}
            {@render moduleStatus(at.inbox.title, true)}
          {/await}
        {:else if currentTab === "media"}
          <!-- Media Library Panel -->
          <section class="media-panel" aria-label="媒体库">
          <div class="flex items-center justify-between mb-6 flex-wrap gap-4">
            <div>
              <h1 class="text-2xl font-bold">🖼️ 媒体库</h1>
              <p class="text-xs text-[var(--on-surface-variant)] mt-1">{editor ? "浏览、预览、上传图片与音频，或复制站内链接" : levels.view}</p>
            </div>
            <div class="flex flex-wrap items-center gap-3 whitespace-nowrap min-w-0">
              <button
                type="button"
                disabled={!mediaStorage || mediaLoading} onclick={() => loadMediaLibrary()}
                class="px-4 py-2 rounded-full border border-[var(--outline-variant)]/40 hover:bg-[var(--surface-container)] text-xs font-semibold flex items-center gap-1.5 transition-all"
              >
                <span>🔄 刷新</span>
              </button>
              {#if manager}
                <button
                  type="button"
                  disabled={!mediaCanUpload || batchBusy || mediaLoading || !!mediaLoadError}
                  onclick={syncPresetsToStorage}
                  class="px-4 py-2.5 rounded-full border border-primary/30 text-primary hover:bg-primary/10 text-xs font-semibold shadow-xs flex items-center gap-1.5 transition-all active:scale-98 disabled:opacity-50"
                  title="将预设音频和封面同步到当前存储桶，已有副本会跳过"
                >
                  <span>{mediaSyncing ? "正在同步预设..." : "☁️ 同步预设至存储桶"}</span>
                </button>
              {/if}
              <StoragePicker bind:value={mediaStorage} bind:canUpload={mediaCanUpload} onchange={changeMediaStorage} label={editor ? "查看与上传到" : levels.storage} />
              {#if editor}
                <label class="media-input px-5 py-2.5 rounded-full bg-primary text-on-primary text-xs font-semibold shadow hover:brightness-105 cursor-pointer flex items-center gap-1.5 transition-all active:scale-98">
                  <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"/></svg>
                  <span>{mediaUploading ? "正在上传中..." : "上传文件到存储桶"}</span>
                  <input
                    type="file"
                    multiple
                    accept="image/jpeg,image/png,image/webp,image/gif,image/avif,audio/*,.mp3,.flac,.wav,.ogg,.m4a,.aac"
                    disabled={!mediaCanUpload || mediaUploading || mediaSyncing}
                    class="sr-only"
                    onchange={handleMediaLibraryUpload}
                  />
                </label>
              {/if}
            </div>
          </div>

          {#if batchProgress && batchProgress.destination === mediaStorage}
            <div role="status" class="mb-4 p-4 rounded-2xl bg-[var(--surface-container)] text-sm">
              <div class="truncate">正在上传 {batchProgress.index} / {batchProgress.total} · {batchProgress.name}</div>
              <progress aria-label="已完成的文件数" class="mt-2 w-full h-2 accent-primary" value={batchProgress.index - 1} max={batchProgress.total}></progress>
            </div>
          {:else if batchProgress}
            <p role="status" class="mb-4 text-sm">其他存储桶正在上传文件，完成后可继续上传。</p>
          {:else if currentBatch}
            <div class="mb-4 grid gap-2 p-4 rounded-2xl bg-[var(--surface-container)] text-sm">
              <div class="flex flex-wrap gap-2 items-center">
                <span role="status" class="grow">
                  {#if currentBatch.total}本次上传成功 {currentBatch.done} / {currentBatch.total}{:else}预设已全部同步{/if}
                  {#if currentBatch.skipped} · 已跳过 {currentBatch.skipped} 个已有预设{/if}
                  {#if currentBatch.failures.length} · 有 {currentBatch.failures.length} 个文件待重试{/if}
                </span>
                {#if currentBatch.failures.length}
                  <button type="button" class="px-4 min-h-11 rounded-xl bg-primary text-on-primary disabled:opacity-50"
                    disabled={!mediaCanUpload || batchBusy || mediaLoading}
                    onclick={() => submitMedia(currentBatch.failures.map(item => item.source), true)}>只重试失败项</button>
                {/if}
                <button type="button" class="px-3 min-h-11 text-primary" onclick={() => clearBatch(mediaStorage)}>
                  {currentBatch.failures.length ? "清除失败记录" : "关闭"}
                </button>
              </div>
              {#if currentBatch.failures.length}
                <ul class="grid gap-1 max-h-44 overflow-y-auto text-xs break-all text-error">
                  {#each currentBatch.failures as failure}
                    <li>{sourceName(failure.source)} · {failure.error}</li>
                  {/each}
                </ul>
                <p class="text-xs text-[var(--on-surface-variant)]">重试只会上传到当前选中的原存储桶。刷新页面后需要重新选择文件。</p>
              {/if}
            </div>
          {/if}

          <!-- Stats & Filter Bar -->
          <div class="p-4 rounded-2xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 shadow-sm mb-6 flex flex-wrap items-center justify-between gap-4">
            <div class="flex flex-wrap items-center gap-4">
              <span class="text-xs font-semibold text-[var(--on-surface)]">
                当前桶已加载 <strong class="text-primary">{bucketFiles.length}</strong> 个文件
              </span>
              <span class="text-xs font-semibold text-[var(--on-surface-variant)]">
                已占用 <strong class="text-[var(--on-surface)]">{formatFileSize(totalMediaStorageBytes)}</strong>（不含内置预设）
              </span>
            </div>

            <div class="flex flex-wrap items-center gap-3 w-full min-w-0 lg:w-auto lg:justify-end">
              <!-- Filter tabs -->
              <div role="group" aria-label="筛选媒体" class="flex flex-wrap items-center rounded-xl bg-[var(--surface-container)] p-0.5 text-xs font-medium whitespace-nowrap border border-[var(--outline-variant)]/20">
                <button
                  type="button"
                  aria-pressed={mediaFilter === "all"}
                  onclick={() => { mediaFilter = "all"; mediaVisibleCount = 100; }}
                  class="px-2.5 py-1 rounded-lg transition-colors {mediaFilter === 'all' ? 'bg-primary text-on-primary font-bold shadow-xs' : 'text-[var(--on-surface-variant)] hover:text-[var(--on-surface)]'}"
                >
                  全部 ({mediaFiles.length})
                </button>
                <button
                  type="button"
                  aria-pressed={mediaFilter === "image"}
                  onclick={() => { mediaFilter = "image"; mediaVisibleCount = 100; }}
                  class="px-2.5 py-1 rounded-lg transition-colors {mediaFilter === 'image' ? 'bg-primary text-on-primary font-bold shadow-xs' : 'text-[var(--on-surface-variant)] hover:text-[var(--on-surface)]'}"
                >
                  图片
                </button>
                <button
                  type="button"
                  aria-pressed={mediaFilter === "audio"}
                  onclick={() => { mediaFilter = "audio"; mediaVisibleCount = 100; }}
                  class="px-2.5 py-1 rounded-lg transition-colors {mediaFilter === 'audio' ? 'bg-primary text-on-primary font-bold shadow-xs' : 'text-[var(--on-surface-variant)] hover:text-[var(--on-surface)]'}"
                >
                  音频
                </button>
                <button
                  type="button"
                  aria-pressed={mediaFilter === "uploaded"}
                  onclick={() => { mediaFilter = "uploaded"; mediaVisibleCount = 100; }}
                  class="px-2.5 py-1 rounded-lg transition-colors {mediaFilter === 'uploaded' ? 'bg-primary text-on-primary font-bold shadow-xs' : 'text-[var(--on-surface-variant)] hover:text-[var(--on-surface)]'}"
                >
                  云端上传 ({bucketFiles.length})
                </button>
                <button
                  type="button"
                  aria-pressed={mediaFilter === "preset"}
                  onclick={() => { clearScan(); mediaFilter = "preset"; mediaVisibleCount = 100; }}
                  class="px-2.5 py-1 rounded-lg transition-colors {mediaFilter === 'preset' ? 'bg-primary text-on-primary font-bold shadow-xs' : 'text-[var(--on-surface-variant)] hover:text-[var(--on-surface)]'}"
                >
                  全站预设 ({mediaFiles.length - bucketFiles.length})
                </button>
              </div>

              <select aria-label={at.library.order} bind:value={mediaOrder} onchange={() => mediaVisibleCount = 100}
                class="rounded-xl px-3 py-2 bg-[var(--surface-container)] text-xs">
                <option value="recent">{at.library.recent}</option><option value="oldest">{at.library.oldest}</option>
                <option value="largest">{at.library.largest}</option><option value="name">{at.library.name}</option>
              </select>
              <!-- Search -->
              <div class="relative w-full sm:w-64">
                <input
                  type="search" aria-label="搜索文件名或路径"
                  bind:value={mediaSearch}
                  placeholder="搜索文件名或路径..."
                  class="w-full px-3 py-1.5 pl-8 rounded-xl border border-[var(--outline-variant)]/30 bg-[var(--surface-container-low)] text-xs outline-none focus:border-primary"
                />
                <svg class="w-3.5 h-3.5 text-[var(--on-surface-variant)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"/></svg>
              </div>
            </div>
          </div>

          {#if manager && mediaStorage}
            <section class="p-4 mb-4 rounded-2xl bg-[var(--surface-container-low)] text-sm" data-media-scan>
              <div class="flex flex-wrap items-center gap-2">
                <button type="button" class="m3-state-layer min-h-11 rounded-full px-4 font-semibold bg-[var(--primary-container)] text-[var(--on-primary-container)] disabled:opacity-50"
                  disabled={mediaLoading || mediaUploading || !!mediaLoadError || !bucketFiles.length || scanning} onclick={scanMedia}>
                  {scanning ? at.composer.scanning : at.composer.scan}
                </button>
                <label>{at.composer.minAge}
                  <select bind:value={scanAge} class="min-h-11 rounded-xl px-2 bg-[var(--surface)]">
                    <option value={0}>{at.composer.anyAge}</option>
                    {#each [7,30,90,180,365] as days}<option value={days}>{days} {at.composer.ageDays}</option>{/each}
                  </select>
                </label>
                {#if scanning || unused}
                  <button type="button" class="m3-state-layer min-h-11 rounded-full px-3 text-primary" onclick={clearScan}>{at.composer.showMedia}</button>
                {/if}
              </div>
              <p class="mt-2 text-xs leading-relaxed text-[var(--on-surface-variant)]">{at.composer.scanHelp}</p>
              {#if scanError}<p role="alert" class="text-error">{at.composer.scanFailed}</p>
              {:else if scanning}<p role="status">{at.composer.scanning} · {scanCount} / {bucketFiles.length}</p>
              {:else if unused}<p role="status" class="mt-2 text-primary">{at.composer.unused} · {filteredMediaFiles.length} · {at.composer.estimated} {formatFileSize(unusedSize)}</p>{/if}
            </section>
          {/if}
          {#if presetError}<p role="alert" class="text-sm mb-3">{at.library.nameUnavailable}</p>{/if}
          {#if editor && hasLocalNames}
            <p class="text-xs mb-3 text-primary">{at.library.namesAvailable}</p>
          {/if}
          <!-- Media Files Grid -->
          <p class="mb-4 text-xs text-[var(--on-surface-variant)]" aria-live="polite">
            {!mediaStorage ? "请选择要查看的存储桶。" : mediaLoading ? "正在读取云端文件，列表将持续更新…" : mediaLoadError ? `列表未完整加载，${mediaLoadError}。请点击刷新重试。` : "云端文件已全部读取。外站链接和内置预设不会自动上传到存储桶。"}
          </p>
          {#if filteredMediaFiles.length > 0}
            <div class="grid media-grid gap-4">
              {#each filteredMediaFiles.slice(0, mediaVisibleCount) as file ((file.isPreset ? "p:" : "b:") + file.key)}
                {@const copyPath = editorMediaPath(file.url)}
                {@const isImage = /\.(png|jpe?g|webp|gif|svg|avif|ico)$/i.test(file.key) || file.httpMetadata?.contentType?.startsWith("image/")}
                {@const isAudio = /\.(mp3|flac|wav|ogg|m4a|aac)$/i.test(file.key) || file.httpMetadata?.contentType?.startsWith("audio/")}
                <div class="rounded-2xl border border-[var(--outline-variant)]/30 bg-[var(--surface)] overflow-hidden shadow-sm flex flex-col group hover:shadow-md transition-shadow">
                  <div class="h-32 bg-[var(--surface-container)] relative overflow-hidden flex items-center justify-center">
                    {#if isImage}
                      <button
                        type="button"
                        onclick={() => { previewModalImage = file.url; previewCopied = ""; }}
                        class="w-full h-full block cursor-zoom-in group/img"
                        title="点击打开大图预览"
                      >
                        <img
                          src={file.thumbnail || file.url}
                          alt={mediaName(file)}
                          onerror={(e) => {
                            const target = e.currentTarget as HTMLImageElement;
                            if (file.thumbnail && target.getAttribute("src") === file.thumbnail) target.src = file.url;
                            else if (file.fallbackUrl && target.getAttribute("src") !== file.fallbackUrl) {
                              target.src = file.fallbackUrl;
                            }
                          }}
                          class="w-full h-full object-cover group-hover/img:scale-105 transition-transform duration-300"
                          loading="lazy"
                        />
                      </button>
                    {:else if isAudio}
                      <div class="flex flex-col items-center gap-1 text-primary p-2 w-full">
                        <span class="text-2xl">🎵</span>
                        <span class="text-[10px] font-mono text-[var(--on-surface-variant)] truncate max-w-[100px]">{file.key.split('.').pop()?.toUpperCase()}</span>
                        <span class="inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded-full bg-[var(--surface-container-high)] text-primary font-semibold">
                          ⏱️ {formatAudioDurationBadge(audioDurations[file.key] ?? file.duration)}
                        </span>
                      </div>
                    {:else}
                      <div class="flex flex-col items-center gap-1 text-[var(--on-surface-variant)]">
                        <span class="text-3xl">📄</span>
                        <span class="text-[10px] font-mono uppercase">{file.key.split('.').pop()}</span>
                      </div>
                    {/if}
                    <span class="absolute top-1 left-1 px-1.5 py-0.5 rounded text-[9px] font-semibold {file.isPreset ? 'bg-secondary/80 text-on-secondary' : 'bg-primary/80 text-on-primary'} backdrop-blur-xs">
                      {file.isPreset ? '预设' : '云端文件'}
                    </span>
                    <span class="absolute bottom-1 right-1 px-1.5 py-0.5 rounded-md bg-black/60 text-white text-[9px] font-mono backdrop-blur-xs">
                      {formatFileSize(estimatedBytes(file))}
                    </span>
                  </div>

                  <div class="p-3 flex-1 flex flex-col justify-between">
                    <div>
                      <div class="flex items-center justify-between gap-1 mb-1">
                        <p class="text-xs font-semibold text-[var(--on-surface)] truncate" title={mediaName(file)}>
                          {mediaName(file)}
                        </p>
                        {#if editor}
                          <button
                            type="button"
                            onclick={() => renaming = file}
                            disabled={mediaLoading || (file.isPreset && presetError)}
                            data-rename-media
                            class="p-1 text-[var(--on-surface-variant)] hover:text-primary rounded hover:bg-[var(--surface-container)] shrink-0 transition-colors"
                            title={at.library.rename} aria-label={at.library.rename + " · " + mediaName(file)}
                          >
                            <svg class="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"/></svg>
                          </button>
                        {/if}
                      </div>
                      {#if editor && oldName(file) && oldName(file) !== file.displayName}
                        <button type="button" class="m3-state-layer text-xs text-primary rounded-lg text-left px-2 min-h-10 w-full truncate"
                          disabled={mediaLoading || (file.isPreset && presetError)} onclick={() => renaming = file}>
                          {at.library.previousName} · {oldName(file)}
                        </button>
                      {/if}
                      <p class="text-[10px] text-[var(--on-surface-variant)] font-mono truncate" title={copyPath}>{copyPath}</p>
                      {#if isAudio}
                        <audio
                          controls
                          preload="none"
                          aria-label={file.originalName || file.key}
                          class="w-full mt-2 h-11 rounded"
                          onloadedmetadata={(e) => {
                            const d = (e.currentTarget as HTMLAudioElement).duration;
                            if (d && isFinite(d) && d > 0) {
                              audioDurations = { ...audioDurations, [file.key]: Math.round(d) };
                            }
                          }}
                        >
                          <source src={file.url} />
                          {#if file.fallbackUrl && file.fallbackUrl !== file.url}
                            <source src={file.fallbackUrl} />
                          {/if}
                        </audio>
                      {/if}
                    </div>

                    <div class="mt-3 pt-1 border-t border-[var(--outline-variant)]/10 flex flex-wrap gap-x-2 items-center justify-between text-xs">
                      <button
                        type="button"
                        onclick={() => copyToClipboard(copyPath)}
                        class="min-h-11 text-primary hover:underline text-[11px] font-medium flex items-center gap-1"
                        title="复制站内媒体链接，可粘贴到编辑器中"
                      >
                        <span>📋 复制站内链接</span>
                      </button>
                      {#if !file.isPreset && manager}
                        <button
                          type="button"
                          onclick={() => inspectMedia(file, true)}
                          class="min-h-11 text-primary hover:underline text-[11px] font-medium"
                        >
                          {at.checkReferences}
                        </button>
                        <button
                          type="button"
                          onclick={() => inspectMedia(file, false)}
                          disabled={batchBusy}
                          class="min-h-11 min-w-11 text-error hover:underline text-[11px] font-medium disabled:opacity-40"
                          title={at.removeMedia}
                        >
                          {at.delete}
                        </button>
                      {:else if file.isPreset}
                        <span class="text-[10px] text-[var(--on-surface-variant)]">内置</span>
                      {/if}
                    </div>
                  </div>
                </div>
              {/each}
            </div>
          {:else}
            <div class="p-12 text-center rounded-3xl bg-[var(--surface)] border border-[var(--outline-variant)]/30 space-y-3">
              <span class="text-4xl block">🖼️</span>
              <p class="text-sm font-semibold text-[var(--on-surface)]">暂无匹配的媒体文件</p>
              <p class="text-xs text-[var(--on-surface-variant)]">点击右上角「上传文件到存储桶」，可上传图片、音频及媒体素材</p>
            </div>
          {/if}

          {#if filteredMediaFiles.length > mediaVisibleCount}
            <button type="button" onclick={() => mediaVisibleCount += 100} class="min-h-11 px-5 py-2 rounded-xl bg-primary/10 text-primary">
              显示更多（还有 {filteredMediaFiles.length - mediaVisibleCount} 个）
            </button>
          {/if}

          </section>

          {#if renaming && editor}
            <MediaNameDialog file={renaming} lang={adminLang} legacy={oldName(renaming)}
              onclose={() => renaming = null} onname={renamedMedia} />
          {/if}

          {#if mediaInspection}
            <MediaRemoval objectKey={mediaInspection.key} name={mediaInspection.name}
              bucket={mediaInspection.bucket} inspectOnly={mediaInspection.inspectOnly}
              lang={adminLang} bind:removing={removingMedia}
              onclose={() => mediaInspection = null} onremoved={removedMedia} />
          {/if}

          <!-- Image Lightbox Preview Modal -->
          {#if previewModalImage}
            <dialog use:showModalDialog out:dialogExit aria-label="媒体预览" oncancel={() => (previewModalImage = null)}
              class="media-preview flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
              <button type="button" tabindex="-1" aria-hidden="true" class="fixed inset-0 cursor-default"
                onclick={() => (previewModalImage = null)}></button>
              <div class="relative max-w-4xl max-h-[92dvh] w-full overflow-y-auto flex flex-col items-center">
                <img src={previewModalImage} alt="图片预览" class="max-w-full max-h-[max(42dvh,calc(90dvh-10rem))] object-contain rounded-2xl shadow-2xl border border-white/20" />
                {#if previewCopied}<p role="status" class="mt-2 text-white text-sm">{previewCopied}</p>{/if}
                <div class="mt-4 flex items-center gap-3 flex-wrap justify-center">
                  <button
                    type="button"
                    onclick={async () => { await copyToClipboard(editorMediaPath(previewModalImage!)); previewCopied = errorMsg || successMsg; }}
                    class="min-h-11 flex items-center px-4 py-2 rounded-full bg-white/20 hover:bg-white/30 text-white text-xs font-semibold backdrop-blur-sm transition-all"
                  >
                    📋 复制站内链接
                  </button>
                  <a
                    href={previewModalImage}
                    target="_blank"
                    rel="noreferrer"
                    class="min-h-11 flex items-center px-4 py-2 rounded-full bg-white/20 hover:bg-white/30 text-white text-xs font-semibold backdrop-blur-sm transition-all"
                  >
                    在新标签页打开 ↗
                  </a>
                  <button
                    type="button"
                    onclick={() => (previewModalImage = null)}
                    data-dialog-close class="min-h-11 px-5 py-2 rounded-full bg-white text-black text-xs font-bold hover:bg-white/90 transition-all"
                  >
                    关闭预览
                  </button>
                </div>
              </div>
            </dialog>
          {/if}

        {:else if currentTab === "guide"}
          {#await import("./WritingGuide.svelte")}
            {@render moduleStatus(at.guide)}
          {:then { default: WritingGuide }}
            <WritingGuide lang={adminLang} {copyToClipboard} {moduleStatus} />
          {:catch}
            {@render moduleStatus(at.guide, true)}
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
  .review-count {
    margin-inline-start: auto;
    padding-inline: .35rem;
    min-width: 1.25rem;
    line-height: 1.25rem;
    font-size: .75rem;
    font-weight: 650;
    text-align: center;
    border-radius: 1rem;
    background: var(--error-container);
    color: var(--on-error-container);
  }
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
  .admin-navigation > button {
    transition: background-color var(--m3e-duration-short) var(--m3e-easing-standard),
      color var(--m3e-duration-short), box-shadow var(--m3e-duration-short), scale 100ms;
  }
  .admin-navigation > button:active { scale: .98; }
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
  .media-grid {
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 210px), 1fr));
  }
  .media-input:focus-within {
    outline: 2px solid var(--primary);
    outline-offset: 3px;
  }
  .media-input:has(input:disabled) { opacity: .55; cursor: not-allowed; }
  @media (pointer: coarse), (max-width: 767px) {
    aside > button, .media-panel button, .media-panel .media-input, .media-panel input[type="search"] {
      min-height: 44px;
      min-width: 44px;
    }
    .media-panel input[type="search"] { font-size: 16px; }
    .media-panel button[data-rename-media] { display: grid; place-items: center; }
  }
  @media (max-width: 767px) {
    .admin-navigation { padding: .45rem .75rem; scroll-padding-inline: .75rem; }
    .admin-navigation > :is(button,a) { flex: 0 0 auto; gap: .4rem; padding-inline: .85rem; }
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
