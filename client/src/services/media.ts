import type { WorkspaceRequest } from "./workspace";

export function mediaListPath(cursor?: string, storage?: string) {
  const query = new URLSearchParams({ ...(cursor ? { cursor } : {}), ...(storage ? { storage } : {}) });
  return "/upload?" + query;
}
export function createMediaApi(request: WorkspaceRequest) {
  return {
    usage: (storage: string, keys: string[], signal: AbortSignal) =>
      request("/upload/usage", { method: "POST", body: JSON.stringify({ storage, keys }), signal }),
    presetNames: (signal?: AbortSignal) => request("/upload/preset-names", { signal, cache: "no-store" }),
    rename: (key: string, preset: boolean, name: string, previous: string) =>
      request("/upload/name", { method: "PUT", body: JSON.stringify({ key, preset, name, previous }) }),
    list: (cursor?: string, signal?: AbortSignal, storage?: string) => request(mediaListPath(cursor, storage), { signal }),
    replacements: (key:string,page:number,signal:AbortSignal) =>
      request("/upload/replacement?"+new URLSearchParams({key,page:String(page)}),{signal,cache:"no-store"}),
    references: (key: string, signal?: AbortSignal,page?:number) =>
      request(`/upload/references?${new URLSearchParams({ key,...(page?{page:String(page)}:{}) })}`, { signal, cache: "no-store" }),
    delete: (key: string, revision?: string) => {
      const confirmation = revision ? "?confirmedReferences=" + encodeURIComponent(revision) : "";
      return request(`/upload/${encodeURIComponent(key)}${confirmation}`, { method: "DELETE" });
    },
  };
}
