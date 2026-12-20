import { collectWindows } from "./content-window";
import { momentsApi, postsApi } from "../services/api";

type Entry = { id: number; [key: string]: unknown };
type Page = { success: boolean; data?: unknown; pagination?: { totalPages?: number; total?: number } };
type Sources = {
  posts: (page: number, signal: AbortSignal, offset: number) => Promise<Page>;
  moments: (signal: AbortSignal) => Promise<Page>;
};

const sources: Sources = {
  posts: (page, signal, offset) => postsApi.list({ page, offset, pageSize: 500, view: "metadata" }, signal),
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
    const response = await collectWindows(async(offset,page)=>{
      const timeout = setTimeout(() => request.abort(), 30_000);
      try {
        const result = await (tab === "posts" ? api.posts(page,request.signal,offset) : api.moments(request.signal));
        return request.signal.aborted ? null : result;
      } finally { clearTimeout(timeout); }
    });
    return response?.data ?? null;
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
