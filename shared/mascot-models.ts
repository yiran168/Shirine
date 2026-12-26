export type MascotModel = { name: string; url: string };
export const defaultMascotModel = "/pio/models/NOIR/noir.model3.json";
export const mascotSampleCredit = "This content uses sample data owned and copyrighted by Live2D Inc.";

// Use the official 5-r.5 sample manifests at an immutable revision. These are
// optional external addresses. NOIR stays local, including on new installs.
const examples = "https://cdn.jsdelivr.net/gh/Live2D/CubismWebSamples@ed1e0b714826d92469b9e51cacc3346f4e393f03/Samples/Resources/";
const hiyori = examples + "Hiyori/Hiyori.model3.json";
const mao = examples + "Mao/Mao.model3.json";

export function defaultMascotLibrary(): MascotModel[] {
  return [
    { name: "NOIR", url: defaultMascotModel },
    { name: "Hiyori", url: hiyori },
    { name: "Mao", url: mao },
  ];
}

// Only these two versioned manifests have a fixed texture layout. Do not
// infer paths for custom models or URLs supplied through the settings form.
export function sampleTextureFiles(url: string) {
  if (url === mao) return ["Mao.2048/texture_00.png"];
  if (url === hiyori) return ["Hiyori.2048/texture_00.png", "Hiyori.2048/texture_01.png"];
  return [];
}

// Static first frames use the same transparent 280 × 360 canvas as the
// renderer. Keep previews tied to exact URLs, never a user-defined name.
export function mascotPreview(url: string) {
  if (url === defaultMascotModel) return {
    src: "/pio/models/NOIR/noir-preview.webp", bounds: { x: 68, y: 138, width: 156, height: 156 },
  };
  if (url === mao) return {
    src: "/pio/models/mao-preview.webp", bounds: { x: 20, y: 30, width: 184, height: 322 },
  };
  if (url === hiyori) return {
    src: "/pio/models/hiyori-preview.webp", bounds: { x: 88, y: 28, width: 104, height: 324 },
  };
}

export function isMascotSample(url: string) {
  return url === hiyori || url === mao;
}

// Only retire exact, previously shipped 403/404 paths. A user may have a
// working Shizuku/Koharu hosted elsewhere with the very same display name.
const removed = new Set([
  "https://cdn.jsdelivr.net/gh/fghrsh/live2d_api/model/shizuku/index.json",
  "https://cdn.jsdelivr.net/gh/fghrsh/live2d_api/model/koharu/index.json",
  "https://fastly.jsdelivr.net/gh/evpt/live2d-models/hiyori/hiyori.model3.json",
]);

/** A manifest is public and is loaded by the reader's browser, never proxied
 * by the Worker. Do not publish signed storage URLs, credentials or API paths. */
export function mascotPath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const path = value.trim();
  if (!path || path.length > 2048 || /[\x00-\x1f\\#]/.test(path) || removed.has(path)) return null;
  const local = /^\/(?!\/)/.test(path);
  if (!local && (!/^https:\/\/[^/]/i.test(path) || /^https:\/\/[^/?]*@/i.test(path))) return null;
  try {
    const url = new URL(path, "https://blog.invalid");
    if (url.username || url.password || !/\.json$/i.test(url.pathname)) return null;
    const decoded = decodeURIComponent(url.pathname);
    if (local && (/^\/(?:api(?:\/|$)|\/)/i.test(decoded) || /[\\?#]/.test(decoded))) return null;
    if (url.search && !/^\?(v|version|rev)=[a-z0-9_.-]{1,80}$/i.test(url.search)) return null;
    if (!local && /(^localhost$|\.localhost$|\.local$|\.r2\.cloudflarestorage\.com$|^\[|^\d+\.\d+\.\d+\.\d+$)/i.test(url.hostname.replace(/\.+$/, ""))) return null;
    return path;
  } catch { return null; }
}

export function readMascotLibrary(value: unknown): MascotModel[] {
  if (!Array.isArray(value)) return defaultMascotLibrary();
  const entries = new Map<string, string>([[defaultMascotModel, "NOIR"]]);
  let retired = false;
  for (const row of value) {
    if (typeof row?.url !== "string") continue;
    const url = row.url.trim();
    if (removed.has(url)) { retired = true; continue; }
    if (url && !entries.has(url)) entries.set(url, typeof row.name === "string" ? row.name.trim() || url : url);
  }
  if (retired) {
    for (const item of defaultMascotLibrary()) if (!entries.has(item.url)) entries.set(item.url, item.name);
  }
  return Array.from(entries, ([url, name]) => ({ name, url }));
}

export function mascotLibraryIssue(rows: unknown): "name" | "path" | "duplicate" | null {
  if (!Array.isArray(rows)) return "path";
  const urls = new Set();
  for (const row of rows) {
    if (typeof row?.name !== "string" || !row.name.trim()) return "name";
    const path = mascotPath(row.url);
    if (!path) return "path";
    if (urls.has(path)) return "duplicate";
    urls.add(path);
  }
  return null;
}
