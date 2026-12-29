import type { PublicSystemConfig } from "./system-config";
import { defaultMascotModel, mascotPreview } from "../../../shared/mascot-models";

export type MascotMode = "guest" | "admin";
export { defaultMascotModel, mascotPreview };
export const mascotConfigKey = "shirine_mascot_updated";
export type PreviewState = "pending" | "ready" | "error";

/** Keep a decoded preview draggable through slow or failed renderer loads.
 * A hidden character or an empty canvas must never intercept the page. */
export function mascotPresentation(
  visible: boolean, model: string, loaded: boolean, image: PreviewState,
) {
  const preview = visible && !loaded && image !== "error" && !!mascotPreview(model);
  const canDrag = visible && (loaded || (preview && image === "ready"));
  return { preview, canDrag };
}

export function isMascotEnabled(config: PublicSystemConfig | null, mode: MascotMode): boolean {
  return !!config && (mode === "admin" ? config.live2dAdminEnabled : config.live2dGuestEnabled) !== false;
}

// A dismiss applies to this tab's visit, not every future visit or the other surface.
export function readMascotVisibility(mode: MascotMode): boolean {
  try { return window.sessionStorage.getItem(`shirine_mascot_visible_${mode}`) !== "false"; }
  catch { return true; }
}

export function saveMascotVisibility(mode: MascotMode, visible: boolean): void {
  try { window.sessionStorage.setItem(`shirine_mascot_visible_${mode}`, String(visible)); }
  catch { /* The mounted component still keeps the user's current choice. */ }
}

type SampleScript = HTMLScriptElement & {
  shirineSample?: { url: string; cancel(): void };
};

// Until the renderer takes the prefetch it belongs to the document. Once
// taken, the frame's pagehide handler is responsible for its own requests.
export function cancelPendingMascot(model: string, root: Pick<Document, "querySelector"> = document) {
  const script = root.querySelector<SampleScript>("script[data-model-connection]");
  if (script?.shirineSample?.url !== model) return;
  const pending = script.shirineSample;
  delete script.shirineSample;
  pending.cancel();
}
