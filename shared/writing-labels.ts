import type { WritingLabels } from "./workbench";

export function cleanLabel(value: string) {
  const label = value.trim().replace(/^[#＃]+/u, "").trim();
  // Keep labels as plain single values. Never use contact details, links or
  // markup as writing examples, even on public posts.
  if (!label || label.length > 64 || /[\p{Cc}\p{Cf}<>{}\[\](),，、@:;：=\\/]/u.test(label)
    || !/[\p{L}\p{N}]/u.test(label) || /\d[\d ()-]{7,}\d/u.test(label)
    || /\b(?:www\.|sk-|[\w-]+\.(?:com|cn|net|org)\b)/i.test(label)) return "";
  return label;
}

export function labelKey(value: string) {
  return value.normalize("NFKC").toLowerCase().replace(/\s+/gu, "");
}

export function matchLabels(category: string, tags: string[], known?: WritingLabels) {
  const one = (value: string, list?: string[]) => {
    const result = cleanLabel(value);
    return list?.find(item => labelKey(item) === labelKey(result)) || result;
  };
  const unique = new Map<string,string>();
  for (const item of tags) {
    const tag = one(item, known?.tags);
    if (tag && tag.length <= 36 && !unique.has(labelKey(tag))) unique.set(labelKey(tag), tag);
  }
  return { category: one(category, known?.categories), tags: [...unique.values()] };
}
