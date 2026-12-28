import { readerHeaders, request } from "../services/api";
import { authStore } from "./auth";

export type ItemKind = "post" | "moment" | "album";
export type Topic = "post" | "series" | "posts" | "moments";
type Saved = { kind: ItemKind; id: number; folder: string };
type Follow = { kind: Topic; id: number };
export type ShelfEntry = {
  kind: ItemKind | Topic;
  id: number;
  title: string;
  slug?: string;
  available?: number | null;
  cost?: number;
  amount?: number;
  type?: string;
  balance?: number;
  percent?: number;
  createdAt?: number;
  event?: number;
  unread?: number;
  folder?: string;
};
export type Column = {
  id: number;
  title: string;
  summary: string;
  posts: Array<{ id: number; slug: string; title: string }>;
};
export function reading<T = unknown>(path: string, data?: unknown, keepalive = false, signal?: AbortSignal) {
  const uid = authStore.user?.id;
  const headers = path.startsWith("series/") ? undefined : readerHeaders(uid ?? null);
  return request<T>("/reading/" + path, {
    headers, signal,
    ...(data === undefined ? { cache: "no-store" as const } : { method: "PUT", body: JSON.stringify(data), keepalive }),
  });
}

// Browser-only, one shared request across the moment feed. Signals are reset
// before switching accounts and stale responses are discarded.
class ReadingState {
  saved = $state.raw<Saved[]>([]);
  follows = $state.raw<Follow[]>([]);
  ready = $state(false);
  failed = $state(false);
  busy = $state(false);
  private account = 0;
  private activePost = 0;
  private revision = 0;
  private pending?: Promise<number>;
  private write?: Promise<boolean>;

  reset() {
    this.revision++;
    this.account = this.activePost = 0;
    this.pending = undefined;
    this.write = undefined;
    this.saved = [];
    this.follows = [];
    this.ready = this.failed = this.busy = false;
  }
  load(uid: number, post = 0, refresh = false) {
    if (uid !== this.account) this.reset();
    if (!uid) return Promise.resolve(0);
    if (this.pending && (!post || post === this.activePost) && !refresh) return this.pending;
    const version = ++this.revision;
    this.activePost = post;
    this.account = uid;
    this.failed = false;
    // The next article can start its request before a save on the old one
    // finishes. Each write replaces only its own array, so an older read
    // can still supply the new position and any untouched collection.
    const saved = this.saved;
    const follows = this.follows;
    this.pending = reading("state?post=" + post, undefined, false, AbortSignal.timeout(12_000)).then(r => {
      if (version !== this.revision || uid !== authStore.user?.id) return 0;
      if (!r.success || r.userId !== uid) {
        this.failed = true;
        this.pending = undefined;
        return 0;
      }
      if (this.saved === saved) this.saved = r.saved;
      if (this.follows === follows) this.follows = r.follows;
      this.ready = true;
      return Number(r.percent) || 0;
    });
    return this.pending;
  }
  async save(kind: ItemKind, id: number, folder: string | undefined) {
    const enabled = folder !== undefined;
    return this.apply("saved", { kind, id, folder, enabled }, () => {
      const other = this.saved.filter(s => s.id !== id || s.kind !== kind);
      this.saved = enabled ? [{ kind, id, folder: folder.trim() }, ...other] : other;
    });
  }
  async subscribe(kind: Topic, id: number, enabled: boolean) {
    return this.apply("follow", { kind, id, enabled }, () => {
      const other = this.follows.filter(f => f.id !== id || f.kind !== kind);
      this.follows = enabled ? [{ kind, id }, ...other] : other;
      if (!enabled) void authStore.refreshUpdates();
    });
  }
  async settled(uid: number) {
    if (this.write && !(await this.write)) return false;
    if (uid !== authStore.user?.id) return false;
    await this.load(uid);
    return uid === authStore.user?.id && this.ready && !this.failed;
  }
  private async apply(path: string, body: unknown, commit: () => void) {
    if (this.busy || !this.ready || this.account !== authStore.user?.id) return false;
    this.busy = true;
    const account = this.account;
    // A small explicit save can finish if the reader immediately navigates.
    const pending: Promise<boolean> = reading(path, body, true).then(result => {
      if (!result.success || this.write !== pending || this.account !== account || account !== authStore.user?.id)
        return false;
      commit();
      return true;
    });
    this.write = pending;
    try {
      return await pending;
    } finally {
      if (this.write === pending) {
        this.write = undefined;
        this.busy = false;
      }
    }
  }
}
export const shelf = new ReadingState();
if (typeof window !== "undefined") {
  let actor = authStore.user?.id;
  authStore.subscribe(() => {
    if (actor !== authStore.user?.id) {
      actor = authStore.user?.id;
      shelf.reset();
    }
  });
}
