import { momentsApi, postsApi } from "../services/api";

type Entry = { id: number; [key: string]: unknown };
type Page = { success: boolean; data?: unknown; pagination?: { totalPages?: number; total?: number } };
type Sources = {
  posts: (page: number, signal: AbortSignal) => Promise<Page>;
  moments: (signal: AbortSignal) => Promise<Page>;
};

const sources: Sources = {
  posts: (page, signal) => postsApi.list({ page, pageSize: 500, view: "metadata" }, signal),
  moments: signal => momentsApi.list(signal),
};

// Only one of the two lists is visible. Cancelling must also discard responses
// which already reached the browser before the old request was aborted.
export function createContentListReader(api = sources) {
  let active: AbortController | undefined;

  function cancel() {
    active?.abort();
    active = undefined;
  }

  async function collect(tab: "posts" | "moments", request: AbortController) {
    const byId = new Map<number, Entry>();
    for (let page = 1; ; page++) {
      const timeout = setTimeout(() => request.abort(), 30_000);
      let response: Page;
      try {
        response = await (tab === "posts" ? api.posts(page, request.signal) : api.moments(request.signal));
      } finally {
        clearTimeout(timeout);
      }
      if (request.signal.aborted || !response.success || !Array.isArray(response.data)) return null;
      for (const item of response.data) {
        if (!Number.isSafeInteger(item?.id) || item.id < 1) return null;
        byId.set(item.id, item);
      }
      const { totalPages = 1, total } = response.pagination ?? {};
      if (tab === "moments" || page >= totalPages) {
        // Inserts between page requests can shift rows and leave a gap.
        if (total !== undefined && total !== byId.size) return null;
        return [...byId.values()];
      }
      if (!response.data.length) return null;
    }
  }

  async function read(tab: "posts" | "moments", commit: (items: Entry[] | null) => void) {
    cancel();
    const request = new AbortController();
    active = request;
    const items = await collect(tab, request).catch(() => null);
    if (active !== request) return;
    active = undefined;
    commit(items);
  }

  return { read, cancel };
}
