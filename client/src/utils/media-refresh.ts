// A thumbnail and its full-size view can expire at the same time. Only share
// requests that are still in flight. Authorization remains on the server.
export function createImageRenewal(origin: string, request: typeof fetch = fetch) {
  const retried = new WeakMap<HTMLImageElement, string>();
  const pending = new Map<string, Promise<string | null>>();

  async function renew(url: URL) {
    try {
      const response = await request(`/api/media/refresh?url=${encodeURIComponent(url.pathname + url.search)}`, {
        method: "POST", credentials: "same-origin", signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) return null;
      const data = await response.json();
      if (!data.success || typeof data.url !== "string") return null;
      const next = new URL(data.url, origin);
      if (next.origin !== origin || next.pathname !== url.pathname || next.href === url.href) return null;
      return next.pathname + next.search;
    } catch {
      return null;
    }
  }

  return async (image: HTMLImageElement, event: Event) => {
    const failed = image.currentSrc || image.src;
    if (!failed || retried.get(image) === failed) return;
    let url: URL;
    try { url = new URL(failed, origin); } catch { return; }
    const expires = Number(url.searchParams.get("expires"));
    if (url.origin !== origin || !url.pathname.startsWith("/api/blob/") ||
        !/^[a-f0-9]{64}$/.test(url.searchParams.get("signature") ?? "") ||
        !Number.isSafeInteger(expires) || expires <= 0 || expires > Date.now() / 1000 + 30) return;

    // Keep component-level fallbacks from removing the image during renewal.
    event.stopImmediatePropagation();
    retried.set(image, failed);
    const src = image.src, srcset = image.srcset;
    let task = pending.get(url.href);
    if (!task) {
      task = renew(url).finally(() => pending.delete(url.href));
      pending.set(url.href, task);
    }
    const next = await task;
    if (!image.isConnected || image.src !== src || image.srcset !== srcset ||
        (image.currentSrc || image.src) !== failed) return;
    if (!next) {
      image.dispatchEvent(new Event("error"));
      return;
    }
    retried.set(image, new URL(next, origin).href);
    image.removeAttribute("srcset");
    image.src = next;
  };
}

if (typeof document !== "undefined" && typeof location !== "undefined") {
  const refresh = createImageRenewal(location.origin);
  document.addEventListener("error", event => {
    if (event.target instanceof HTMLImageElement) void refresh(event.target, event);
  }, true);
}
