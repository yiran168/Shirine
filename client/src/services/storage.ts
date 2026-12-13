import { get, writable } from "svelte/store";
import { request } from "./api";

export type StorageChannel = {
  id: string;
  name: string;
  provider: string;
  endpoint: string;
  bucket: string;
  region: string;
  pathStyle: boolean;
  enabled: boolean;
  hasCredentials: boolean;
};

export type StorageConfig = {
  defaultId: string;
  r2Available: boolean;
  channels: StorageChannel[];
};

type StorageState = {
  config: StorageConfig | null;
  loading: boolean;
  error: string;
};

const choices = writable<StorageState>({ config: null, loading: true, error: "" });
export const storageChoices = { subscribe: choices.subscribe };

// Every editor and the settings form share one request for masked channel data.
// A request started before a save must not replace the refreshed catalog.
let pending: Promise<StorageConfig | null> | undefined;
let lastLoaded = 0;
export function loadStorageChoices(refresh = false): Promise<StorageConfig | null> {
  if (!refresh) {
    if (pending) return pending;
    const { config } = get(choices);
    if (config && Date.now() - lastLoaded < 60_000) return Promise.resolve(config);
  }
  choices.update(state => ({ ...state, loading: true, error: "" }));
  const task = request<StorageConfig>("/storage").then(result => {
    if (pending !== task) return null;
    pending = undefined;
    const data = result?.data;
    if (!result?.success || !data || !Array.isArray(data.channels) ||
        typeof data.defaultId !== "string" || typeof data.r2Available !== "boolean") {
      choices.set({ config: null, loading: false, error: result?.error || "无法读取存储桶，请重新加载。" });
      return null;
    }
    lastLoaded = Date.now();
    choices.set({ config: data, loading: false, error: "" });
    return data;
  });
  pending = task;
  return task;
}

export function canUploadTo(config: StorageConfig, id: string) {
  if (id === "r2") return config.r2Available;
  return config.channels.some(channel => channel.id === id && channel.enabled && channel.hasCredentials);
}

// Never substitute a different bucket for the destination shown in the editor.
export async function requireUploadStorage(id: string): Promise<string> {
  if (!id) throw new Error("请先选择上传位置。");
  const config = await loadStorageChoices();
  if (!config) throw new Error(get(choices).error || "存储设置已更新，请重新选择上传位置。");
  if (!canUploadTo(config, id)) throw new Error("当前存储桶无法上传，请选择已启用的存储桶。");
  return id;
}
