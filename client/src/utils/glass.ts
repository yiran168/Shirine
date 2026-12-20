import { browserStorage } from "./browser-storage";
import { validGlass, type GlassMode } from "../../../shared/appearance";

const key = "shirine:glass:site-change";
function apply(mode: GlassMode) {
  window.dispatchEvent(new Event("shirine:glass-commit"));
  document.body.dataset.liquidGlass = mode;
  const carrier = document.getElementById("config-carrier");
  if (carrier) carrier.dataset.liquidGlass = mode;
}

// Keep the server authoritative. Forward a successful save to other open
// windows, but never persist a local glass setting or preview globally.
export function publishGlass(mode: GlassMode) {
  apply(mode);
  browserStorage.setItem(key, mode);
  browserStorage.removeItem(key);
}

export function watchGlass(sync?: (mode: GlassMode) => void) {
  const change = (event: StorageEvent) => {
    if (event.key !== key || !validGlass(event.newValue)) return;
    apply(event.newValue);
    sync?.(event.newValue);
  };
  window.addEventListener("storage", change);
  return () => window.removeEventListener("storage", change);
}
