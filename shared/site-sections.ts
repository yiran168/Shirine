/** Lists edited independently in the dashboard. Keep API keys and page routes in sync. */
export const collectionKeys = ["projects", "devices", "skills", "compass", "anime", "timeline"] as const;
export type CollectionKey = (typeof collectionKeys)[number];
export type PageSection = CollectionKey | "friendApplyInfo";

export function isCollectionKey(value: unknown): value is CollectionKey {
  return typeof value === "string" && collectionKeys.some(key => key === value);
}

export function isPageSection(value: unknown): value is PageSection {
  return value === "friendApplyInfo" || isCollectionKey(value);
}

export function pageSection(pathname: string): PageSection | undefined {
  const name = /^\/([^/]+)\/?$/.exec(pathname)?.[1];
  if (name === "friends") return "friendApplyInfo";
  return isCollectionKey(name) ? name : undefined;
}

export function layoutConfigPath(request?: Request) {
  const section = request && pageSection(new URL(request.url).pathname);
  return "/config/site?view=layout" + (section ? "&section=" + section : "");
}

export type CollectionSnapshot<T = Record<string, unknown>> = {
  items: T[];
  version: string;
};

export function isSettingsObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validItem(item: unknown, key: CollectionKey): item is Record<string, unknown> {
  if (!isSettingsObject(item)) return false;
  if (key === "compass" && item.entries != null) {
    return Array.isArray(item.entries) && item.entries.every(isSettingsObject);
  }
  if (key === "anime") {
    return (item.progress == null || isSettingsObject(item.progress))
      && (item.genres == null || (Array.isArray(item.genres) && item.genres.every(t => typeof t === "string")));
  }
  return true;
}

export function isCollectionList(value: unknown, key: CollectionKey): value is Record<string, unknown>[] {
  return Array.isArray(value) && value.every(item => validItem(item, key));
}

/** Older lists may omit optional nested structures. Only supply them in a
 * view model, leaving stored JSON, edit versions and unrelated fields intact. */
export function collectionRows(key: CollectionKey, items: unknown[]) {
  return items.filter(item => validItem(item, key)).map(item => {
    if (key === "compass") return { ...item, entries: item.entries ?? [] };
    if (key !== "anime") return item;
    const progress = isSettingsObject(item.progress) ? item.progress : {};
    return {
      ...item,
      title: item.title ?? item.name ?? "",
      status: item.status ?? "planned",
      genres: item.genres ?? [],
      progress: { ...progress, watched: progress.watched ?? 0, total: progress.total ?? 0 },
    };
  });
}
