import type { MascotMode } from "./mascot-preferences";

export interface MascotBounds { x: number; y: number; width: number; height: number }

type Viewport = { width: number; height: number };

export const toolbarHeight = 3 * 44;
export const writingBarResize = "shirine-writing-bar-resize";

type Point = { x: number; y: number };

export function mascotViewport() {
  return { width: document.documentElement.clientWidth || window.innerWidth, height: window.innerHeight };
}

/** The first paint and the interactive controller share one placement rule.
 * Dragging never needs to remeasure the surrounding page. */
export function placeMascot(mode: MascotMode, bounds: MascotBounds, height: number, viewport: Viewport, manual: Point | null) {
  let position = manual;
  if (!position && mode === "admin") {
    const bar = document.querySelector<HTMLElement>("[data-writing-page] [data-content-editor] > footer");
    position = adminMascotPosition(bounds, height, viewport, bar?.offsetHeight);
  } else if (!position) {
    const contentTop = document.getElementById("main-layout")?.offsetTop ?? 0;
    const gutter = document.getElementById("main-grid")?.getBoundingClientRect().left ?? 0;
    position = guestMascotPosition(bounds, height, viewport, contentTop, gutter);
  }
  return clampMascotPosition(position, bounds, height, viewport);
}

export function mascotScale(viewport: Viewport, mode: MascotMode) {
  if (mode === "admin") {
    return Math.min(1, viewport.width / 620, viewport.height / 660);
  }
  return Math.min(1, viewport.width / 520, viewport.height / 900);
}

/** Scale around the painted centre so stored drag positions keep the same anchor. */
export function scaledMascotBounds(body: MascotBounds, scale: number): MascotBounds {
  const width = body.width * scale, height = body.height * scale;
  return { x: body.x + (body.width - width) / 2, y: body.y + (body.height - height) / 2, width, height };
}

/** Use the left gutter on wide screens, or the bottom of the banner above the cards.
 * Position relative to the document layout, never the current scroll offset. */
export function guestMascotPosition(
  bounds: MascotBounds, canvasHeight: number, viewport: Viewport,
  contentTop: number, gutter: number,
) {
  const left = 12;
  const besideContent = gutter >= left + bounds.width + 50 + 8;
  const aboveContent = contentTop >= 76 + Math.max(bounds.height, toolbarHeight) + 12;
  const bottom = !besideContent && aboveContent ? Math.min(viewport.height - 52, contentTop - 12) : viewport.height - 52;
  return {
    x: left - bounds.x,
    y: viewport.height - bottom + bounds.y + bounds.height - canvasHeight,
  };
}

/** Keep the default position clear of the sidebar and the writing controls.
 * A manual placement uses clampMascotPosition directly, with no excluded area. */
export function adminMascotPosition(bounds: MascotBounds, canvasHeight: number, viewport: Viewport, footerHeight = 0) {
  return {
    x: viewport.width - bounds.x - bounds.width - 18,
    y: bounds.y + bounds.height - canvasHeight + 12 + footerHeight,
  };
}

/** All touch targets, including optional recovery, stay full size even on phones. */
export function mascotToolbarTop(bodyTop: number, bodyHeight: number, viewportHeight: number, recovery = false) {
  const height = toolbarHeight + (recovery ? 44 : 0);
  const offset = Math.min((bodyHeight - height) / 2, bodyHeight - height);
  return Math.max(0, Math.min(viewportHeight - height, bodyTop + offset));
}

/** On phones the three buttons can be taller than the character. Keep the
 * message outside both without moving a character the reader has placed. */
export function mascotSpeechTop(bodyTop: number, bodyHeight: number, speechHeight: number, viewportHeight: number, recovery = false) {
  const buttons = mascotToolbarTop(bodyTop, bodyHeight, viewportHeight, recovery);
  const above = Math.min(bodyTop, buttons) - speechHeight - 8;
  if (above >= 0) return above;
  const below = Math.max(bodyTop + bodyHeight, buttons + toolbarHeight + (recovery ? 44 : 0)) + 8;
  return Math.max(0, Math.min(viewportHeight - speechHeight - 8, below));
}

/** Canvas padding may leave the viewport; only the visible character is clamped. */
export function clampMascotPosition(
  position: { x: number; y: number },
  bounds: MascotBounds,
  canvasHeight: number,
  viewport: Viewport,
) {
  const minX = -bounds.x;
  const maxX = Math.max(minX, viewport.width - bounds.x - bounds.width);
  const minY = bounds.y + bounds.height - canvasHeight;
  const maxY = Math.max(minY, viewport.height - canvasHeight + bounds.y);
  return { x: Math.max(minX, Math.min(maxX, position.x)), y: Math.max(minY, Math.min(maxY, position.y)) };
}
