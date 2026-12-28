import type { WritingKind } from "../../../shared/writing-calendar";
import { createLatestRead } from "./latest-read";

type Entry = { id: number; [key: string]: unknown };
type Page = { success: boolean; data?: unknown; before?: unknown; item?: unknown };
type Source = (tab: WritingKind, signal: AbortSignal, before?: number, item?: number) => Promise<Page>;

// Read only authenticated, strictly descending id windows. Never enable
// classification or deletes against an incomplete list or a guest response.
export function createContentListReader(source: Source, timeoutMs = 30_000) {
  const current = createLatestRead();
  async function collect(tab: WritingKind, request: AbortController, item?: number, pending?: Promise<void>) {
    let before: number | undefined;
    const items: Entry[] = [];
    while (!request.signal.aborted) {
      const timeout = setTimeout(() => request.abort(), timeoutMs);
      try {
        // Wait for a pending autosave before reading its personal draft badge.
        if (pending) {
          await pending;
          if (request.signal.aborted) return null;
        }
        const page = await source(tab, request.signal, before, item);
        if (request.signal.aborted || page.success !== true || !Array.isArray(page.data)) return null;
        if (page.item !== item) return null;
        if (item && (page.before !== null || page.data.length > 1 || (page.data.length && page.data[0]?.id !== item))) return null;
        for (const row of page.data) {
          if (!Number.isSafeInteger(row?.id) || row.id < 1 || (before !== undefined && row.id >= before)) return null;
          items.push(row);
          before = row.id;
        }
        if (page.before === null) return items;
        if (!page.data.length || page.before !== before) return null;
      } finally { clearTimeout(timeout); }
    }
    return null;
  }

  function read(tab: WritingKind, commit: (items: Entry[] | null) => void, item?: number, pending?: Promise<void>) {
    return current.read(request => collect(tab, request, item, pending), commit);
  }
  return { read, cancel: current.cancel };
}
