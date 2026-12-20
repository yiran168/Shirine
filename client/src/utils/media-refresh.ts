// A thumbnail and its full-size view can expire at the same time. Only share
// requests that are still in flight. Authorization remains on the server.
export function createImageRenewal(origin: string, request: typeof fetch = fetch) {
  const retried = new WeakMap<HTMLImageElement | HTMLAudioElement, string>();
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

  return async (media: HTMLImageElement | HTMLAudioElement, event: Event) => {
    const audio = "currentTime" in media ? media : undefined;
    const failed = media.currentSrc || media.src;
    if (!failed || retried.get(media) === failed) return;
    let url: URL;
    try { url = new URL(failed, origin); } catch { return; }
    const expires = Number(url.searchParams.get("expires"));
    if (url.origin !== origin || !url.pathname.startsWith("/api/blob/") ||
        !/^[a-f0-9]{64}$/.test(url.searchParams.get("signature") ?? "") ||
        !Number.isSafeInteger(expires) || expires <= 0 || expires > Date.now() / 1000 + 30) return;

    // Keep component-level fallbacks from removing the media during renewal.
    event.stopImmediatePropagation();
    retried.set(media, failed);
    const src = media.src, srcset = "srcset" in media ? media.srcset : undefined;
    const position = audio?.currentTime || 0;
    const playing = !!audio && !audio.paused;
    let task = pending.get(url.href);
    if (!task) {
      task = renew(url).finally(() => pending.delete(url.href));
      pending.set(url.href, task);
    }
    const next = await task;
    if (!media.isConnected || media.src !== src || ("srcset" in media && media.srcset !== srcset) ||
        (media.currentSrc || media.src) !== failed) return;
    if (!next) {
      media.dispatchEvent(new Event("error"));
      return;
    }
    retried.set(media, new URL(next, origin).href);
    if (!audio) media.removeAttribute("srcset");
    const resume = playing && !audio?.paused;
    media.src = next;
    if (audio) {
      if (position > 0) audio.currentTime = position;
      if (resume) void audio.play().catch(() => {});
    }
  };
}

if (typeof document !== "undefined" && typeof location !== "undefined") {
  const refresh = createImageRenewal(location.origin);
  document.addEventListener("error", event => {
    const target = event.target;
    if (target instanceof HTMLImageElement || (target instanceof HTMLAudioElement && target.hasAttribute("src"))) {
      void refresh(target, event);
    }
  }, true);
  // Native controls are used by both the article and the media picker.
  document.addEventListener("play", event => {
    if (!(event.target instanceof HTMLAudioElement)) return;
    for (const other of document.querySelectorAll("audio")) {
      if (other !== event.target && !other.paused) other.pause();
    }
  }, true);
}
