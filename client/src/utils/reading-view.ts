export const readingReady = "shirine:reading-ready";

// Only a published, server-marked detail may become readable. A purchase
// receipt alone is insufficient when another access step is still required.
export function revealReading(node: HTMLElement, kind: "post" | "album", id: number | string) {
  if (!node.isConnected || !Number.isSafeInteger(id) || Number(id) < 1) return;
  const view = node.closest<HTMLElement>("[data-locked-read]");
  const key = `${kind}:${id}`;
  if (view?.dataset.lockedRead !== key || view.dataset.publicRead) return;
  view.dataset.publicRead = key;
  view.dispatchEvent(new Event(readingReady, { bubbles: true }));
}
