function useOriginal(image: HTMLImageElement) {
  image.onerror = null;
  image.removeAttribute("srcset");
  image.removeAttribute("sizes");
}

// Some browsers do not fire an error event when responsive selection fails
// on resize. Ignore a late decode result if the carousel has moved on.
export async function recoverBannerCandidate(image: HTMLImageElement) {
  const src = image.getAttribute("src");
  const candidates = image.getAttribute("srcset");
  if (!src || !candidates) return;
  if (!image.complete) {
    try { await image.decode(); } catch { /* Verify this is still the failed image. */ }
  }
  if (image.complete && !image.naturalWidth && image.getAttribute("src") === src &&
    image.getAttribute("srcset") === candidates) useOriginal(image);
}

// Changing the viewport can trigger a new request long after the initial
// image loaded. Keep the fallback active for the entire life of the layer.
export function setBannerImage(
  image: HTMLImageElement,
  src: string,
  candidates?: string,
  onReady?: () => void,
) {
  const loaded = () => {
    if (!image.naturalWidth || image.getAttribute("src") !== src) return;
    image.onload = null;
    onReady?.();
  };
  const failed = () => {
    if (!image.complete || image.naturalWidth || image.getAttribute("src") !== src) return;
    if (image.hasAttribute("srcset")) useOriginal(image);
    else image.onload = image.onerror = null;
  };
  image.onload = onReady ? loaded : null;
  image.onerror = failed;
  if (image.getAttribute("src") !== src) {
    if (candidates) {
      image.sizes = "100vw";
      image.srcset = candidates;
      image.src = src;
    } else {
      // Replace the previous fallback before dropping its candidates.
      image.src = src;
      image.removeAttribute("srcset");
      image.removeAttribute("sizes");
    }
  }
  // The inline script can finish before the module installs its handlers.
  if (image.complete) {
    if (image.naturalWidth) loaded();
    else failed();
  }
}

// Hidden images still react to screen rotation. Remove src first so dropping
// srcset cannot start a full-size download while the banner is hidden.
export function clearBannerImage(image: HTMLImageElement) {
  image.onload = null;
  image.onerror = null;
  image.removeAttribute("src");
  image.removeAttribute("srcset");
  image.removeAttribute("sizes");
}
