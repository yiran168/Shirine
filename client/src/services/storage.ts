import { get, writable } from "svelte/store";
import type { WorkspaceRequest } from "./workspace";

type StorageChoice = {
  id: string;
  name: string;
  enabled: boolean;
  canUpload?: boolean;
};

export type StorageChannel = StorageChoice & {
  provider: string;
  endpoint: string;
  bucket: string;
  region: string;
  pathStyle: boolean;
  hasCredentials: boolean;
};

export type StorageConfig = {
  defaultId: string;
  r2Available: boolean;
  canUpload?: boolean;
  channels: (StorageChoice | StorageChannel)[];
};

type StorageState = {
  config: StorageConfig | null;
  loading: boolean;
  error: string;
};

export function validStorageConfig(data: StorageConfig | undefined): data is StorageConfig {
  if (!data || !Array.isArray(data.channels) || typeof data.defaultId !== "string" ||
      typeof data.r2Available !== "boolean" ||
      (data.canUpload !== undefined && typeof data.canUpload !== "boolean")) return false;
  const ids = new Set(["r2"]);
  for (const channel of data.channels) {
    if (typeof channel?.id !== "string" || !channel.id || ids.has(channel.id) ||
        typeof channel.name !== "string" || typeof channel.enabled !== "boolean" ||
        (channel.canUpload !== undefined && typeof channel.canUpload !== "boolean")) return false;
    ids.add(channel.id);
  }
  return true;
}

export function managedStorage(data: StorageConfig | null): data is Omit<StorageConfig, "channels"> & { channels: StorageChannel[] } {
  return !!data && data.canUpload !== false && data.channels.every(channel => "hasCredentials" in channel);
}

export function canUploadTo(config: StorageConfig, id: string) {
  if (config.canUpload === false) return false;
  if (id === "r2") return config.r2Available;
  // Older Workers only reported credentials to managers. Honor the server's
  // explicit capability when supplied without exposing connection settings.
  return config.channels.some(channel => channel.id === id && channel.enabled &&
    (channel.canUpload ?? ("hasCredentials" in channel && channel.hasCredentials)));
}

export function canReadFrom(config: StorageConfig, id: string) {
  return id === "r2" ? config.r2Available : config.channels.some(channel => channel.id === id);
}

export function createStorageChoices(request: WorkspaceRequest) {
  const choices = writable<StorageState>({ config: null, loading: true, error: "" });
  const storageChoices = { subscribe: choices.subscribe };

  // Every editor and the settings form share one request for masked channel data.
  // A request started before a save must not replace the refreshed catalog.
  let pending: Promise<StorageConfig | null> | undefined;
  let lastLoaded = 0;
  function loadStorageChoices(refresh = false): Promise<StorageConfig | null> {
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
      if (!result?.success || !validStorageConfig(data)) {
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

  // Never substitute a different bucket for the destination shown in the editor.
  async function requireUploadStorage(id: string): Promise<string> {
    if (!id) throw new Error("请先选择上传位置。");
    const config = await loadStorageChoices();
    if (!config) throw new Error(get(choices).error || "存储设置已更新，请重新选择上传位置。");
    if (!canUploadTo(config, id)) throw new Error("当前存储桶无法上传，请选择已启用的存储桶。");
    return id;
  }

  return { storageChoices, loadStorageChoices, requireUploadStorage };
}
