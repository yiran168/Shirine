import { readMascotLibrary } from "../../../shared/mascot-models";
import type { CursorEffect } from "../../../shared/cursor-effect";
import { stableEditorMedia } from "./media-library";

// Only fields edited on this page belong in its save request. The lists,
// friend submissions and provider credentials have independent editors.
const siteKeys = [
  "cursorEffect", "bannerFocus", "title", "subtitle", "lang", "githubUrl", "liquidGlassMode",
  "readingLayout", "themeHue", "themeStyle", "topAppBarAlign", "wallpaperMode", "texturePreset", "textureOpacity",
  "avatar", "authorName", "bio", "profileLinks", "announcementEnable",
  "announcementTitle", "announcementContent", "announcementLinks", "musicEnable", "musicAutoplay", "musicReturnMode",
  "musicProvider", "musicVolume", "musicMetingServer", "musicMetingId", "musicTracks",
] as const;
const accountKeys = [
  "registrationEnabled", "turnstileEnable", "commentTurnstileEnabled", "recoveryTurnstileEnabled", "turnstileSiteKey", "turnstileSecretKey",
] as const;
const systemKeys = [
  "checkinMode", "checkinFixedPoints", "checkinRandomMin", "checkinRandomMax",
  ...accountKeys,
  "live2dGuestEnable", "live2dAdminEnable", "live2dLang", "live2dQuotes",
  "aiEnabled", "aiApiUrl", "aiApiKey", "aiModel",
] as const;

function pick<K extends string, T extends Record<K, unknown>>(input: T, keys: readonly K[]) {
  return Object.fromEntries(keys.map(key => [key, input[key]])) as Pick<T, K>;
}

/** Limit a save to the account controls. Other unsaved changes stay in the form. */
export function accountSettings<T extends Record<typeof accountKeys[number], unknown>>(saved: T, current: T): T {
  return { ...saved, ...pick(current, accountKeys) };
}

function lines(text: string, fallback?: string) {
  const values = text.split("\n").map(line => line.trim()).filter(Boolean);
  return !values.length && fallback ? [fallback] : values;
}

/** Detach nested arrays and objects from reactive state before a request.
 * Keep the saved snapshot in memory only. It never goes into browser storage. */
export function settingsSnapshot<
  S extends Record<typeof siteKeys[number], unknown> & {
    cursorEffect: CursorEffect; lang: string; bannerDesktop: string; bannerMobile: string; bannerSubtitles: string;
  },
  T extends Record<typeof systemKeys[number], unknown> & {
    publicR2Url: string; live2dModel: string; live2dModels: unknown;
  },
>(site: S, system: T, clearAiApiKey: boolean) {
  const form = {
    site: {
      ...pick(site, siteKeys),
      bannerDesktop: lines(site.bannerDesktop, "/assets/images/banner/desktop/1.webp"),
      bannerMobile: lines(site.bannerMobile, "/assets/images/banner/mobile/1.webp"),
      bannerSubtitles: lines(site.bannerSubtitles),
      publicR2Url: (system.publicR2Url ?? "").trim(),
    },
    system: {
      ...pick(system, systemKeys),
      live2dModel: system.live2dModel.trim(),
      live2dModels: readMascotLibrary(system.live2dModels),
      defaultLang: site.lang,
      clearAiApiKey,
    },
  };
  // Preview signatures rotate. They are not user changes or permanent URLs.
  const savedSite = JSON.stringify(form.site, (_key, value) =>
    typeof value === "string" ? stableEditorMedia(value) : value);
  return { site: JSON.parse(savedSite), system: JSON.parse(JSON.stringify(form.system)) } as typeof form;
}

export function changedSettings<T extends object>(before: T, now: T): Partial<T> {
  const result: Partial<T> = {};
  for (const key of Object.keys(now) as (keyof T)[]) {
    if (JSON.stringify(now[key]) !== JSON.stringify(before[key])) result[key] = now[key];
  }
  return result;
}
