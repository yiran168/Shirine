export interface MascotBounds { x: number; y: number; width: number; height: number }

type Viewport = { width: number; height: number };

export const toolbarHeight = 3 * 44;

export function mascotScale(viewport: Viewport, mode: "guest" | "admin") {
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

/** The right edge keeps the dashboard's left navigation accessible. */
export function adminMascotPosition(bounds: MascotBounds, canvasHeight: number, viewport: Viewport) {
  return {
    x: viewport.width - bounds.x - bounds.width - 18,
    y: bounds.y + bounds.height - canvasHeight + 12,
  };
}

/** The three touch targets stay full size even when the model is scaled down. */
export function mascotToolbarTop(bodyTop: number, bodyHeight: number, viewportHeight: number) {
  const offset = Math.min((bodyHeight - toolbarHeight) / 2, bodyHeight - toolbarHeight);
  return Math.max(0, Math.min(viewportHeight - toolbarHeight, bodyTop + offset));
}

/** On phones the three buttons can be taller than the character. Keep the
 * message outside both without moving a character the reader has placed. */
export function mascotSpeechTop(bodyTop: number, bodyHeight: number, speechHeight: number, viewportHeight: number) {
  const buttons = mascotToolbarTop(bodyTop, bodyHeight, viewportHeight);
  const above = Math.min(bodyTop, buttons) - speechHeight - 8;
  if (above >= 0) return above;
  const below = Math.max(bodyTop + bodyHeight, buttons + toolbarHeight) + 8;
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
