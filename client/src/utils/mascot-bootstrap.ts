import { mascotScale, mascotViewport, placeMascot, scaledMascotBounds, type MascotBounds } from "./mascot-position";
import { onMascotActivation, readMascotVisibility, savedMascotPosition, type MascotMode } from "./mascot-preferences";

// Only the server-rendered, built-in preview can start early. Its src is
// deliberately absent in HTML so the preload scanner respects dismissal.
function firstFrame(frame: HTMLIFrameElement, mode: MascotMode) {
  const root = frame.closest<HTMLElement>("#shirine-mascot");
  const image = root?.querySelector<HTMLImageElement>("img[data-preview-src]");
  if (!root || !image || root.hasAttribute("data-mounted") || image.hasAttribute("src")) return;
  const src = image.dataset.previewSrc;
  if (!src || !/^\/pio\/models\/(?:NOIR\/noir|mao|hiyori)-preview\.webp$/.test(src)) return;
  function paint() {
    if (!root?.isConnected || !image?.isConnected || !image.naturalWidth || root.hasAttribute("data-mounted")) return;
    const body: MascotBounds = JSON.parse(image.dataset.bounds!);
    const viewport = mascotViewport();
    const scale = mascotScale(viewport, mode);
    const bounds = scaledMascotBounds(body, scale);
    const at = placeMascot(mode, bounds, Number(image.getAttribute("height")), viewport, savedMascotPosition(mode));
    root.style.left = at.x + "px";
    root.style.bottom = at.y + "px";
    image.style.transform = "scale(" + scale + ")";
    image.setAttribute("data-painted", "");
  }
  image.addEventListener("load", paint, { once: true });
  image.src = src;
}

function start(mode: MascotMode) {
  const frame = document.querySelector<HTMLIFrameElement>("#shirine-mascot iframe[data-mascot-src]");
  if (!frame || !readMascotVisibility(mode)) return;
  // After parser-blocking styles, without waiting for the application bundle.
  const sample = document.querySelector<HTMLScriptElement & { shirineSample?: { url: string; warm?(): void } }>(
    "script[data-model-connection]",
  )?.shirineSample;
  if (sample && sample.url === frame.dataset.sample) sample.warm?.();
  if (!frame.hasAttribute("src")) frame.src = frame.dataset.mascotSrc!;
  firstFrame(frame, mode);
}

const mode = (document.currentScript as HTMLScriptElement).dataset.mascotMode as MascotMode;
onMascotActivation(() => start(mode));
