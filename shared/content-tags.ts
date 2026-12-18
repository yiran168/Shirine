/** A tag is also the Svelte key in timelines. Preserve order and spelling,
 * but reject malformed legacy entries and duplicate keys. */
export function contentTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const tags = new Set<string>();
  for (const item of value) {
    if (typeof item === "string" && item.trim()) tags.add(item.trim());
  }
  return [...tags];
}

export function storedTags(json: string | null): string[] {
  try { return contentTags(JSON.parse(json || "[]")); }
  catch { return []; }
}

export function inputTags(text: string) {
  return contentTags(text.split(/[,，]/));
}
