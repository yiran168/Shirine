/** Store order and references, never a second copy of localized presets. */
export interface NavigationEntry {
  key: string;
  group?: string;
  name?: string;
  url?: string;
  blank?: boolean;
}

export const baseItems = [
  "home", "archive", "friends", "moments", "anime", "compass", "albums", "more",
  "timeline", "projects", "devices", "skills", "about", "github",
] as const;
export const navGroup = (key: string) => key === "more" || /^group-[\da-z-]{1,48}$/.test(key);
export const navCustom = (key: string) => /^link-[\da-z-]{1,48}$/.test(key);
export function pageKey(slug: string) { return slug === "about" ? "about" : "page-" + slug; }

export type NavigationIssue = "invalid" | "duplicate" | "empty" | "missing" | "address";
export function navigationIssue(value: unknown, published?: Set<string>): NavigationIssue | null {
  if (!Array.isArray(value) || value.length > 200) return "invalid";
  const keys = new Set<string>(), parents = new Set<string>(), used = new Set<string>();
  const destinations = new Set<string>(), names = new Set<string>();
  for (const row of value) {
    if (!row || typeof row.key !== "string" || !row.key || row.key.length > 240 ||
      Object.keys(row).some(key => !["key","group","name","url","blank"].includes(key))) return "invalid";
    const item = row as NavigationEntry;
    if (keys.has(item.key)) return "duplicate";
    keys.add(item.key);
    const group = navGroup(item.key), external = navCustom(item.key);
    if (group) parents.add(item.key);
    if (item.group !== undefined) {
      if (group || typeof item.group !== "string" || !navGroup(item.group)) return "invalid";
      used.add(item.group);
    }
    if (external || (group && item.key !== "more")) {
      if (!item.name || typeof item.name !== "string" || !item.name.trim() || item.name.length > 48 ||
        /[\x00-\x1f\x7f]/.test(item.name)) return "invalid";
      const label = item.name.trim().toLowerCase();
      if (names.has(label)) return "duplicate";
      names.add(label);
    } else if (item.name !== undefined) return "invalid";
    if (external) {
      if (typeof item.url !== "string" || item.url.length > 2048 || !/^https:\/\//i.test(item.url) ||
        /[\s\\\x00-\x1f\x7f]/.test(item.url) || typeof item.blank !== "boolean") return "address";
      try {
        const url = new URL(item.url);
        if (url.protocol !== "https:" || !url.hostname || url.username || url.password) return "address";
        if (destinations.has(url.href)) return "duplicate";
        destinations.add(url.href);
      } catch { return "address"; }
    } else if (item.url !== undefined || item.blank !== undefined) return "invalid";
    if (external || group || baseItems.some(k => k === item.key)) continue;
    if (!item.key.startsWith("page-") || item.key.length <= 5 || (published && !published.has(item.key))) return "missing";
  }
  for (const id of used) if (!parents.has(id)) return "missing";
  for (const id of parents) if (!used.has(id)) return "empty";
  if (value.length && !keys.has("home")) return "missing";
  return null;
}

export function safeNavigation(value: unknown): NavigationEntry[] {
  return navigationIssue(value) ? [] : value as NavigationEntry[];
}

/** The same move operation powers drag, keyboard and touch controls. */
export function moveNavigation(rows: NavigationEntry[], key: string, direction: -1 | 1 | string): NavigationEntry[] {
  const src = rows.find(row => row.key === key);
  if (!src) return rows;
  const same = rows.filter(row => row.group === src.group);
  const dest = typeof direction === "string" ? rows.find(r => r.key === direction) : same[same.indexOf(src) + direction];
  if (!dest || dest === src || (navGroup(src.key) && dest.group)) return rows;
  const copy = rows.slice();
  const from = rows.indexOf(src), to = rows.indexOf(dest);
  copy.splice(from, 1);
  copy.splice(to, 0, { ...src, group: dest.group });
  return copy;
}
