import { MEDIA_LINKS } from "../../../shared/media-references";

export interface MediaFile {
  key: string;
  size: number;
  uploaded: string;
  url: string;
  originalName?: string;
  displayName?: string;
  thumbnail?: string;
  thumbnailBytes?: number;
  fallbackUrl?: string;
  isPreset?: boolean;
  duration?: number;
  httpMetadata?: { contentType?: string };
}

export interface PresetFile extends MediaFile {
  isPreset: true;
  fingerprint: string;
}

export type MediaOrder = "recent" | "oldest" | "name" | "largest";

export function estimatedBytes(file: MediaFile) {
  return (file.size || 0) + (file.thumbnailBytes || 0);
}

export function fileName(file: MediaFile) {
  return file.originalName || file.key.split("/").pop() || file.key;
}

export function mediaName(file: MediaFile) {
  return file.displayName || fileName(file);
}

export function matchesMedia(file: MediaFile, query: string) {
  return [file.displayName, file.originalName, file.key, editorMediaPath(file.url)]
    .some(value => value?.toLowerCase().includes(query));
}

export function namedPresets(presets: MediaFile[], names: Record<string, string>) {
  return presets.map(file => ({ ...file, displayName: Object.hasOwn(names, file.key) ? names[file.key] : undefined }));
}

export function orderMedia(files: MediaFile[], order: MediaOrder, label = mediaName) {
  return [...files].sort((a, b) => {
    const time = (Date.parse(b.uploaded) || 0) - (Date.parse(a.uploaded) || 0);
    const diff = order === "name" ? label(a).localeCompare(label(b), undefined, { numeric: true }) :
      order === "largest" ? estimatedBytes(b) - estimatedBytes(a) : order === "oldest" ? -time : time;
    return diff || a.key.localeCompare(b.key);
  });
}

export function imageAddress(input: string) {
  const url = input.trim();
  if (!/^(?:https:\/\/|\/(?!\/))/i.test(url) || /[\s\\<>"\x00-\x1f]/.test(url) || url.length > 2048) return "";
  try {
    const parsed = new URL(url, "https://shirine.invalid/");
    if (parsed.username || parsed.password) return "";
    return editorMediaPath(url).replaceAll("(", "%28").replaceAll(")", "%29");
  } catch { return ""; }
}

export type UploadSource = File | PresetFile;
export type FailedUpload = { source: UploadSource; error: string };

/** Editors store a stable path. Keep the signed URL for the actual preview. */
export function editorMediaPath(value: string): string {
  return value.replace(/^(\/api\/(?:upload\/)?blob\/[^?#]+)\?expires=\d+(?:&|&amp;)signature=[a-f0-9]{64}$/, "$1");
}

/** Banner settings accept either an array of paths or one path per line. */
export function editorMediaLines(value: unknown, fallback: string): string {
  const text = Array.isArray(value) ? value.join("\n") : typeof value === "string" ? value : fallback;
  return text.split(/\r?\n/).map(editorMediaPath).join("\n");
}

/** The editor can read the stable path through the admin session. Exclude
 * expiring presentation signatures from drafts, diffs and Markdown exports. */
export function stableEditorMedia(value: string): string {
  return value.includes("?expires=") ? value.replace(MEDIA_LINKS, editorMediaPath) : value;
}

export function editorDocument<T extends { content: string; image?: string; videoCover?: string; videos?: {cover:string}[]; description?: string; photos?: string[] }>(doc: T): T {
  const clean = { ...doc, content: stableEditorMedia(doc.content) };
  if (clean.description) clean.description = stableEditorMedia(clean.description);
  if (clean.videoCover) clean.videoCover = editorMediaPath(clean.videoCover);
  if (clean.videos) clean.videos=clean.videos.map(v=>({...v,cover:editorMediaPath(v.cover)}));
  if (clean.image) clean.image = editorMediaPath(clean.image);
  if (clean.photos) clean.photos = clean.photos.map(editorMediaPath);
  return clean;
}

export function sourceName(source: UploadSource) {
  return "key" in source ? source.key : source.name;
}

export function missingPresets(presets: PresetFile[], bucket: MediaFile[]) {
  const known = new Set<string>();
  for (const file of bucket) {
    if (file.isPreset) continue;
    const hash = file.key.match(/(?:^|\/)([a-f0-9]{40})-[a-f0-9]{8}(?:-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})?\.[a-z0-9]+$/i)?.[1];
    if (hash) known.add(hash.toLowerCase() + ":" + file.size);
  }
  return presets.filter(file => !known.has(file.fingerprint + ":" + file.size));
}

async function loadPreset(preset: PresetFile): Promise<File> {
  const response = await fetch(preset.url, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`预设加载失败 (HTTP ${response.status})`);
  const blob = await response.blob();
  if (blob.size !== preset.size || !/^(audio|image)\//.test(blob.type)) {
    throw new Error("预设素材已变更，请刷新后重试。");
  }
  return new File([blob], preset.key.split("/").pop() || preset.key, { type: blob.type });
}

/** Serialize the batch to limit memory, retaining references only for failed items. */
export async function runMediaBatch(
  sources: UploadSource[], destination: string,
  upload: (file: File, destination: string, preset: boolean) => Promise<{ success: boolean; error?: string }>,
  progress: (index: number, name: string) => void,
) {
  const failures: FailedUpload[] = [];
  for (const [index, source] of sources.entries()) {
    progress(index + 1, sourceName(source));
    try {
      const file = "key" in source ? await loadPreset(source) : source;
      const result = await upload(file, destination, "key" in source);
      if (!result.success) throw new Error(result.error || "上传失败");
    } catch (err) {
      failures.push({ source, error: err instanceof Error ? err.message : "上传失败" });
    }
  }
  return failures;
}

export function mergeMediaFiles(uploads: MediaFile[], presets: MediaFile[]): MediaFile[] {
  const unique = new Map(uploads.map(file => [file.key, { ...file, isPreset: false }]));
  const sorted = [...unique.values()].sort((a, b) =>
    (Date.parse(b.uploaded) || 0) - (Date.parse(a.uploaded) || 0) || a.key.localeCompare(b.key));
  return [...sorted, ...presets.map(file => ({
    ...file, isPreset: true, url: file.fallbackUrl || file.url,
  }))];
}

/** R2 lists by key, not upload date. Follow every cursor before declaring the catalog complete. */
export async function collectMediaPages(
  list: (cursor?: string, signal?: AbortSignal) => Promise<{ success: boolean; objects?: MediaFile[]; cursor?: string | null; error?: string }>,
  publish: (files: MediaFile[], complete: boolean) => void,
  signal: AbortSignal,
): Promise<void> {
  const files = new Map<string, MediaFile>();
  const cursors = new Set<string>();
  let cursor: string | undefined;
  do {
    const result = await list(cursor, signal);
    if (signal.aborted) return;
    if (!result.success || !Array.isArray(result.objects)) throw new Error(result.error || "媒体列表加载失败");
    for (const file of result.objects) files.set(file.key, file);
    const next = result.cursor || undefined;
    if (next && cursors.has(next)) throw new Error("媒体分页返回重复游标，请刷新重试");
    publish([...files.values()], !next);
    if (next) cursors.add(next);
    cursor = next;
  } while (cursor && !signal.aborted);
}
