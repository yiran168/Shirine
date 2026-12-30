export type MascotMode = "guest" | "admin";

/** Both the parser and Svelte may run while a speculative document is still
 * inactive. Read the tab's preferences at activation, before starting work. */
export function onMascotActivation(start: () => void | (() => void)) {
  if (!("prerendering" in document && document.prerendering)) return start();
  let stop: void | (() => void);
  const activate = () => { stop = start(); };
  document.addEventListener("prerenderingchange", activate, { once: true });
  return () => {
    document.removeEventListener("prerenderingchange", activate);
    stop?.();
  };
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

export function mascotPositionKey(mode: MascotMode) {
  return mode === "admin" ? "shirine_live2d_admin_pos" : "shirine_live2d_pos";
}

export function savedMascotPosition(mode: MascotMode): { x: number; y: number } | null {
  try {
    const pos = JSON.parse(localStorage.getItem(mascotPositionKey(mode)) || "null");
    if (Number.isFinite(pos?.x) && Number.isFinite(pos?.y)) return { x: pos.x, y: pos.y };
  } catch { /* Storage may be unavailable or contain an old position. */ }
  return null;
}
