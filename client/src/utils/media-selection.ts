import { SvelteMap } from "svelte/reactivity";

export type MediaSelection = {
  actor: number;
  destination: string;
  files: readonly File[];
  separate: boolean;
  state: "waiting" | "paused" | "failed";
};

// Only images need the duplicate index. An interrupted batch also needs
// the final object list to verify that previously completed files still exist.
export function needsMediaCatalog(files: readonly File[], separate: boolean, recovering: boolean) {
  return recovering || (!separate && files.some(file => !file.type.startsWith("audio/")));
}

/** One unsubmitted selection per bucket, scoped to the current dashboard.
 * Files stay in memory. Resuming an inactive selection requires a user action. */
export class MediaSelectionQueue {
  private selections = new SvelteMap<string, MediaSelection>();

  get(destination: string, actor: number) {
    const item = this.selections.get(destination);
    return item?.actor === actor ? item : undefined;
  }

  add(actor: number, destination: string, files: File[], separate: boolean, failed = false) {
    if (!actor || !destination || !files.length || this.selections.has(destination)) return false;
    this.selections.set(destination, {
      actor, destination, files: files.slice(), separate, state: failed ? "failed" : "waiting",
    });
    return true;
  }

  pause() {
    for (const [key, item] of this.selections) {
      if (item.state === "waiting") this.selections.set(key, { ...item, state: "paused" });
    }
  }

  retry(item: MediaSelection) {
    if (this.selections.get(item.destination) !== item || item.state === "waiting") return false;
    this.selections.set(item.destination, { ...item, state: "waiting" });
    return true;
  }

  cancel(item: MediaSelection) {
    if (this.selections.get(item.destination) === item) this.selections.delete(item.destination);
  }

  // Compare the exact selection before consuming it. Neither a late catalog
  // nor a second completion should be able to start the next upload.
  finish(item: MediaSelection, actor: number, destination: string, result: "ready" | "failed" | "paused") {
    if (item.state !== "waiting" || this.get(destination, actor) !== item) return;
    if (result !== "ready") {
      this.selections.set(destination, { ...item, state: result });
      return;
    }
    this.selections.delete(destination);
    return item;
  }
}
