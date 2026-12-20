/** Stored positions are integer percentages. Empty means use the theme's crop. */
export function validFocus(value: unknown): value is string {
  return typeof value === "string" && (value === "" || /^(?:100|[1-9]?\d)% (?:100|[1-9]?\d)%$/.test(value));
}

export function focusStyle(value: unknown, fallback = "center") {
  return validFocus(value) && value ? value : fallback;
}

export function focusAt(x: number, y: number): string {
  const percent = (n: number) => Math.max(0, Math.min(100, Math.round(Number.isFinite(n) ? n * 100 : 50)));
  return percent(x) + "% " + percent(y) + "%";
}

export type BannerFocus = { desktop: string; mobile: string };
export function validBannerFocus(value: unknown): value is BannerFocus {
  if (value == null || typeof value !== "object" || Array.isArray(value)) return false;
  const config = value as BannerFocus;
  return Object.keys(config).length === 2 && validFocus(config.desktop) && validFocus(config.mobile);
}
