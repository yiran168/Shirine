import { contentRowBudget, fitsContentRow } from "../../../shared/content-size";

// Keep UTF-16 offsets for HTMLTextAreaElement.setSelectionRange. A compact
// array bounds memory even for single-character searches in very long posts.
export function matchesOf(text: string, query: string) {
  if (!query) return new Uint32Array(0);
  let count = 0,
    at = 0;
  while ((at = text.indexOf(query, at)) !== -1) {
    count++;
    at += query.length;
  }
  const matches = new Uint32Array(count);
  for (let index = 0, from = 0; index < count; index++) {
    const hit = text.indexOf(query, from);
    matches[index] = hit;
    from = hit + query.length;
  }
  return matches;
}

export function replaceLiteral(text: string, find: string, withText: string, index?: number) {
  const matches = matchesOf(text, find);
  if (
    !matches.length ||
    (index !== undefined && (!Number.isInteger(index) || index < 0 || index >= matches.length))
  )
    return;
  const start = matches[index ?? 0];
  const count = index === undefined ? matches.length : 1;
  // Check projected length before allocating any result. A replacement can be
  // much longer than the needle. Treat dollar signs literally in either mode.
  if (text.length + (withText.length - find.length) * count > contentRowBudget) return;
  const result =
    index === undefined
      ? text.replaceAll(find, () => withText)
      : text.slice(0, start) + withText + text.slice(start + find.length);
  return fitsContentRow({ result }) ? { result, count, start, end: start + withText.length } : undefined;
}
