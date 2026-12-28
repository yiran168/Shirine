import type { WritingKind } from "../../../shared/writing-calendar";
import type { WritingApi } from "../services/writing";
import { createContentListReader } from "./admin-content-list";
import {
  updateWritingRows, initialWritingQuery, momentRows, postRows, writingLabels,
  type MomentRow, type PostRow, type WritingQuery,
} from "./admin-writing-list";

// The dashboard owns one index for its signed-in lifetime. Filters survive
// navigation but a partial response is never used for bulk edits.
export class WritingIndex {
  posts = $state.raw<PostRow[]>([]);
  moments = $state.raw<MomentRow[]>([]);
  post = $state({ ...initialWritingQuery(), page: 1 });
  moment = $state({ ...initialWritingQuery(), page: 1 });
  customTags = $state.raw<string[]>([]);
  postLabels = $derived(writingLabels(this.posts, this.customTags));
  momentLabels = $derived(writingLabels(this.moments));
  ready = $state<WritingKind>();
  busy = $state(false);
  failed = $state(false);
  private reader: ReturnType<typeof createContentListReader>;

  constructor(source: WritingApi["list"]) {
    this.reader = createContentListReader(source);
  }

  reset(tab: WritingKind, overrides: Partial<WritingQuery> = {}) {
    const query = tab === "posts" ? this.post : this.moment;
    Object.assign(query, initialWritingQuery(), { page: 1 }, overrides);
  }

  cancel() {
    this.reader.cancel();
    this.ready = undefined;
    this.failed = this.busy = false;
  }

  // A direct editor URL, a failed list, or a different tab needs a complete
  // index. Returning from a known row only needs its fresh metadata.
  refresh(tab: WritingKind, id: number, pending?: Promise<void>) {
    if (this.ready !== tab) return this.load(tab, undefined, pending);
    if (id) return this.load(tab, id, pending);
  }

  load(tab: WritingKind, item?: number, pending?: Promise<void>) {
    this.busy = true;
    this.failed = false;
    this.ready = undefined;
    return this.reader.read(tab, items => {
      this.busy = false;
      if (tab === "posts") {
        const rows = items && postRows(items);
        if (!rows) { this.failed = true; return; }
        this.posts = updateWritingRows(this.posts, rows, item);
      } else {
        const rows = items && momentRows(items);
        if (!rows) { this.failed = true; return; }
        this.moments = updateWritingRows(this.moments, rows, item);
      }
      this.ready = tab;
    }, item, pending);
  }
}
