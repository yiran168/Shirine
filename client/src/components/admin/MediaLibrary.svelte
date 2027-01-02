<script lang="ts">
  import { imageDefaults, prepareImage, type ImageOptions } from "@utils/batch-image";
  let process=$state({...imageDefaults});
  const recipes=new WeakMap<File,ImageOptions>();
  import { batchHistory, duplicateImages, localImageIdentity, settleMediaReceipts } from "@utils/media-duplicates";
  import { MediaSelectionQueue, needsMediaCatalog } from "@utils/media-selection";
  import { transfersText } from "@i18n/transfers";
  import { fileManifest, type TransferUI } from "@services/resumable";
  import { audioSizeLimit } from "../../../../shared/audio-format";
  import { imageLimit } from "../../../../shared/image-type";
  import { digest } from "../../../../shared/transfer";
  import { untrack } from "svelte";
  import { workspaceText } from "@i18n/workspace";
  import { browserStorage } from "@utils/browser-storage";
  import { dialogExit, showModalDialog } from "@utils/modal-dialog";
  import {
    estimatedBytes, collectMediaPages, editorMediaPath, matchesMedia, mediaName, namedPresets, mergeMediaFiles, missingPresets, orderMedia, runMediaBatch, sourceName, type MediaOrder,
    type MediaFile, type PresetFile, type UploadSource, type FailedUpload,
  } from "@utils/media-library";
  import UrlTransfer from "./UrlTransfer.svelte";
  import MediaReplacement from "./MediaReplacement.svelte";
  import { mediaUpgradeText } from "@i18n/mediaUpgrade";
  import MediaRemoval from "./MediaRemoval.svelte";
  import MediaNameDialog from "./MediaNameDialog.svelte";
  import StoragePicker from "./StoragePicker.svelte";
  import { getAdminText } from "@i18n/adminI18n";
  import { workspace } from "./workspace-context";
  const { mediaApi, storage: { storageChoices } } = workspace();

  let { active, actor, adminLang, manager, editor, mediaStorage = $bindable(), uploadFile, copyToClipboard,
    showMessage, errorMsg, successMsg }: {
    active: boolean;
    actor:number;
    adminLang: string;
    manager: boolean;
    editor: boolean;
    mediaStorage: string;
    uploadFile: (file: File, destination: string, transfer?:TransferUI) => Promise<{ success: boolean; key?:string; error?: string }>;
    copyToClipboard: (text: string) => Promise<void>;
    showMessage: (message: string, isError?: boolean) => void;
    errorMsg: string;
    successMsg: string;
  } = $props();
  const at = $derived(getAdminText(adminLang));
  const tx=$derived(transfersText(adminLang));
  const levels = $derived(workspaceText(adminLang));
  const PRESET_MEDIA = __SHIRINE_PRESET_MEDIA__;

  let mediaCanUpload = $state(false);
  const queued = new MediaSelectionQueue();
  const selection = $derived(queued.get(mediaStorage, actor));
  export function changeMediaStorage() {
    queued.pause();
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
    if (active && mediaStorage) void loadMediaLibrary();
  }
  let bucketFiles = $state.raw<MediaFile[]>([]);
  let presetLabels = $state.raw<Record<string, string>>({});
  let presetError = $state(false);
  const mediaFiles = $derived([...bucketFiles, ...namedPresets(PRESET_MEDIA, presetLabels)]);
  let mediaVisibleCount = $state(100);
  const duplicates=$derived(duplicateImages(bucketFiles));
  let mediaFilter = $state<"duplicates" | "all" | "image" | "audio" | "preset" | "uploaded">("all");
  let mediaSearch = $state("");
  export function findFile(key:string){
    const bucket=key.startsWith("_storage/")?key.split("/")[1]:"r2";
    if(bucket!==mediaStorage){mediaStorage=bucket;changeMediaStorage()}
    mediaSearch=key;mediaFilter="all";mediaVisibleCount=100;
    document.getElementById("media-find")?.focus();
  }
  let mediaOrder = $state<MediaOrder>("recent");
  let mediaUploading = $state(false);
  let mediaInspection = $state<{ key: string; name: string; destination: string; bucket: string; inspectOnly: boolean } | null>(null);
  let removingMedia = $state(false);
  let previewModalImage = $state<string | null>(null);
  let previewCopied = $state("");
  const upgrade=$derived(mediaUpgradeText(adminLang));
  let importing=$state(false), savingLink=$state(false), replacing=$state(false);
  let replacement=$state.raw<MediaFile|null>(null);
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
    if (mediaFilter === "duplicates") return list.filter(f=>duplicates.index.has(f.key))
      .sort((a,b)=>duplicates.index.get(a.key)!-duplicates.index.get(b.key)!);
    return mediaOrder === "recent" ? list : orderMedia(list, mediaOrder);
  });

  const unusedSize = $derived(unused ? filteredMediaFiles.reduce((sum,f) => sum + estimatedBytes(f),0) : 0);
  const hasLocalNames = $derived(mediaFiles.some(f => oldName(f) && oldName(f) !== f.displayName));
  const totalMediaStorageBytes = $derived(bucketFiles.reduce((acc, f) => acc + (f.size || 0) + (f.thumbnailBytes || 0), 0));

  let uploadsDuringMediaLoad = new Map<string, MediaFile>();
  export function uploaded(file: MediaFile) {
    clearScan();
    uploadsDuringMediaLoad.set(file.key, file);
    bucketFiles = mergeMediaFiles([...bucketFiles, file], []);
  }

  export function transferring() { return batchBusy || selection?.state === "waiting" || removingMedia || savingLink || replacing; }
  export function removing() { return removingMedia || savingLink || replacing; }
  export function loading() { return mediaLoading; }
  export function refresh() { if (active && mediaStorage) void loadMediaLibrary(); }

  // Preserve ongoing uploads and per-bucket retry lists between panels,
  // but only keep the active library subscribed to scans and list reads.
  $effect(() => {
    if (!active) return;
    untrack(refresh);
    return () => {
      queued.pause();
      mediaLoadController?.abort();
      mediaLoading = false;
      replacement = mediaInspection = renaming = previewModalImage = null;
      importing = false;
      clearScan();
    };
  });

  // --- Media Library Operations ---
  let mediaLoading = $state(false);
  let mediaLoadError = $state("");
  let mediaLoadController: AbortController | undefined;
  async function loadMediaLibrary() {
    clearScan();
    mediaLoadController?.abort();
    const controller = new AbortController();
    const selectedStorage = mediaStorage;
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
      if (mediaLoadController === controller) {
        mediaLoading = false;
        if (!controller.signal.aborted && selectedStorage === mediaStorage) finishSelection();
      }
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
    if (mediaStorage !== destination || !active) return;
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

  let allowCopies=$state(false), fraction=$state(0), historyToken=$state(0);
  let abortBatch:AbortController|undefined;
  const interrupted=$derived.by(()=>{
    void historyToken;
    return active && !!mediaStorage && !batchBusy && Object.keys(batchHistory(actor,mediaStorage).read()).length>0;
  });
  function forgetHistory() {
    batchHistory(actor,mediaStorage).reset();
    historyToken++;
  }
  type BatchStatus = {
    paused: boolean; done: number; total: number; skipped: number; failures: FailedUpload[];
    receipts?: Map<string, string>;
  };
  let batchResults = $state.raw<Record<string, BatchStatus>>({});
  let batchProgress = $state<{ destination: string; index: number; name: string; total: number } | null>(null);
  let mediaSyncing = $state(false);
  const currentBatch = $derived(batchResults[mediaStorage]);
  const batchBusy = $derived(mediaUploading || mediaSyncing);
  const intakeLocked = $derived(batchBusy || !!selection);

  function clearBatch(destination: string) {
    const next = { ...batchResults };
    delete next[destination];
    batchResults = next;
  }

  function finishSelection() {
    const item = selection;
    if (!item || item.state !== "waiting" || mediaLoading) return;
    const allowed = active && editor && mediaCanUpload && !batchBusy;
    const ready = queued.finish(item, actor, mediaStorage, !allowed ? "paused" : mediaLoadError ? "failed" : "ready");
    if (ready) void submitMedia([...ready.files], false, ready.separate);
  }

  function resumeSelection() {
    if (!active || !editor || !mediaCanUpload || batchBusy || !selection || !queued.retry(selection)) return;
    if (mediaLoadError) void loadMediaLibrary();
    else finishSelection();
  }

  let picker: { actor: number; destination: string } | undefined;
  function handleMediaLibraryUpload(e: Event) {
    const input = e.target as HTMLInputElement;
    const files = Array.from(input.files || []);
    input.value = "";
    const opened = picker;
    picker = undefined;
    if (!files.length || !active || !editor || !actor || !mediaCanUpload || !mediaStorage || intakeLocked) return;
    if (opened && (opened.actor !== actor || opened.destination !== mediaStorage)) {
      showMessage(tx.reselect, true);
      return;
    }
    if ((mediaLoading || mediaLoadError) && needsMediaCatalog(files, allowCopies, interrupted)) {
      queued.add(actor, mediaStorage, files, allowCopies, !!mediaLoadError);
      return;
    }
    void submitMedia(files);
  }

  async function submitMedia(sources: UploadSource[], retry = false, separate = allowCopies) {
    if (!active || !editor || !actor || !mediaStorage || !mediaCanUpload || batchBusy) return;
    const destination = mediaStorage;
    const presets = sources.some(file => "key" in file);
    if (presets && (mediaLoading || mediaLoadError)) {
      showMessage("请先完整加载当前存储桶，再同步预设。", true);
      return;
    }
    const recipe={...process};
    for(const file of sources) if(file instanceof File&&!recipes.has(file)) recipes.set(file,recipe);
    const previous = currentBatch;
    const toSync = new Set(missingPresets(sources.filter((file): file is PresetFile => "key" in file), bucketFiles));
    const pending = sources.filter(source => !("key" in source) || toSync.has(source));
    let skipped = sources.length - pending.length;
    const controller=new AbortController();
    abortBatch=controller;
    const known=new Set(duplicates.known),existing=new Set(bucketFiles.map(file=>file.key));
    const recovery=batchHistory(actor,destination);
    const tracked=recovery.read();
    const account=actor;
    const saved=new Map<string,string>();
    const progress=(value:number)=>{fraction=value;};
    const uploadOne=async(file:File,storage:string,preset:boolean)=>{
      const stopped=()=>controller.signal.aborted || account!==actor;
      if (stopped()) throw new Error(tx.paused);
      if(!preset && recipes.get(file)?.active) {
        file=await prepareImage(file,recipes.get(file)!);
        if (stopped()) throw new Error(tx.paused);
      }
      if (preset || file.size>(file.type.startsWith("audio/")?audioSizeLimit:imageLimit)) return uploadFile(file,storage,{actor:account,signal:controller.signal,progress});
      const identity=!separate && globalThis.crypto?.subtle ? await localImageIdentity(file) : undefined;
      const duplicate=identity && known.has(identity);
      if (duplicate && !Object.keys(tracked).length) { skipped++; return {success:true}; }
      const hash=globalThis.crypto?.subtle && (pending.length>1 || Object.keys(tracked).length)
        ? await digest(new TextEncoder().encode(JSON.stringify(await fileManifest(file,controller.signal))).buffer) : "";
      if (hash && existing.has(tracked[hash]?.key)) { skipped++; saved.set(hash,tracked[hash].key); return {success:true}; }
      if (duplicate) { skipped++; return {success:true}; }
      if (stopped()) throw new Error(tx.paused);
      const result=await uploadFile(file,storage,{actor:account,signal:controller.signal,progress});
      if (stopped() && !result.success) throw new Error(tx.paused);
      if (result.success && result.key) {
        if (identity) known.add(identity);
        if (hash) { recovery.save(hash,result.key); saved.set(hash,result.key); }
      }
      return result;
    };
    mediaSyncing = presets;
    mediaUploading = !presets;
    try {
      const failures = await runMediaBatch(pending, destination, uploadOne, (index, name) => {
        fraction=0;
        batchProgress = { destination, index, name, total: pending.length };
      });
      const done = sources.length - failures.length - skipped;
      const retained = retry ? [] : (previous?.failures || []).filter(f => !("key" in f.source) || !presets);
      const remaining = [...retained, ...failures];
      const receipts = settleMediaReceipts(recovery, previous?.receipts, saved, retry,
        failures.some(failure => !("key" in failure.source)));
      historyToken++;
      batchResults = { ...batchResults, [destination]: {
        paused: controller.signal.aborted, done, total: sources.length - skipped, skipped, failures: remaining, receipts,
      } };
      if (!active || mediaStorage !== destination) return;
      if (done) {
        // Reveal successful uploads even when the list was filtered to presets.
        mediaFilter = "uploaded";
        mediaSearch = "";
        mediaOrder = "recent";
        void loadMediaLibrary();
      }
    } finally {
      abortBatch=undefined;
      batchProgress = null;
      mediaSyncing = false;
      mediaUploading = false;
    }
  }

  function syncPresetsToStorage() {
    void submitMedia(PRESET_MEDIA);
  }
</script>

{#if active}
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
          disabled={!mediaCanUpload || intakeLocked || mediaLoading || !!mediaLoadError}
          onclick={syncPresetsToStorage}
          class="px-4 py-2.5 rounded-full border border-primary/30 text-primary hover:bg-primary/10 text-xs font-semibold shadow-xs flex items-center gap-1.5 transition-all active:scale-98 disabled:opacity-50"
          title="将预设音频和封面同步到当前存储桶，已有副本会跳过"
        >
          <span>{mediaSyncing ? "正在同步预设..." : "☁️ 同步预设至存储桶"}</span>
        </button>
      {/if}
      <StoragePicker lang={adminLang} bind:value={mediaStorage} bind:canUpload={mediaCanUpload} onchange={changeMediaStorage} label={editor ? at.storagePicker.browse : levels.storage} />
      {#if editor}
        <button type="button" class="px-4 min-h-11 text-sm text-primary rounded-full m3-state-layer" disabled={intakeLocked || savingLink}
          aria-expanded={importing} onclick={()=>importing=!importing}>{upgrade.transfer}</button>
        <label class="media-input px-5 py-2.5 rounded-full bg-primary text-on-primary text-xs font-semibold shadow hover:brightness-105 cursor-pointer has-[:disabled]:opacity-50 has-[:disabled]:cursor-not-allowed flex items-center gap-1.5 transition-all active:scale-98">
          <svg class="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"/></svg>
          <span>{mediaUploading ? "正在上传中..." : "上传文件到存储桶"}</span>
          <input
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp,image/gif,image/avif,audio/*,.mp3,.flac,.wav,.ogg,.m4a,.aac"
            disabled={!mediaCanUpload || intakeLocked}
            class="sr-only"
            onclick={() => { picker = { actor, destination: mediaStorage }; }}
            oncancel={() => { picker = undefined; }}
            onchange={handleMediaLibraryUpload}
          />
        </label>
      {/if}
    </div>
  </div>

  {#if editor && mediaStorage}
    <details class="mb-4 rounded-2xl bg-[var(--surface-container-low)] p-4">
      <summary class="cursor-pointer text-sm">图片批量处理 · {process.active ? process.format.toUpperCase()+" / "+process.max+"px" : "保留原件"}</summary>
      <fieldset disabled={intakeLocked} class="flex flex-wrap items-center gap-4 mt-3 text-sm">
        <label><input type="checkbox" bind:checked={process.active}/> 上传前处理</label>
        <label>格式 <select bind:value={process.format}><option value="webp">WebP</option><option value="jpeg">JPEG</option><option value="png">PNG</option></select></label>
        <label>最长边 <select bind:value={process.max}>{#each [512,1024,1600,2048,2560,3840,8192] as px}<option value={px}>{px}px</option>{/each}</select></label>
        {#if process.format!=="png"}<label>质量 {process.quality}% <input type="range" min="45" max="100" bind:value={process.quality}/></label>{/if}
        <label>右下角水印 <input class="p-2 rounded-xl bg-[var(--surface)]" placeholder="可选" maxlength="48" bind:value={process.watermark}/></label>
      </fieldset>
      <p class="text-xs mt-3">静态 JPEG、PNG 和 WebP 在本机重新编码，移除原始定位信息。JPEG 用白色填充透明区域。动图、其他格式和超过 32 MiB 的文件保留原件及元数据。</p>
    </details>
    <div class="mb-4 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-[var(--on-surface-variant)]">
      <label class="inline-flex min-h-11 items-center gap-2 text-[var(--on-surface)]">
        <input type="checkbox" bind:checked={allowCopies} disabled={intakeLocked} class="accent-primary" />{tx.independent}
      </label>
      <span>{tx.hint}</span>
      {#if interrupted && !selection}
        <span class="text-primary">{tx.continueBatch}</span>
        <button type="button" class="m3-state-layer px-3 min-h-10 rounded-full text-primary" onclick={forgetHistory}>{tx.forget}</button>
      {/if}
    </div>
  {/if}
  {#if editor && importing}
    <div class="mb-4 p-4 rounded-2xl bg-[var(--surface-container)]">
      <UrlTransfer lang={adminLang} storage={mediaStorage} bind:busy={savingLink} onstored={()=>refresh()}/>
    </div>
  {/if}
  {#if editor && selection}
    {@const item = selection}
    <div data-media-selection={item.state} class="mb-4 flex flex-wrap items-center gap-2 p-4 rounded-2xl bg-[var(--surface-container)] text-[var(--on-surface)] text-sm">
      <div role="status" class="flex min-w-0 flex-1 basis-60 items-center gap-3">
        {#if item.state === "waiting"}
          <span aria-hidden="true" class="size-5 shrink-0 rounded-full border-2 border-primary/25 border-t-primary motion-safe:animate-spin"></span>
        {/if}
        <div class="min-w-0">
          <p>{(item.state === "waiting" ? tx.waiting : item.state === "failed" ? tx.failedSelection : tx.pausedSelection).replace("{count}", String(item.files.length))}</p>
          <p class="truncate text-xs text-[var(--on-surface-variant)]" dir="auto">{item.files[0].name}</p>
        </div>
      </div>
      <div class="flex flex-wrap items-center gap-1">
        {#if item.state !== "waiting"}
          <button type="button" data-resume-selection disabled={!mediaCanUpload || batchBusy}
            class="m3-state-layer px-4 min-h-11 rounded-full bg-primary text-on-primary disabled:opacity-50"
            onclick={resumeSelection}>{mediaLoadError ? tx.retrySelection : tx.resume}</button>
        {/if}
        <button type="button" data-cancel-selection class="m3-state-layer px-3 min-h-11 rounded-full text-primary"
          onclick={() => queued.cancel(item)}>{tx.cancelSelection}</button>
      </div>
    </div>
  {/if}
  {#if batchProgress && batchProgress.destination === mediaStorage}
    <div role="status" class="mb-4 p-4 rounded-2xl bg-[var(--surface-container)] text-sm">
      <div class="flex items-center gap-2"><span class="grow truncate">正在上传 {batchProgress.index} / {batchProgress.total} · {batchProgress.name}</span>
        {#if !mediaSyncing}<button type="button" class="m3-state-layer px-3 min-h-10 rounded-full text-primary shrink-0" onclick={()=>abortBatch?.abort()}>{tx.pause}</button>{/if}
      </div>
      <progress aria-label="已完成的文件数" class="mt-2 w-full h-2 accent-primary" value={batchProgress.index - 1+fraction} max={batchProgress.total}></progress>
    </div>
  {:else if batchProgress}
    <p role="status" class="mb-4 text-sm">其他存储桶正在上传文件，完成后可继续上传。</p>
  {:else if currentBatch}
    <div class="mb-4 grid gap-2 p-4 rounded-2xl bg-[var(--surface-container)] text-sm">
      <div class="flex flex-wrap gap-2 items-center">
        <span role="status" class="grow">
          {#if currentBatch.total}本次上传成功 {currentBatch.done} / {currentBatch.total}{:else}{tx.allSkipped}{/if}
          {#if currentBatch.skipped} · {tx.skipped} {currentBatch.skipped}{/if}
          {#if currentBatch.failures.length} · 有 {currentBatch.failures.length} 个文件待重试{/if}
        </span>
        {#if currentBatch.failures.length}
          <button type="button" class="px-4 min-h-11 rounded-xl bg-primary text-on-primary disabled:opacity-50"
            disabled={!mediaCanUpload || intakeLocked || mediaLoading || !!mediaLoadError}
            onclick={() => submitMedia(currentBatch.failures.map(item => item.source), true)}>{currentBatch.paused?tx.resume:"只重试失败项"}</button>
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
        <button type="button" aria-pressed={mediaFilter==="duplicates"}
          onclick={()=>{clearScan();mediaFilter="duplicates";mediaVisibleCount=100;}}
          class="m3-state-layer px-2.5 py-1 rounded-lg {mediaFilter==='duplicates'?'bg-primary text-on-primary font-bold':'text-[var(--on-surface-variant)]'}">
          {tx.duplicates} ({duplicates.count})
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
          id="media-find" bind:value={mediaSearch}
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
  {#if mediaFilter==="duplicates"}
    <p class="text-sm mb-3 text-[var(--on-surface-variant)]"><strong class="text-primary">{tx.space} {formatFileSize(duplicates.extra)}</strong> · {tx.review}</p>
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
          {#if mediaFilter==="duplicates"}<div class="text-primary text-xs font-bold px-3 py-2">{tx.group} {duplicates.index.get(file.key)}</div>{/if}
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
                {#if isImage}
                  <button type="button" class="min-h-11 text-primary hover:underline text-[11px] font-medium"
                    disabled={batchBusy} onclick={()=>replacement=file}>{upgrade.replace}</button>
                {/if}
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

  {#if replacement && manager}
    <MediaReplacement lang={adminLang} name={mediaName(replacement)} src={replacement.url}
      original={replacement.key} storage={mediaStorage} bind:busy={replacing} {refresh}
      onclose={()=>replacement=null}/>
  {/if}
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
{/if}

<style>
  .media-grid {
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 210px), 1fr));
  }
  .media-input:focus-within {
    outline: 2px solid var(--primary);
    outline-offset: 3px;
  }
  .media-input:has(input:disabled) { opacity: .55; cursor: not-allowed; }
  @media (pointer: coarse), (max-width: 767px) {
    .media-panel button, .media-panel .media-input, .media-panel input[type="search"], .media-panel select {
      min-height: 44px;
      min-width: 44px;
    }
    .media-panel input[type="search"], .media-panel select { font-size: 16px; max-width: 100%; }
    .media-panel button[data-rename-media] { display: grid; place-items: center; }
  }
</style>
