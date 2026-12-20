export const cursorStyles = ["white", "theme", "stars", "ripple", "fireflies"] as const;
export type CursorStyle = typeof cursorStyles[number];
export type CursorEffect = { enabled: boolean; style: CursorStyle; intensity: number };

export function defaultCursorEffect(): CursorEffect {
  return { enabled: false, style: "white", intensity: 40 };
}

export function validCursorEffect(value: unknown): value is CursorEffect {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const config = value as Partial<CursorEffect>;
  return typeof config.enabled === "boolean" && cursorStyles.includes(config.style as CursorStyle) &&
    typeof config.intensity === "number" && Number.isInteger(config.intensity) &&
    config.intensity >= 1 && config.intensity <= 100 &&
    Object.keys(config).every(key => key === "enabled" || key === "style" || key === "intensity");
}

export function sameCursor(a: CursorEffect, b: CursorEffect) {
  return a.enabled === b.enabled && a.style === b.style && a.intensity === b.intensity;
}

export function readCursorEffect(value: unknown): CursorEffect {
  if (!validCursorEffect(value)) return defaultCursorEffect();
  const { enabled, style, intensity } = value;
  return { enabled, style, intensity };
}
