import { inArray } from "drizzle-orm";
import type { Env } from "../../types";
import { schema } from "../../db";
import { sanitizeR2Url } from "../../utils/url";
import { defaultR2Origin } from "../r2-config";
import { readLayout } from "../../../../shared/reading-layout";
import { readGlass } from "../../../../shared/appearance";
import { safeNavigation } from "../../../../shared/navigation";
import { readCursorEffect } from "../../../../shared/cursor-effect";
import { deepMerge } from "../../../../shared/config-merge";
import { isSettingsObject, type PageSection } from "../../../../shared/site-sections";
import { isReaderLayout, layoutKeys, type ReaderLayout } from "../../../../shared/reader";
import { defaultSiteConfig } from "./defaults";
import { siteValue, type ConfigDb, type ConfigRow } from "./store";

const adminKeys = {
  settings: ["site", "profile", "announcement", "music"],
  navigation: ["site"],
  friends: ["friendApplyInfo"],
} as const;
export type SiteKey = keyof typeof defaultSiteConfig;
export type SiteSelection = readonly SiteKey[] | undefined;

export function siteSelection(view: string | undefined, section?: PageSection): SiteSelection {
  if (view === "layout") return readerLayoutKeys(section);
  if (view === "settings" || view === "navigation" || view === "friends") return adminKeys[view];
  // The original public API and music-editor clients expect a full config.
  return undefined;
}

export function readerLayoutKeys(section?: PageSection) {
  return section ? [...layoutKeys, section] : layoutKeys;
}

export function readerLayout(rows: ConfigRow[], section: PageSection | undefined, url: string, env: Env): ReaderLayout {
  const keys = readerLayoutKeys(section);
  const data = sitePayload(rows, keys, url, env, false).data;
  if (!isReaderLayout(data, section)) throw new Error("Invalid reader layout");
  return data;
}

export async function readSiteRows(db: ConfigDb, keys: SiteSelection) {
  const table = schema.siteConfigs;
  return db.select({ key: table.key, value: table.value }).from(table)
    .where(keys && inArray(table.key, [...keys]));
}

export function sitePayload(rows: ConfigRow[], keys: SiteSelection, url: string, env: Env, includeLyrics: boolean, editing = false) {
  const merged = { ...defaultSiteConfig };
  for (const row of rows) {
    if (row.key === "__proto__" || row.key === "constructor" || row.key === "prototype") continue;
    try {
      const val = siteValue(row.key, JSON.parse(row.value));
      // Missing rows inherit defaults. A damaged row must never turn into a
      // writable form with defaults that could replace the administrator's data.
      if (Object.hasOwn(defaultSiteConfig, row.key)) {
        const expected = defaultSiteConfig[row.key as SiteKey];
        if (Array.isArray(expected) ? !Array.isArray(val) : !isSettingsObject(val)) {
          throw new Error("Invalid site setting");
        }
      }
      if (Object.hasOwn(merged, row.key)) {
        (merged as any)[row.key] = deepMerge((defaultSiteConfig as any)[row.key], val);
      } else {
        (merged as any)[row.key] = val;
      }
    } catch (error) {
      if (editing) throw error;
    }
  }

  // Upgrade the previous template address without rewriting stored settings.
  // A service-binding request can have an internal hostname, so SSR uses the
  // frontend request URL to construct public links.
  const flatSite = { ...((merged as any).site || {}) };
  if (!flatSite.site || /^https:\/\/shirine\.(?:pages\.dev|mysqil\.com)\/?$/i.test(flatSite.site)) {
    const requestUrl = new URL(url);
    flatSite.site = requestUrl.hostname === "shirine-internal" ? "" : requestUrl.origin;
  }
  if (flatSite.readingLayout !== undefined) flatSite.readingLayout = readLayout(flatSite.readingLayout);
  flatSite.liquidGlassMode = readGlass(flatSite.liquidGlassMode);
  flatSite.cursorEffect = readCursorEffect(flatSite.cursorEffect);
  flatSite.navigation = safeNavigation(flatSite.navigation);
  merged.site = flatSite;

  if ((!keys || keys.includes("music")) && !includeLyrics && Array.isArray(merged.music?.tracks)) {
    merged.music = { ...merged.music, tracks: merged.music.tracks.map((item: any) => {
      if (!item || typeof item !== "object") return item;
      const { lyrics, hasLyrics: _flag, ...track } = item;
      return typeof lyrics === "string" && lyrics.trim() ? { ...track, hasLyrics: true } : track;
    }) };
  }

  if (keys) {
    // Origin settings are read through the protected system form only.
    delete flatSite.publicR2Url;
    return { success: true, data: Object.fromEntries(keys.map(key => [key, merged[key]])) };
  }

  const r2Row = rows.find(row => row.key === "publicR2Url");
  let customPublicR2Url = "";
  if (r2Row && r2Row.value !== undefined && r2Row.value !== null) {
    try {
      const parsed = JSON.parse(r2Row.value);
      customPublicR2Url = typeof parsed === "string" ? parsed : (parsed?.url || parsed?.publicR2Url || String(r2Row.value));
    } catch {
      customPublicR2Url = String(r2Row.value);
    }
    customPublicR2Url = sanitizeR2Url(customPublicR2Url);
  } else {
    const candidate =
      (typeof (merged as any).publicR2Url === "string" ? (merged as any).publicR2Url : "") ||
      (typeof flatSite.publicR2Url === "string" ? flatSite.publicR2Url : "");
    customPublicR2Url = sanitizeR2Url(candidate);
  }

  const fallbackR2Url = defaultR2Origin(env);
  const effectivePublicR2Url = customPublicR2Url || fallbackR2Url;
  const responseData = {
    ...flatSite,
    ...merged,
    publicR2Url: customPublicR2Url,
    effectivePublicR2Url,
    fallbackR2Url,
    title: flatSite.title,
    subtitle: flatSite.subtitle,
    liquidGlassMode: flatSite.liquidGlassMode || "none",
    cursorEffect: flatSite.cursorEffect,
  };
  return { success: true, data: responseData, config: responseData };
}
