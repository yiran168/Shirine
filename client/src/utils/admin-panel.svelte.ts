import type { Snippet } from "svelte";
import { lazyPanel, type PanelName } from "./lazy-panel";

export type PanelRetry = { retry: () => void; readonly repeated: boolean };
export type PanelStatus = Snippet<[string, PanelRetry?]>;
export type PendingDialog = Snippet<["post" | "album" | "panel", string, () => void, PanelRetry?]>;

// Only the code and the failed asset URLs are shared across visits. Keeping
// the loader outside the component lets WebKit recover after leaving a tab.
// The component and any account-specific data still belong to each visit.
export function adminPanel<T extends object>(name: PanelName, load: () => Promise<T>) {
  let attempt = $state(0);
  let failures = 0;
  const open = lazyPanel(name, load, error => {
    failures++;
    document.dispatchEvent(new CustomEvent("shirine:asset-handled", { detail: error }));
  });
  return {
    open() {
      // Track a retry only in the await block that requested this panel.
      void attempt;
      return open();
    },
    retry() { attempt++; },
    get repeated() { return failures > 1; },
  };
}
