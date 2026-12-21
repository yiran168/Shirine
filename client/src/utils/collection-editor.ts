import { stableEditorMedia } from "./media-library";

/** Only a drop inside this list can reorder it. */
export function moveItem<T>(items: T[], from: number | null, to: number): boolean {
  if (from === null || from === to || !Number.isInteger(from) || !Number.isInteger(to)
      || from < 0 || to < 0 || from >= items.length || to >= items.length) return false;
  const [item] = items.splice(from, 1);
  items.splice(to, 0, item);
  return true;
}

export function categories(items: { category?: string }[], presets: string[] = []) {
  const names = new Set(presets);
  for (const row of items) {
    const name = typeof row.category === "string" ? row.category.trim() : "";
    if (name) names.add(name);
  }
  return [...names];
}

export function collectionSnapshot(items: object[]) {
  return JSON.stringify(items, (_key, value) => typeof value === "string" ? stableEditorMedia(value) : value);
}
