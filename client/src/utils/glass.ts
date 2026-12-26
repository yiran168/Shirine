import { browserStorage } from "./browser-storage";
import { validGlass, type GlassMode } from "../../../shared/appearance";

const key = "shirine:glass:site-change";
function apply(mode: GlassMode) {
  document.body.dataset.liquidGlass = mode;
  const carrier = document.getElementById("config-carrier");
  if (carrier) {
    carrier.dataset.liquidGlass = mode;
    // A cached Swup fragment can otherwise bring back the previous style.
    window.swup?.cache?.clear?.();
  }
  window.dispatchEvent(new CustomEvent("shirine:glass-commit", { detail: mode }));
}

// Keep the server authoritative. Forward a successful save to other open
// windows, but never persist a local glass setting or preview globally.
export function publishGlass(mode: GlassMode) {
  apply(mode);
  browserStorage.setItem(key, mode);
  browserStorage.removeItem(key);
}

export function onGlassCommit(sync: (mode: GlassMode) => void) {
  const receive = (event: Event) => {
    if (event instanceof CustomEvent && validGlass(event.detail)) sync(event.detail);
  };
  window.addEventListener("shirine:glass-commit", receive);
  return () => window.removeEventListener("shirine:glass-commit", receive);
}

export function watchGlass() {
  const change = (event: StorageEvent) => {
    if (event.key !== key || !validGlass(event.newValue)) return;
    apply(event.newValue);
  };
  const reduced = matchMedia("(prefers-reduced-motion: reduce), (prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active)");
  let dispose: (() => void) | undefined;
  let wanted = false;
  const refresh = () => {
    const enabled = document.body.dataset.liquidGlass === "liquid" && !reduced.matches
      && !document.documentElement.classList.contains("motion-reduced");
    if (wanted === enabled) return;
    wanted = enabled;
    if (!enabled) {
      dispose?.();
      dispose = undefined;
      return;
    }
    // No pointer tracking or additional download for the other materials.
    void import("./liquid-lens").then(({ mountLens }) => {
      if (wanted && !dispose) dispose = mountLens();
    }).catch(() => { /* The CSS fallback remains usable offline. */ });
  };
  const observer = new MutationObserver(refresh);
  observer.observe(document.body, { attributes: true, attributeFilter: ["data-liquid-glass"] });
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  reduced.addEventListener("change", refresh);
  window.addEventListener("storage", change);
  refresh();
  return () => {
    wanted = false;
    observer.disconnect();
    dispose?.();
    reduced.removeEventListener("change", refresh);
    window.removeEventListener("storage", change);
  };
}
