import { browserStorage } from "./browser-storage";

// Store only fingerprints, explicitly requested by the reader. Discard a
// baseline if the article gains private sections. Never retain previous text.
export function changes(root: HTMLElement, id: number, uid?: number) {
  const key = "shirine:paragraphs:" + (uid || "guest") + ":" + id;
  const paragraphs = Array.from(
    root.querySelectorAll<HTMLElement>(
      ":is(.custom-md,.custom-md > div) > :is(p,pre,ul,ol,blockquote,h2,h3,h4)",
    ),
  ).slice(0, 600);
  if (root.dataset.protectedContent === "true") {
    browserStorage.removeItem(key);
    return;
  }
  if (!globalThis.crypto?.subtle || !paragraphs.length) return;
  const prior = browserStorage.getItem(key);
  return {
    prior,
    forget: () => browserStorage.removeItem(key),
    async compare(save: boolean) {
      const next = await Promise.all(
        paragraphs.map(async (p) => {
          const bytes = new TextEncoder().encode(p.textContent?.trim() || "");
          const hash = await crypto.subtle.digest("SHA-256", bytes);
          return Array.from(new Uint8Array(hash).slice(0, 12), (b) => b.toString(16).padStart(2, "0")).join(
            "",
          );
        }),
      );
      if (save) {
        browserStorage.setItem(key, next.join(","));
        return [];
      }
      const previous = new Set(prior?.split(","));
      return paragraphs.filter((_, i) => !previous.has(next[i]));
    },
  };
}
