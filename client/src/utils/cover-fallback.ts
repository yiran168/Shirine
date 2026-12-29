// Media renewal handles expired signatures first, stopping propagation until
// the retry succeeds or fails. Never attempt another request for a denied file.
const covers = [
  "#post-cover img", ".album-detail__hero > img",
  ".album-card__cover > img", ".m3-blog-postcard__cover > picture > img",
].join(",");

export function syncCover(image: HTMLImageElement) {
  if (!image.complete) return;
  image.toggleAttribute("data-cover-unavailable", !image.naturalWidth);
}

export function watchReaderCovers() {
  function update(event: Event) {
    const image = event.target;
    if (image instanceof HTMLImageElement && image.matches(covers)) syncCover(image);
  }
  function reconcile() {
    // A cached response may have completed before the layout module ran.
    document.querySelectorAll<HTMLImageElement>(covers).forEach(syncCover);
  }
  document.addEventListener("error", update, true);
  document.addEventListener("load", update, true);
  document.addEventListener("swup:page:view", reconcile);
  reconcile();
}
