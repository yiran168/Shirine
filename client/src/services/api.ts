/**
 * Shirine Client API Service
 * Centralized API client for communicating with Cloudflare Workers backend.
 */

import { collectWindows } from "../utils/content-window";
import { imageLimit } from "../../../shared/image-type";
import { partBytes } from "../../../shared/transfer";
import type { TransferUI } from "./resumable";
import { audioSizeLimit, streamAudioAt } from "../../../shared/audio-format";

import type { Replacement, ReplacementResult } from "../../../shared/media-references";
import { normalizeApiUrl } from "./api-url";
import { trackUpload } from "./session-uploads";
export { normalizeApiUrl };

export function getAuthKey(request?: Request): string {
  if (!request) return "anon";
  const auth = request.headers.get("authorization");
  if (auth && auth.trim()) return auth.trim();
  const cookie = request.headers.get("cookie");
  if (cookie) {
    const match = cookie.match(/(?:^|;\s*)shirine_token=([^;]+)/);
    if (match && match[1]) {
      return `token:${match[1]}`;
    }
  }
  return "anon";
}

export function getApiBase(): string {
  let base = "";
  if (typeof window !== "undefined") {
    // Keep auth, password grants and protected media on the frontend origin.
    // The Pages proxy/service binding forwards these requests to the Worker.
    base = "/api";
  } else {
    base = import.meta.env.PUBLIC_API_URL || "http://localhost:11498/api";
  }
  return normalizeApiUrl(base) || (typeof window !== "undefined" ? "/api" : "http://localhost:11498/api");
}

export const API_BASE = getApiBase();

// The same-origin API sets an HttpOnly cookie. Cross-tab listeners only need a
// change notification, never a copy of the session credential.
export const SESSION_EVENT_KEY = "shirine-session-change";
function sessionChanged() {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem("shirine_token");
    localStorage.setItem(SESSION_EVENT_KEY, crypto.randomUUID());
  } catch { /* Preferences may be disabled independently of cookies. */ }
}

// Only initial hydration can take a response started by the document head.
// All later reads (including history restores) always contact the server.
type InitialRead = (path: string) => Promise<Response | null> | undefined;
function initialRead(path: "/auth/me" | "/auth/setup/status") {
  if (typeof window === "undefined") return;
  const take = (window as unknown as Record<symbol, InitialRead>)[Symbol.for("shirine.initial-session")];
  return take?.(path);
}

export function request<T = any>(endpoint: string, options: RequestInit = {}) {
  return send<T>(endpoint, options);
}

async function send<T = any>(
  endpoint: string,
  options: RequestInit = {},
  started?: Promise<Response | null>,
): Promise<{ success: boolean; data?: T; error?: string; [key: string]: any }> {
  const base = getApiBase().replace(/\/$/, "");
  const url = `${base}${endpoint.startsWith("/") ? endpoint : "/" + endpoint}`;

  const headers: Record<string, string> = {
    ...(options.body ? { "Content-Type": "application/json" } : {}),
    "X-Shirine-Session": "cookie",
    ...(options.headers as Record<string, string>),
  };

  try {
    const res = (started && await started) || await fetch(url, {
      ...options,
      headers,
      credentials: "include",
    });

    const text = await res.text();
    let data: any = null;
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      let userFriendlyError = "服务器返回了非预期响应";
      if (text.includes("<!DOCTYPE") || text.includes("<html")) {
        if (res.status === 404) {
          userFriendlyError = "后端 API 端点不存在 (404)，请检查 Worker 部署或 PUBLIC_API_URL 配置";
        } else {
          userFriendlyError = `后端返回了 HTML 页面而非 JSON 数据 (${res.status})，请检查 PUBLIC_API_URL 环境变量配置`;
        }
      } else if (res.status === 404) {
        userFriendlyError = "后端 API 端点不存在 (404)，请检查 Worker 部署或 PUBLIC_API_URL 配置";
      } else if (res.status === 502 || res.status === 503) {
        userFriendlyError = `无法连接到后端服务 (${res.status})，请检查后端 Worker 状态及 PUBLIC_API_URL 环境变量`;
      } else if (text.includes("Worker exceeded resource limits") || res.status === 1102) {
        userFriendlyError = "Cloudflare Worker 资源超限 (Error 1102)，请稍后重试";
      } else if (!res.ok) {
        userFriendlyError = `服务器响应异常 (${res.status} ${res.statusText || ""})`.trim();
      }
      return {
        success: false,
        error: userFriendlyError,
        raw: text.slice(0, 300),
      };
    }

    if (data === null || typeof data !== "object") {
      return { success: false, error: "服务器返回了非预期响应", httpStatus: res.status };
    }
    if (!res.ok) {
      return {
        ...data,
        success: false,
        error: data?.error || data?.message || `请求失败 (${res.status})`,
        httpStatus: res.status,
      };
    }

    return data;
  } catch (err: any) {
    if (options.signal?.aborted) return { success: false, error: "请求已取消" };
    console.error("API request failed", err instanceof Error ? err.name : "Unexpected error");
    return { success: false, error: err.message || "网络请求失败，请检查网络连接" };
  }
}

// -------------------------------------------------------------
// Auth API
// -------------------------------------------------------------
export const authApi = {
  initialUser: () => send("/auth/me", { method: "GET", cache: "no-store" }, initialRead("/auth/me")),
  getSetupStatus: () => send<{ needsSetup: boolean }>("/auth/setup/status",
    { method: "GET", cache: "no-store" }, initialRead("/auth/setup/status")),
  setupAdmin: async (body: { username: string; password: string; nickname?: string; setupToken?: string }) => {
    const res = await request("/auth/setup/admin", { method: "POST", body: JSON.stringify(body) });
    if (res.success) sessionChanged();
    return res;
  },
  register: async (body: { username: string; password: string; email?: string; nickname?: string; turnstileToken?: string; registrationMethod?: "email"|"phone"; phone?: string; smsCode?: string; smsChallengeId?: string; emailCode?:string;emailChallengeId?:string }) => {
    const res = await request("/auth/register", { method: "POST", body: JSON.stringify(body) });
    if (res.success) sessionChanged();
    return res;
  },
  login: async (body: { username: string; password: string; turnstileToken?: string }) => {
    const res = await request("/auth/login", { method: "POST", body: JSON.stringify(body) });
    if (res.success) sessionChanged();
    return res;
  },
  me: (options: { signal?: AbortSignal } = {}) =>
    request("/auth/me", { method: "GET", cache: "no-store", signal: options.signal }),
  logout: async () => {
    const res = await request("/auth/logout", { method: "POST" });
    if (res.success) sessionChanged();
    return res;
  },
  logoutAll: async () => {
    const res = await request("/auth/logout-all", { method: "POST" });
    if (res.success) sessionChanged();
    return res;
  },
};

// -------------------------------------------------------------
// User & Check-in API
// -------------------------------------------------------------
export const userApi = {
  checkin: (viewer: number) => request("/user/checkin", { method: "POST", headers: readerHeaders(viewer) }),
  getHistory: (viewer: number) => request("/user/history", { cache: "no-store", headers: readerHeaders(viewer) }),
  updateProfile: async (body: { expectedUserId?: number; nickname?: string; avatar?: string; newPassword?: string; oldPassword?: string }) => {
    const res = await request("/user/profile", { method: "PUT", body: JSON.stringify(body) });
    if (res.success && body.newPassword) sessionChanged();
    return res;
  },
};

// -------------------------------------------------------------
// Posts API
// -------------------------------------------------------------
export function postEndpoint(key: number | string, action: "" | "/password/verify" | "/unlock" = "") {
  return `/posts/${encodeURIComponent(String(key))}${action}?by=${typeof key === "number" ? "id" : "slug"}`;
}
// A price shown on an open page can become stale before the reader confirms.
export function unlockEndpoint(endpoint: string, displayedCost: number) {
  return endpoint + (endpoint.includes("?") ? "&" : "?") + "cost=" + encodeURIComponent(String(displayedCost));
}
// Send the reader shown by the control, including a signed-out viewer.
// The server still authenticates the request using the current session.
export function readerHeaders(viewer: number | null) {
  return { "X-Shirine-Reader": String(viewer ?? "guest") };
}

function readerAccess(endpoint: typeof postEndpoint) {
  return {
    recheck: (id: number | string, viewer: number | null) =>
      request(endpoint(id), { cache: "no-store", headers: readerHeaders(viewer) }),
    verifyPassword: (id: number | string, password: string, viewer: number | null) =>
      request(endpoint(id, "/password/verify"), {
        method: "POST", headers: readerHeaders(viewer), body: JSON.stringify({ password }),
      }),
    unlock: (id: number | string, cost: number, viewer: number) =>
      request(unlockEndpoint(endpoint(id, "/unlock"), cost), {
        method: "POST", headers: readerHeaders(viewer),
      }),
  };
}

export const postsApi = {
  list: (params?: { page?: number; offset?:number; pageSize?: number; category?: string; tag?: string; search?: string; view?: "metadata" }, signal?: AbortSignal) => {
    const query = new URLSearchParams();
    if (params?.view) query.set("view", params.view);
    if (params?.offset != null) { query.set("window","1"); query.set("offset",String(params.offset)); }
    if (params?.page) query.set("page", String(params.page));
    if (params?.pageSize) query.set("pageSize", String(params.pageSize));
    if (params?.category) query.set("category", params.category);
    if (params?.tag) query.set("tag", params.tag);
    if (params?.search) { query.set("search", params.search); query.set("public", "1"); query.set("snippets", "1"); }
    return request(`/posts?${query.toString()}`, { signal });
  },
  get: (slugOrId: string | number, signal?: AbortSignal) => request(postEndpoint(slugOrId), { signal }),
  ...readerAccess(postEndpoint),
  create: (body: any) => request("/posts", { method: "POST", body: JSON.stringify(body) }),
  update: (id: number, body: any) => request(`/posts/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  delete: (id: number) => request(`/posts/${id}`, { method: "DELETE" }),
};

// -------------------------------------------------------------
// Albums API
// -------------------------------------------------------------
// Numbers come from a resolved record. Strings remain public aliases, which
// may themselves consist of digits. Never charge points against a namesake.
export function albumEndpoint(id: number | string, action: "" | "/password/verify" | "/unlock" = "") {
  return `/albums/${encodeURIComponent(String(id))}${action}${typeof id === "number" ? "?by=id" : ""}`;
}
async function completeList(path: "/pages"|"/albums"|"/moments",signal?:AbortSignal) {
  const result = await collectWindows(offset=>request(offset ? path+"?offset="+offset : path,{signal}));
  return result ?? {success:false, data:[], legal:undefined, linkedPages:[]};
}
export const albumsApi = {
  list: (signal?: AbortSignal) => completeList("/albums", signal),
  get: (id: number | string, signal?: AbortSignal) => request(albumEndpoint(id), { signal }),
  ...readerAccess(albumEndpoint),
  create: (body: any) => request("/albums", { method: "POST", body: JSON.stringify(body) }),
  update: (id: number | string, body: any) => request(`/albums/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  delete: (id: number | string) => request(`/albums/${id}`, { method: "DELETE" }),
  addPhoto: (albumId: number | string, body: { url: string; title?: string; description?: string; sortOrder?: number }) =>
    request(`/albums/${albumId}/photos`, { method: "POST", body: JSON.stringify(body) }),
  deletePhoto: (photoId: number | string) => request(`/albums/photos/${photoId}`, { method: "DELETE" }),
};

// -------------------------------------------------------------
// Moments API
// -------------------------------------------------------------
export const momentsApi = {
  list: (signal?: AbortSignal) => completeList("/moments", signal),
  create: (body: any) => request("/moments", { method: "POST", body: JSON.stringify(body) }),
  update: (id: number, body: any) => request(`/moments/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  delete: (id: number) => request(`/moments/${id}`, { method: "DELETE" }),
};

// -------------------------------------------------------------
// Custom Pages API
// -------------------------------------------------------------
export const pagesApi = {
  list: (signal?: AbortSignal) => completeList("/pages", signal),
  get: (slug: string) => request(`/pages/${slug}`),
  create: (body: any) => request("/pages", { method: "POST", body: JSON.stringify(body) }),
  update: (slug: string, body: any) => request(`/pages/${encodeURIComponent(slug)}`, { method: "PUT", body: JSON.stringify(body) }),
  delete: (id: number, linked = false) => request(`/pages/${id}${linked ? "?confirmLegalPage=" + id : ""}`, { method: "DELETE" }),
};

// -------------------------------------------------------------
// Friends API
// -------------------------------------------------------------
export const friendsApi = {
  list: (signal?: AbortSignal) => request("/friends", { signal }),
  mine: () => request("/friends/mine"),
  resubmit: (id: number, body: {name:string;avatar:string;url:string;desc:string;reviewVersion:number}) =>
    request(`/friends/${id}/resubmit`, { method:"PUT", body:JSON.stringify(body) }),
  apply: (body: { name: string; avatar: string; url: string; desc?: string; owner?: number | null }) =>
    request("/friends/apply", { method: "POST", body: JSON.stringify(body) }),
  create: (body: any) => request("/friends", { method: "POST", body: JSON.stringify(body) }),
  update: (id: number, body: any) => request(`/friends/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  delete: (id: number) => request(`/friends/${id}`, { method: "DELETE" }),
};

// -------------------------------------------------------------
// Configs API
// -------------------------------------------------------------
export const configApi = {
  getSite: (view: "settings" | "friends" | "navigation", signal?: AbortSignal) =>
    request("/config/site?view=" + view, { signal }),
  appearance: (signal?: AbortSignal) => request("/config/appearance", {signal,cache:"no-store"}),
  saveAppearance: (body: {action:"save";name:string;settings:import("../../../shared/appearance-presets").Appearance} | {action:"remove";id:string}) =>
    request("/config/appearance", {method:"PUT",body:JSON.stringify(body)}),
  updateSite: (body: any) => request("/config/site", { method: "PUT", body: JSON.stringify(body) }),
  getSystem: () => request("/config/system"),
  getAdminSystem: (signal?: AbortSignal) => request("/config/system/admin", { signal }),
  updateSystem: (body: any) => request("/config/system", { method: "PUT", body: JSON.stringify(body) }),
};

// -------------------------------------------------------------
// Admin Management API
// -------------------------------------------------------------
export const adminApi = {
  writingCalendar: (week: number | undefined, signal: AbortSignal) =>
    request("/admin/writing-calendar" + (week === undefined ? "" : "?week=" + week), { signal }),
  getStats: (activity = false) => request("/admin/stats" + (activity ? "?activity=1" : "")),
  indexArticles: () => request("/admin/editor/search-index", { method: "POST" }),
  getUsers: (params?: { page?: number; pageSize?: number; search?: string }, signal?: AbortSignal) => {
    const query = new URLSearchParams();
    if (params?.page) query.set("page", String(params.page));
    if (params?.pageSize) query.set("pageSize", String(params.pageSize));
    if (params?.search) query.set("search", params.search);
    return request(`/admin/users?${query.toString()}`, { signal });
  },
  updateUserPoints: (id: number, body: { exactPoints?: number; delta?: number }) =>
    request(`/admin/users/${id}/points`, { method: "PUT", body: JSON.stringify(body) }),
  updateUserRole: (id: number, level: "user" | import("../../../shared/workspace-access").WorkspaceAccess, previous: string) =>
    request(`/admin/users/${id}/role`, { method: "PUT", body: JSON.stringify({
      role: level === "user" ? "user" : "admin", workspaceAccess: level === "user" ? undefined : level, previous,
    }) }),
  updateUserStatus: (id: number, status: "active" | "banned") =>
    request(`/admin/users/${id}/status`, { method: "PUT", body: JSON.stringify({ status }) }),
  deleteUser: (id: number) =>
    request(`/admin/users/${id}`, { method: "DELETE" }),
  seedPresets: (overwrite = false) =>
    request("/admin/seed", { method: "POST", body: JSON.stringify({ overwrite }) }),
};

// -------------------------------------------------------------
// Media Library API (R2 and S3)
// -------------------------------------------------------------
export const mediaApi = {
  usage: (storage: string, keys: string[], signal: AbortSignal) =>
    request("/upload/usage", { method: "POST", body: JSON.stringify({ storage, keys }), signal }),
  presetNames: (signal?: AbortSignal) => request("/upload/preset-names", { signal, cache: "no-store" }),
  rename: (key: string, preset: boolean, name: string, previous: string) =>
    request("/upload/name", { method: "PUT", body: JSON.stringify({ key, preset, name, previous }) }),
  list: (cursor?: string, signal?: AbortSignal, storage?: string) => request(`/upload?${new URLSearchParams({...(cursor?{cursor}:{}),...(storage?{storage}:{})})}`, { signal }),
  replacements: (key:string,page:number,signal:AbortSignal) =>
    request("/upload/replacement?"+new URLSearchParams({key,page:String(page)}),{signal,cache:"no-store"}),
  references: (key: string, signal?: AbortSignal,page?:number) =>
    request(`/upload/references?${new URLSearchParams({ key,...(page?{page:String(page)}:{}) })}`, { signal, cache: "no-store" }),
  delete: (key: string, revision?: string) => {
    const confirmation = revision ? "?confirmedReferences=" + encodeURIComponent(revision) : "";
    return request(`/upload/${encodeURIComponent(key)}${confirmation}`, { method: "DELETE" });
  },
};

// -------------------------------------------------------------
// AI Assistant API
// -------------------------------------------------------------
export const aiApi = {
  getModels: (body?: { apiUrl?: string; apiKey?: string }) =>
    request("/admin/ai/models", { method: "POST", body: JSON.stringify(body || {}) }),
  generate: (body: { prompt: string; systemPrompt?: string; model?: string; apiUrl?: string; apiKey?: string }) =>
    request("/admin/ai/generate", { method: "POST", body: JSON.stringify(body) }),
};

// -------------------------------------------------------------
// Upload API (R2 and S3)
// -------------------------------------------------------------
export async function uploadFile(file: File, storage?: string,
  replacement?: { original:string } & ({ reference:Replacement } | { references:Replacement[]; preview?:Blob }),
  transfer?:TransferUI,
): Promise<{ success:boolean; results?:ReplacementResult[]; url?: string; key?: string; size?: number; type?: string; thumbnail?: string; thumbnailBytes?: number; uploaded?: string; originalName?: string; error?: string }> {
  const recordUpload=trackUpload();
  const audio = file.type.startsWith("audio/");
  if (audio && file.size > audioSizeLimit) return {success:false,error:"音频不能超过 50 MiB"};
  if (!audio && file.size > imageLimit) return {success:false,error:"图片不能超过 10 MiB"};
  const stream = audio && file.size >= streamAudioAt;
  const formData = new FormData();
  if (!stream) formData.append("file", file);
  if (file.type.startsWith("image/")) {
    const preview = replacement && "references" in replacement ? replacement.preview :
      await import("@utils/image-thumbnail").then(module => module.imageThumbnail(file)).catch(() => undefined);
    if (preview) formData.append("thumbnail", preview, "preview.webp");
  }
  if (storage) formData.append("storage", storage);
  if (replacement) {
    formData.append("original",replacement.original);
    if ("references" in replacement) formData.append("references",JSON.stringify(replacement.references));
    else formData.append("reference",JSON.stringify(replacement.reference));
  }

  const base = getApiBase().replace(/\/$/, "");
  const url = `${base}/upload${replacement?"/replacement":""}`;

  try {
    const chunked = !replacement && storage && file.size >= partBytes && typeof window!=="undefined"
      && window.crypto?.subtle && typeof window.crypto.randomUUID==="function";
    const res = chunked ? await (await import("./resumable")).resumeFile(url,file,storage!,formData.get("thumbnail"),
      transfer ?? {actor:0}) : await fetch(url, {
      method: "POST",
      signal: transfer?.signal,
      ...(stream ? {
        body: file,
        headers: {
          "Content-Type": file.type,
          "X-Shirine-Size": String(file.size),
          "X-Shirine-Filename": encodeURIComponent(file.name),
          ...(storage ? {"X-Shirine-Storage": storage} : {}),
        },
      } : { body: formData }),
      ...(replacement && typeof AbortSignal.timeout === "function" ? { signal: AbortSignal.timeout(180_000) } : {}),
      credentials: "include",
    });

    const text = await res.text();
    try {
      const result = text ? JSON.parse(text) : { success:false, error:"Empty response" };
      if (result.success && result.key && !replacement && typeof window!=="undefined") {
        const key:string=result.key;
        const detail={key,name:result.originalName||file.name,
          size:result.size??file.size,storage:key.startsWith("_storage/")?key.split("/")[1]:"r2"};
        recordUpload(detail);
      }
      return result;
    } catch {
      return { success: false, error: `上传失败 (HTTP ${res.status})` };
    }
  } catch (err: any) {
    return { success: false, error: err.message || "Upload failed" };
  }
}
