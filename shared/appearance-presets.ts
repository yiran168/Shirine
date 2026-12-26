import { readCursorEffect, sameCursor, validCursorEffect, type CursorEffect } from "./cursor-effect";
import { readLayout, sameLayout, validLayout, type ReadingLayout } from "./reading-layout";
import { readGlass, validGlass, type GlassMode } from "./appearance";

// The public site's appearance is a deliberately small subset of the form.
// Never snapshot the rest of site_configs or the administrator's preferences.
export interface Appearance {
  themeHue: number;
  topAppBarAlign: "left" | "center";
  liquidGlassMode: GlassMode;
  cursorEffect: CursorEffect;
  readingLayout?: ReadingLayout;
}
export type SavedAppearance = { id:string; name:string; settings:Appearance };
export const appearanceLimit=10;

type Fields = Record<Exclude<keyof Appearance,"readingLayout">,unknown> & {readingLayout?:unknown};
export function appearanceFields(source: Fields): Appearance {
  const hue = source.themeHue;
  return {
    themeHue: typeof hue==="number" && Number.isFinite(hue) && hue>=0 && hue<=360 ? hue : 240,
    topAppBarAlign: source.topAppBarAlign==="left" ? "left" : "center",
    liquidGlassMode: readGlass(source.liquidGlassMode),
    cursorEffect: readCursorEffect(source.cursorEffect),
    readingLayout: readLayout(source.readingLayout),
  };
}

export function validAppearance(value:unknown): value is Appearance {
  if (!value || typeof value!=="object" || Array.isArray(value)) return false;
  const data = value as Fields;
  const hasLayout=Object.hasOwn(value,"readingLayout");
  return Object.keys(value).length===(hasLayout ? 5 : 4) && (!hasLayout || validLayout(data.readingLayout)) &&
    typeof data.themeHue==="number" &&
    Number.isFinite(data.themeHue) && data.themeHue>=0 && data.themeHue<=360 &&
    (data.topAppBarAlign==="left" || data.topAppBarAlign==="center") &&
    validGlass(data.liquidGlassMode) && validCursorEffect(data.cursorEffect);
}

export function sameAppearance(a:Appearance,b:Appearance) {
  return a.themeHue===b.themeHue && a.topAppBarAlign===b.topAppBarAlign &&
    a.liquidGlassMode===b.liquidGlassMode && sameCursor(a.cursorEffect,b.cursorEffect) &&
    sameLayout(a.readingLayout,b.readingLayout);
}

export function validAppearanceName(name:unknown): name is string {
  return typeof name==="string" && name.length<=32 && !!name.trim() &&
    !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(name) && !name.includes("://") && !name.includes("/api/");
}
