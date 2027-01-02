<script module lang="ts">
  import { adminPanel, type PanelRetry } from "@utils/admin-panel.svelte";

  const editionCenter = adminPanel("EditionCenter", () => import("./editions/EditionCenter.svelte"));
  const writingList = adminPanel("WritingList", () => import("./WritingList.svelte"));
  const albumPanel = adminPanel("AlbumWorkspace", () => import("./AlbumWorkspace.svelte"));
  const pagePanel = adminPanel("PageWorkspace", () => import("./PageWorkspace.svelte"));
  const friendPanel = adminPanel("FriendWorkspace", () => import("./FriendWorkspace.svelte"));
  const memberPanel = adminPanel("MemberWorkspace", () => import("./MemberWorkspace.svelte"));
  const systemSettings = adminPanel("SystemSettings", () => import("./settings/SystemSettings.svelte"));
  const moderation = adminPanel("DiscussionModeration", () => import("./DiscussionModeration.svelte"));
  const guidePanel = adminPanel("WritingGuide", () => import("./WritingGuide.svelte"));
  const articleStudio = adminPanel("PostStudio", () => import("./PostStudio.svelte"));
  const momentStudio = adminPanel("MomentComposer", () => import("./MomentComposer.svelte"));
  const preflightPanel = adminPanel("PublicationChecks", () => import("./editions/PublicationChecks.svelte"));
  const uploadReview = adminPanel("UploadReview", () => import("./UploadReview.svelte"));
  const markdownImport = adminPanel("MarkdownImport", () => import("./MarkdownImport.svelte"));
  const mediaLibrary = adminPanel("MediaLibrary", () => import("./MediaLibrary.svelte"));
</script>

<script lang="ts">
  import { canEdit, canManage } from "../../../../shared/workspace-access";
  import { workspaceText } from "@i18n/workspace";
  import { saveWriting } from "@utils/writing-save";
  import { postFormFrom } from "@utils/post-review";
  import { getContentText } from "@i18n/adminContent";
  import { showModalDialog } from "@utils/modal-dialog";
  import { panelChange } from "@utils/motion";
  import { cursorSettings } from "@utils/cursor-settings.svelte";
  import type { CursorLabels } from "@i18n/cursor";
  import { onDestroy, onMount, tick } from "svelte";
  import { innerWidth } from "svelte/reactivity/window";
  import { readerPath, writingPage, writingPath, type WritingPage } from "@utils/writing-page";
  import { editorMediaPath, type MediaFile } from "@utils/media-library";
  import {provideChecks} from "./editions/preflight";
  import type PublicationChecks from "./editions/PublicationChecks.svelte";
  import AdminProgress from "./AdminProgress.svelte";
  import WritingPending from "./WritingPending.svelte";
  import type PostStudioComponent from "./PostStudio.svelte";
  import type MomentComposerComponent from "./MomentComposer.svelte";
  import { provideWorkspace } from "./workspace-context";
  import { WritingIndex } from "@utils/writing-index.svelte";
  import { postTags } from "@utils/admin-writing-list";
  import type { PostDocument, MomentDocument, WritingSuggestions } from "../../../../shared/writing";
  import type { WritingKind, WritingFilter } from "../../../../shared/writing-calendar";
  import { createEditorLoad } from "@utils/editor-load";
  import { emptyMoment, momentFormFrom } from "@utils/moment-form";
  import { getUserMenuText } from "@i18n/userMenu";
  import AdminOverview, { type OverviewLink } from "./AdminOverview.svelte";
  import { authStore } from "../../stores/auth";
  import {
    adminApi,
    request as apiRequest,
    uploadFile as uploadMediaFile,
  } from "../../services/api";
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
  let isAdmin = $derived(
    authStore.user && (authStore.user.role === "superadmin" || authStore.user.role === "admin")
  );
  const manager = $derived(canManage(authStore.user));
  const editor = $derived(canEdit(authStore.user));
  const owner = $derived(authStore.user?.role === "superadmin");
  const levels = $derived(workspaceText(adminLang));
  function openComments(target: string, title: string, unanswered = false) {
    if (pendingTransfer) return;
    sourceFilter = { target, title: title?.trim().slice(0, 96) || target };
    commentStart = unanswered ? "unanswered" : "published";
    switchTab("comments");
  }
  const accessible = (tab: TabType) => canOpenTab(tab, manager,editor);
  const editions = $derived(editionEntryText(adminLang));
  const actor = authStore.user?.id ?? null;
  const { writing: api, storage: { requireUploadStorage } } = provideWorkspace(actor);
  const index = new WritingIndex(api.list);
  onDestroy(() => index.cancel());

  function openHit(hit:{kind:string;id:number;title:string;target:string}){
    const {kind,id}=hit;
    if(kind==="media"||kind==="setting"&&manager){
      const tab=kind==="media"?"media":"settings";
      switchTab(tab);
      let tries=0;
      const locate=()=>{
        if(currentTab!==tab)return;
        if(tab==="media"&&library){library.findFile(hit.target);return}
        const node=tab==="settings"&&document.getElementById(hit.target);
        if(!node){if(++tries<55)setTimeout(locate,100);return}
        for(let p=node.parentElement;p;p=p.parentElement)if(p instanceof HTMLDetailsElement)p.open=true;
        node.scrollIntoView({block:"center"});if(node.tabIndex<0)node.tabIndex=-1;node.focus({preventScroll:true});
      };
      void tick().then(locate);return;
    }
    if(kind==="due"){
      switchTab("editions");
      if(currentTab==="editions"){
        let tries=0;
        const showReviews=()=>{
          if(currentTab!=="editions")return;
          const tab=listElement?.querySelector<HTMLButtonElement>("[data-edition=desk]");
          if(tab)tab.click();else if(++tries<45)setTimeout(showReviews,90);
        };
        void tick().then(showReviews);
      }
      return;
    }
    if(kind==="comment"){
      openComments(hit.target,hit.target);
      if(currentTab==="comments"&&sourceFilter?.target===hit.target)sourceFilter={...sourceFilter,locate:id};
      return;
    }
    if(kind==="user"&&manager){
      switchTab("users",true);
      if(currentTab==="users"){userSearch=hit.title;void loadUsers(1,hit.title)}
      return;
    }
    if(kind==="post"||kind==="moment"){
      if(editor)return editEdition(kind,id);
      const list=kind==="post"?"posts":"moments";
      index.reset(list,{search:hit.title.slice(0,50)});switchTab(list);
      return;
    }
    const tab=kind==="album"?"albums":"pages";
    switchTab(tab);
    if(tab!==currentTab)return;
    let checks=0;
    const locate=()=>{
      if(currentTab!==tab||!listElement?.isConnected)return;
      const target=listElement.querySelector<HTMLElement>('[data-find-record="'+kind+'-'+id+'"]');
      if(!target){if(++checks<45)setTimeout(locate,90);return}
      target.scrollIntoView({block:"center"});
      target.focus({preventScroll:true});
    };
    void tick().then(locate);
  }
  function editEdition(kind: "post" | "moment" | "album" | "page", id: number, resume = false) {
    if(kind==="album"||kind==="page"){openHit({kind,id,title:"",target:""});return}
    const tab = kind === "post" ? "posts" : "moments";
    switchTab(tab, true);
    if (currentTab !== tab) return;
    resumeSlot = resume ? (kind === "moment" ? "moment-" : "") + id : "";
    void loadWriting({ kind, id });
  }

  function visitWritingDay(kind: WritingKind, filter: WritingFilter) {
    index.reset(kind, { day: filter });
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
      index.reset("posts", { status: item === "drafts" ? "draft" : item === "posts" ? "all" : item });
      switchTab("posts");
    } else {
      if (item === "moments") index.reset("moments");
      switchTab(item);
    }
  }
  function resumeWriting(slot: string) {
    const moment = slot.startsWith("moment-");
    const key = moment ? slot.slice(7) : slot;
    const tab = moment ? "moments" : "posts";
    switchTab(tab, true);
    if (currentTab !== tab) return;
    resumeSlot = slot;
    void loadWriting({ kind: moment ? "moment" : "post", id: key === "new" ? 0 : Number(key) });
  }

  let postCommentPolicy = $state("public");
  let momentCommentPolicy = $state("public");
  let userPage = $state(1);
  let userSearch = $state("");
  let userQuery = $state("");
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
  let deletingContent = $state(false);
  let importingArticle = $state(false);
  let tagBusy = $state(false);
  const listLocked = $derived(savingContent || deletingContent || tagBusy || signingOut || importingArticle);
  type ContentEditor = "post" | "moment";
  let activeEditor = $state<ContentEditor | null>(null);

  // Writing has its own URL and browser history. The hidden list stays
  // mounted, including search, pagination and keyboard focus on return.
  let writing = $state<WritingPage | null>(writingPage(location.pathname));
  let editingPost = $state.raw<PostDocument | null>(null);
  let postForm = $state(postFormFrom({ id: 0, content: "" }));
  let hints = $state.raw<WritingSuggestions | null>(null);
  const writerLabels = $derived(writing?.kind === "post"
    ? index.ready === "posts" ? index.postLabels : undefined
    : index.ready === "moments" ? index.momentLabels : undefined);
  const writerTags = $derived(hints?.tags ?? writerLabels?.tag.slice(0, 12).map(item => item.name) ?? []);
  const writerCategories = $derived.by(() => {
    const names = hints?.categories ?? writerLabels?.category.map(item => item.name) ?? [];
    return writing?.kind === "post" ? [...new Set(["随笔", "生活", "技术", "设计", ...names])].sort() : names;
  });
  let markdownOpen=$state(false);
  async function openedImport(id:number) {
    markdownOpen=false;
    index.reset("posts");
    await tick();
    if (currentTab==="posts" && !writing) void loadWriting({kind:"post",id});
  }

  let postStudio = $state<PostStudioComponent>();
  let composer = $state<MomentComposerComponent>();

  let tagManagerModalOpen = $state(false);

  let momentForm = $state(emptyMoment());
  let editingMoment = $state.raw<MomentDocument | null>(null);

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
  let libraryOpened = $state(false);
  function changeMediaStorage() { library?.changeMediaStorage(); }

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
    if (tab === "posts" || tab === "moments") return index.load(tab);
    if (isRecordTab(tab)) return refreshRecords();
  }

  $effect(() => {
    if (writing) return;
    // Relabeling a mobile tab or rotating the device can push the active item offscreen.
    const selected = currentTab, language = adminLang, width = innerWidth.current;
    void tick().then(() => {
      if (selected !== currentTab || writing || language !== adminLang || width !== innerWidth.current) return;
      listElement?.parentElement?.querySelector<HTMLElement>('.admin-navigation [aria-current="page"]')
        ?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
    });
  });

  function switchTab(tab: TabType, deferList = false) {
    if (!accessible(tab) || listLocked) return;
    if (currentTab === tab && isRecordTab(tab) && (recordPanel?.changed() || recordPanel?.busy())) return;
    if (currentTab !== tab) {
      if (library?.removing() || commentSending) return;
      if ((currentTab === "settings" || isRecordTab(currentTab)) && editorBusy) return showMessage(at.waitForTransfer, true);
      if (isSavingAllSettings) return showMessage(at.waitForTransfer, true);
      if (settingsChanged() && !window.confirm(at.discardEdits)) return;
      if (currentTab === "comments") { commentStart = "sources"; sourceFilter = undefined; }
      if (currentTab !== "overview") resumeSlot = "";
      if (activeEditor && !closeEditor()) return;
      if (currentTab === "settings" && location.hash === "#ai-service") {
        history.replaceState(history.state, "", location.pathname + location.search);
      }
      document.querySelector<HTMLElement>("[data-admin-scroll]")?.scrollTo({ top: 0, behavior: "instant" });
      index.cancel();
      tagManagerModalOpen = markdownOpen = false;
      reader.cancel();
      quickAlbum = false;
      records = undefined;
      loadingRecords = failedRecords = false;
    }
    if (currentTab === tab && (tab === "settings" || isCollectionKey(tab))) return;
    if (tab === "media") {
      if (currentTab === tab) library?.refresh();
      libraryOpened = true;
    }
    if (tab === "overview" && currentTab === "overview") void overview?.refresh();
    currentTab = tab;
    if (deferList) return;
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

  let writingError = $state("");
  type Studio =
    | { kind: "post"; component: typeof PostStudioComponent }
    | { kind: "moment"; component: typeof MomentComposerComponent };
  let studio = $state.raw<Studio>();
  let writerBundleFailed = $state(false);
  const writerLoad = createEditorLoad<Studio>(
    async kind => kind === "post"
      ? { kind, component: (await articleStudio.open()).default }
      : { kind, component: (await momentStudio.open()).default },
    tools => studio = tools,
    () => writerBundleFailed = true,
  );

  // The document can arrive before its editor code. Retry only the code in
  // that case, keeping the original version, local state and upload session.
  function retryWriting() {
    if (!editor || !writing || listLocked) return;
    if (writerBundleFailed && activeEditor === writing.kind) {
      writerBundleFailed = false;
      writerLoad.open(writing.kind);
    } else {
      void loadWriting(writing, false, openReview);
    }
  }

  // Use only metadata already visible to the authenticated editor. Never
  // show the previous form, a raw excerpt, or a draft from another item.
  const pendingPost = $derived.by(() => {
    if (!editor || writing?.kind !== "post" || !writing.id || writingError || writerBundleFailed) return;
    const id = writing.id;
    const item = activeEditor === "post" && postForm.id === id
      ? postForm : index.ready === "posts" ? index.posts.find(post => post.id === id) : undefined;
    if (!item) return;
    return {
      title: item.title, category: item.category, tags: postTags(item.tags).slice(0, 3),
      hasCover: "hasCover" in item ? item.hasCover : !!item.image,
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

  function returnToList(navigated: boolean, destination?: string | null, savedId?: number) {
    if (!writing) return;
    const id = savedId ?? writing.id;
    const pending = writing.kind === "post" ? postStudio?.pendingDraft() : undefined;
    writerLoad.cancel();
    studio = undefined;
    writing = null;
    writingError = "";
    hints = null;
    if (destination && !navigated) {
      leavingForReader = true;
      window.location.replace(destination);
      return;
    }
    // A direct editor URL has no list yet. A completed edit, review or draft
    // can also change its badges. Refresh once when actually returning there.
    if ((currentTab === "posts" || currentTab === "moments") && !(navigated && writingPage(location.pathname))) {
      void index.refresh(currentTab, id, pending);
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

  async function loadWriting(page: WritingPage, remember = true, review = false) {
    if (!editor || activeEditor || listLocked) return;
    openReview = review;
    showWriting(page, remember);
    writerBundleFailed = false;
    const signal = writerLoad.open(page.kind);
    const { kind, id } = page;
    if (review) resumeSlot = "";
    else if (kind === "post" && id && index.ready === "posts" && index.posts.some(p => p.id === id && p.unpublishedChanges)) {
      resumeSlot = String(id);
    }

    // A failed label request must never block writing. Reuse an already
    // loaded list, but never fetch it just to provide suggestions.
    hints = null;
    if (index.ready !== (kind === "post" ? "posts" : "moments")) {
      void api.suggestions(kind, signal).then(data => {
        if (!signal.aborted) hints = data;
      }).catch(() => {});
    }
    const result = id ? await api.document(page, signal) : null;
    if (signal.aborted) return;
    if (result && !result.ok) {
      writingError = result.reason === "unavailable"
        ? kind === "post" ? copy.readFailure : at.opening.readError
        : copy[result.reason];
      return;
    }
    const source = result?.data;
    if (kind === "post") {
      postCommentPolicy = "public";
      editingPost = source?.kind === "post" ? source : null;
      postForm = postFormFrom(editingPost ?? { id: 0, content: "" });
    } else {
      momentCommentPolicy = "public";
      editingMoment = source?.kind === "moment" ? source : null;
      momentForm = editingMoment ? momentFormFrom(editingMoment) : emptyMoment();
    }
    beginEditor(kind);
  }

  export function readLocation() {
    if (tagBusy || deletingContent || importingArticle) { showMessage(at.waitForTransfer, true); return false; }
    tagManagerModalOpen = markdownOpen = false;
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
      switchTab(tab, true);
      // A cancelled settings prompt or an in-flight save owns this screen.
      if (currentTab !== tab) return false;
    }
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
      writerLoad.cancel();
      window.removeEventListener("keydown", cancelLoading);
    };
  });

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
    if (!destination && currentTab==="overview") void overview?.refresh();
  }

  let checkPanel=$state<PublicationChecks>();
  let checkModule=$state.raw<typeof import("./editions/PublicationChecks.svelte")>();
  const check=provideChecks(async input=>{
    try {
      checkModule ??= await preflightPanel.open();
      await tick();
      if (!checkPanel) return false;
      return await checkPanel.check(input);
    } catch {showMessage(copy.readFailure,true);return false;}
  });

  let merging = $state.raw<import("@utils/merge-writing").DocumentMerge>();
  function mergeChanges(fields:Record<string,unknown>) {
    if(!merging||!activeEditor||actor!==authStore.user?.id||activeEditor!==merging.remote.kind)return;
    const doc=merging.remote;
    if(doc.kind==="post"){
      editingPost=doc;
      originalContent=JSON.stringify([postFormFrom(doc),postCommentPolicy]);
      Object.assign(postForm,fields);
    }else{
      editingMoment=doc;
      originalContent=JSON.stringify([momentFormFrom(doc),momentCommentPolicy]);
      Object.assign(momentForm,fields);
    }
    merging=undefined;
  }
  async function saveCurrentDocument() {
    if (!activeEditor || !writing || !editor || signingOut) return;
    const entry = activeEditor === "post"
      ? { kind: "post" as const, form: postForm, live: editingPost }
      : { kind: "moment" as const, form: momentForm, live: editingMoment };
    const isPost = entry.kind === "post";
    const current = () => activeEditor === entry.kind && !signingOut && !authStore.reauthorizing &&
      authStore.user?.id === actor && editor && entry.form === (isPost ? postForm : momentForm);
    try {
      const result = await saveWriting(entry, isPost ? postCommentPolicy : momentCommentPolicy, {
        save: api.save, check, current, confirmPrivacy: () => confirm(at.composer.privacyAlert),
      });
      if (!current() || result.status === "cancelled") return;
      if (result.status === "invalid") {
        const issue = result.issue;
        const message = issue === "revision" ? at.opening.readError : issue === "pendingImage" ? at.pendingImage
          : issue === "badVideo" ? at.writing.badVideo : copy[issue];
        return showMessage(message, true);
      }
      if (result.status === "failed") {
        if(result.conflict&&entry.live){
          const [latest,{planMerge}]=await Promise.all([api.document({kind:entry.kind,id:entry.live.id},new AbortController().signal),import("@utils/merge-writing")]);
          if(!current())return;
          if(latest.ok){merging=planMerge(entry.form,entry.live,latest.data);return;}
        }
        return showMessage(result.accessChanged ? copy.accessChanged : result.error || at.inbox.failed, true);
      }

      const cleared = await (isPost ? postStudio : composer)?.complete();
      if (!current()) return;
      const { receipt, draft } = result;
      const destination = cleared && !draft
        ? readerDestination({ kind: entry.kind, id: receipt.id }, receipt.slug) : null;
      const message = !cleared ? copy.savedConflict : draft ? copy.draftSaved :
        isPost ? copy.postPublished : entry.form.id ? copy.momentUpdated : copy.momentPublished;
      showMessage(message, !cleared);
      if (!entry.form.id) index.reset(isPost ? "posts" : "moments");
      finishEditor(false, destination, receipt.id);
      if (!destination && currentTab === "overview") void overview?.refresh();
    } catch {
      if (current()) showMessage(at.inbox.failed, true);
    }
  }

  async function deleteContent(tab: "posts" | "moments", id: number) {
    if (!manager || listLocked || index.ready !== tab || currentTab !== tab) return;
    const post = tab === "posts";
    if (!confirm(editions.confirmTrash)) return;
    deletingContent = true;
    try {
      const res = await api.remove(tab, id);
      if (!res.success) return showMessage(res.error || at.inbox.failed, true);
      showMessage(post ? copy.postDeleted : copy.momentDeleted);
      if (currentTab === tab) void index.refresh(tab, id);
      else void overview?.refresh();
    } catch (err: any) {
      showMessage(err.message || at.inbox.failed, true);
    } finally {
      deletingContent = false;
    }
  }

  // --- Clipboard & Upload Helpers ---
  async function uploadFile(file: File, destination = mediaStorage, transfer?:import("@services/resumable").TransferUI) {
    const bucket = await requireUploadStorage(destination);
    const result = await uploadMediaFile(file, bucket, undefined, { ...transfer, actor: actor ?? 0 });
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
        onUploaded(editorMediaPath(res.url));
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

  const waitingForTab = $derived(loadingRecords || index.busy || (currentTab === "media" && library?.loading()));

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
    originalContent = editorSnapshot(kind);
    activeEditor = kind;
  }

  function editorChanged() {
    return activeEditor !== null && originalContent !== editorSnapshot(activeEditor);
  }

  function finishEditor(navigated = false, destination?: string | null, savedId?: number) {
    editorUploads.end();
    resumeSlot = "";
    if (activeEditor === "post") { postForm.password = ""; editingPost = null; }
    if (activeEditor === "moment") editingMoment = null;
    originalContent = "";
    merging=undefined;
    activeEditor = null;
    returnToList(navigated, destination, savedId);
  }

  function requestExit(navigated: boolean) {
    if (editorBusy) { showMessage(at.waitForTransfer, true); return false; }
    if (editorChanged() && !window.confirm(at.discardEdits)) return false;
    const source = activeEditor === "post" ? editingPost : editingMoment;
    const back = !navigated && writing?.id && source && !source.draft
      ? readerDestination(writing, "slug" in source ? source.slug : undefined) : null;
    const files=editorUploads.end();
    if(manager && files.length) {
      const written=activeEditor==="post"?postStudio?.pendingDraft():composer?.pendingDraft();
      cleanup={files,written,back};
    }
    finishEditor(navigated || !!(cleanup && back), cleanup?null:back);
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

{#snippet assetActions(panel: PanelRetry)}
  <button type="button" data-asset-retry disabled={signingOut}
    class="m3-state-layer min-h-11 rounded-full bg-primary px-5 text-on-primary disabled:opacity-50"
    onclick={panel.retry}>{getUserMenuText(adminLang).retryPanel}</button>
  {#if panel.repeated}
    <button type="button" data-asset-reload disabled={pendingTransfer || isSavingAllSettings || signingOut}
      class="m3-state-layer min-h-11 rounded-full px-5 text-primary disabled:opacity-50"
      onclick={() => location.reload()}>{assetLabels.reload}</button>
  {/if}
{/snippet}

{#snippet pendingDialog(kind: "post" | "album" | "panel", label: string, cancel: () => void, panel?: PanelRetry)}
  <dialog use:showModalDialog data-record-dialog class="admin-modal pending-dialog" data-opening-dialog={kind}
    aria-label={label} oncancel={e => { e.preventDefault(); cancel(); }}>
    <div class="p-4 sm:p-5 flex items-center justify-between flex-wrap gap-3">
      {#if panel}
        <p role="alert">{!panel.repeated ? getUserMenuText(adminLang).networkError : assetLabels.message}</p>
      {:else}
        <AdminProgress {label} {kind}/>
      {/if}
      <div class="flex flex-wrap gap-2 ms-auto">
        <button type="button" data-dialog-close class="m3-state-layer min-h-11 rounded-full px-5 text-primary"
          onclick={() => cancel()}>{at.cancel}</button>
        {#if panel}{@render assetActions(panel)}{/if}
      </div>
    </div>
  </dialog>
{/snippet}

{#snippet moduleStatus(section: string, panel?: PanelRetry)}
  <div class="px-4 py-6 text-sm text-[var(--on-surface-variant)] flex flex-wrap items-center gap-3">
    {#if panel}
      {@const text = getUserMenuText(adminLang)}
      <p role="alert" class="min-w-0 break-words">{section} · {!panel.repeated ? text.networkError : assetLabels.message}</p>
      {@render assetActions(panel)}
    {:else}
      <AdminProgress compact label={at.opening.section.replace("{section}", section)}/>
    {/if}
  </div>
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

    {#if merging && activeEditor}
      {#await import("./MergeReview.svelte") then {default: MergeReview}}
        <MergeReview plan={merging} local={activeEditor==="post"?postForm:momentForm} lang={adminLang} apply={mergeChanges} cancel={()=>merging=undefined}/>
      {/await}
    {/if}
    <!-- Main Admin Layout -->
    <div class="admin-workspace flex-1 flex flex-col md:flex-row min-h-0 overflow-hidden"
      hidden={!!writing} inert={!!writing}>
      <AdminNavigation {currentTab} {manager} {editor} {adminLang} {unreadComments} {navigate} {openHit} select={switchTab} />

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
          <AdminOverview {moduleStatus} {manager} {editor} {owner} {openComments} bind:this={overview} lang={adminLang} name={authStore.user?.nickname || authStore.user?.username || "Shirine"}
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
          {#await editionCenter.open()}
            {@render moduleStatus(editions.workspace)}
          {:then {default:EditionCenter}}
            <EditionCenter {moduleStatus} bind:this={recordPanel} {manager} lang={adminLang} message={showMessage} edit={editEdition} />
          {:catch}
            {@render moduleStatus(editions.workspace, editionCenter)}
          {/await}
        {:else if currentTab === "posts" || currentTab === "moments"}
            {@const tab = currentTab}
            {#if !writing || index.ready === tab || index.busy || index.failed}
              {#await writingList.open()}
                {@render moduleStatus(at[tab])}
              {:then { default: WritingList }}
                <WritingList {index} {tab} {adminLang} {manager} {editor} {errorMsg} {successMsg}
                  {showMessage} {openComments} {pendingDialog} {listPager} locked={listLocked}
                  bind:tagBusy bind:tagManagerModalOpen remove={deleteContent}
                  open={(page, review) => loadWriting(page, true, review)}
                  openImport={() => markdownOpen = true}
                  top={() => listElement?.scrollTo({ top: 0, behavior: "instant" })}/>
              {:catch}
                {@render moduleStatus(at[tab], writingList)}
              {/await}
            {/if}
        {:else if currentTab === "albums"}
          {#await albumPanel.open()}
            {@render moduleStatus(at.albums)}
          {:then { default: Panel }}
            <Panel bind:this={recordPanel} {...recordProps} records={records?.tab === "albums" ? records : undefined}
              {editor} {manager} {openComments} {copyToClipboard} {pendingDialog}
              bind:mediaStorage {changeMediaStorage} {uploadFile} {handleGenericUpload} bind:pendingUploads />
          {:catch}
            {@render moduleStatus(at.albums, albumPanel)}
          {/await}

        {:else if currentTab === "pages"}
          {#await pagePanel.open()}
            {@render moduleStatus(at.pages)}
          {:then { default: Panel }}
            <Panel bind:this={recordPanel} {...recordProps} records={records?.tab === "pages" ? records : undefined}
              {editor} {manager} {owner} {pendingDialog} {pendingUploads} {handleSeedPresets}
              bind:mediaStorage {changeMediaStorage} {uploadWritingFiles} />
          {:catch}
            {@render moduleStatus(at.pages, pagePanel)}
          {/await}

        {:else if currentTab === "friends"}
          {#await friendPanel.open()}
            {@render moduleStatus(at.friends)}
          {:then { default: Panel }}
            <Panel bind:this={recordPanel} {...recordProps} records={records?.tab === "friends" ? records : undefined} />
          {:catch}
            {@render moduleStatus(at.friends, friendPanel)}
          {/await}

        {:else if currentTab === "users"}
          {#await memberPanel.open()}
            {@render moduleStatus(at.users)}
          {:then { default: Panel }}
            <Panel bind:this={recordPanel} {...recordProps} records={records?.tab === "users" ? records : undefined}
              {manager} {owner} {loadUsers} {listPager} query={userQuery} bind:search={userSearch} />
          {:catch}
            {@render moduleStatus(at.users, memberPanel)}
          {/await}

        {:else if isCollectionKey(currentTab)}
          {#key currentTab}
            <CollectionWorkspace bind:this={collections} section={currentTab} lang={adminLang}
              {showMessage} status={moduleStatus} />
          {/key}

        {:else if currentTab === "settings"}
          {#await systemSettings.open()}
            {@render moduleStatus(at.settings)}
          {:then { default: Settings }}
            <Settings bind:this={settings} {adminCursor} {adminLang} {assetLabels} {showMessage} {moduleStatus}
              bind:mediaStorage {changeMediaStorage} {handleGenericUpload} {copyToClipboard}
              {handleSeedPresets} {seeding} uploading={pendingUploads > 0} />
          {:catch}
            {@render moduleStatus(at.settings, systemSettings)}
          {/await}

        {:else if currentTab === "comments"}
          {#await moderation.open()}
            {@render moduleStatus(at.inbox.title)}
          {:then { default: DiscussionModeration }}
            <DiscussionModeration {manager} {editor} bind:sourceFilter lang={adminLang} initial={commentStart} unread={unreadComments} onunread={updateUnread}
              {navigate} bind:drafts={replyDrafts} bind:sending={commentSending} />
          {:catch}
            {@render moduleStatus(at.inbox.title, moderation)}
          {/await}
        {:else if currentTab === "guide"}
          {#await guidePanel.open()}
            {@render moduleStatus(at.guide)}
          {:then { default: WritingGuide }}
            <WritingGuide lang={adminLang} {copyToClipboard} {moduleStatus} />
          {:catch}
            {@render moduleStatus(at.guide, guidePanel)}
          {/await}
        {/if}

        {#if libraryOpened}
          {#await mediaLibrary.open()}
            {#if currentTab === "media"}{@render moduleStatus(at.media)}{/if}
          {:then { default: Library }}
            <Library bind:this={library} active={currentTab === "media"} {adminLang} {manager} {editor}
              bind:mediaStorage actor={actor ?? 0} {uploadFile} {copyToClipboard} {showMessage} {errorMsg} {successMsg} />
          {:catch}
            {#if currentTab === "media"}{@render moduleStatus(at.media, mediaLibrary)}{/if}
          {/await}
        {/if}
      </main>
    </div>

  {#if writing && editor}
    <main class="writing-page" data-writing-page={writing.kind} aria-label={title}>
      {#if writingError || !activeEditor || !studio || studio.kind !== writing.kind}
        <WritingPending lang={adminLang} kind={writing.kind} {title} post={pendingPost}
          author={authStore.user?.nickname || authStore.user?.username || "Shirine"}
          avatar={authStore.user?.avatar || "/assets/avatars/frieren.webp"}
          reading={!activeEditor && !!writing.id} close={closeEditor}
          error={writerBundleFailed ? getUserMenuText(adminLang).networkError : writingError}
          assetError={writerBundleFailed} retry={retryWriting}
          retryLabel={writerBundleFailed ? getUserMenuText(adminLang).retryPanel : getUserMenuText(adminLang).retry}
          reloadLabel={writerBundleFailed && (writing.kind === "post" ? articleStudio : momentStudio).repeated
            && !pendingTransfer && !signingOut ? assetLabels.reload : ""}/>
      {:else if studio.kind === "post"}
        {@const PostStudio = studio.component}
        <PostStudio live={editingPost} {manager} {openReview} onreview={reviewStatus} onapprove={publishedReview}
          onreviewbusy={value => reviewingPost=value} liveToken={editingPost && !editingPost.draft ? editingPost.editToken ?? "" : ""} resume={resumeSlot === String(postForm.id || "new")} bind:this={postStudio} lang={adminLang} bind:form={postForm} bind:policy={postCommentPolicy}
          bind:storage={mediaStorage} changeStorage={changeMediaStorage} upload={uploadWritingFiles}
          busy={editorBusy} saving={savingContent || signingOut} savedPassword={!!editingPost?.requiresPassword}
          categories={writerCategories} tags={writerTags.map(name => ({ name }))} error={errorMsg} message={successMsg}
          onclose={closeEditor} onsave={() => submitContent(saveCurrentDocument)} />
      {:else}
        {@const MomentComposer = studio.component}
        <MomentComposer categories={writerCategories} tags={writerTags} resume={resumeSlot === "moment-" + (momentForm.id || "new")} bind:this={composer} bind:form={momentForm} bind:policy={momentCommentPolicy}
          lang={adminLang} bind:storage={mediaStorage} changeStorage={changeMediaStorage} upload={uploadWritingFiles}
          busy={editorBusy} saving={savingContent || signingOut} message={errorMsg} avatar={authStore.user?.avatar || ""}
          name={authStore.user?.nickname || authStore.user?.username || "Shirine"} onclose={closeEditor}
          onsave={() => submitContent(saveCurrentDocument)} />
      {/if}
    </main>
  {/if}

  {#if cleanup && manager}
    {#await uploadReview.open()}
      {@render pendingDialog("panel", at.media, closeUploadReview)}
    {:then { default: UploadReview }}
      <UploadReview lang={adminLang} files={cleanup.files} written={cleanup.written} onclose={closeUploadReview}/>
    {:catch}
      {@render pendingDialog("panel", at.media, closeUploadReview, uploadReview)}
    {/await}
  {/if}

  {#if quickAlbum && currentTab === "overview" && editor}
    {#await albumPanel.open()}
      {@render pendingDialog("album", at.opening.album, closeQuickAlbum)}
    {:then { default: Album }}
      <Album {...recordProps} bind:this={recordPanel} quickClose={closeQuickAlbum}
        {editor} {manager} {openComments} {copyToClipboard} {pendingDialog}
        bind:mediaStorage {changeMediaStorage} {uploadFile} {handleGenericUpload} bind:pendingUploads />
    {:catch}
      {@render pendingDialog("album", at.albums, closeQuickAlbum, albumPanel)}
    {/await}
  {/if}

  {#if markdownOpen && editor}
    {#await markdownImport.open()}
      {@render pendingDialog("post", at.opening.markdown, () => markdownOpen = false)}
    {:then {default:MarkdownImport}}
      <MarkdownImport lang={adminLang} bind:busy={importingArticle} bind:storage={mediaStorage} changeStorage={changeMediaStorage}
        upload={uploadFile} open={openedImport} close={()=>markdownOpen=false}/>
    {:catch}
      {@render pendingDialog("post", at.composer.importMarkdown, () => markdownOpen = false, markdownImport)}
    {/await}
  {/if}


<style>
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
