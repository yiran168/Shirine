import { siteConfig } from "@/config/siteConfig";
import { readCursorEffect } from "../../../shared/cursor-effect";
import { profileConfig } from "@/config/profileConfig";
import { musicConfig } from "@/config/musicConfig";
import { announcementConfig } from "@/config/announcementConfig";
import { footerConfig } from "@/config/footerConfig";
import type { TrackDescriptor } from "@/types/musicConfig";
import { getRawSiteConfigData } from "./content-utils";

function deepMerge<T extends Record<string, any>>(target: T, source: any): T {
  if (!source || typeof source !== "object") return target;
  const result = { ...target };
  for (const key of Object.keys(source)) {
    if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
    const sVal = source[key];
    const tVal = (target as any)[key];
    if (
      sVal &&
      typeof sVal === "object" &&
      !Array.isArray(sVal) &&
      tVal &&
      typeof tVal === "object" &&
      !Array.isArray(tVal)
    ) {
      (result as any)[key] = deepMerge(tVal, sVal);
    } else if (sVal !== undefined) {
      (result as any)[key] = sVal;
    }
  }
  return result;
}

export interface DynamicSiteConfigResult {
  site: typeof siteConfig;
  profile: typeof profileConfig;
  music: typeof musicConfig & { tracks?: readonly TrackDescriptor[] | TrackDescriptor[] };
  announcement: typeof announcementConfig;
  footer: typeof footerConfig;
}

let cachedPromise: Promise<DynamicSiteConfigResult> | null = null;
let cachedTime = 0;
const CACHE_TTL_MS = 2500;
const requestConfigs = new WeakMap<Request, Promise<DynamicSiteConfigResult>>();

export function clearDynamicConfigCache(): void {
  cachedPromise = null;
  cachedTime = 0;
}

export async function getDynamicSiteConfig(request?: Request): Promise<DynamicSiteConfigResult> {
  const now = Date.now();
  if (request && requestConfigs.has(request)) return requestConfigs.get(request)!;
  if (!request && cachedPromise && now - cachedTime < CACHE_TTL_MS) {
    return cachedPromise;
  }

  const fetchConfig = async (): Promise<DynamicSiteConfigResult> => {
    try {
      const data = await getRawSiteConfigData(request);
      if (data) {
        const rawSite = data.site || {};
        const mergedSite = deepMerge(siteConfig, {
          ...rawSite,
          cursorEffect: readCursorEffect(data.cursorEffect ?? rawSite.cursorEffect ?? siteConfig.cursorEffect),
          liquidGlassMode: data.liquidGlassMode || rawSite.liquidGlassMode || siteConfig.liquidGlassMode || "none",
        });
        if (mergedSite.title && (!mergedSite.banner?.homeText?.title || mergedSite.banner.homeText.title === siteConfig.title)) {
          mergedSite.banner = {
            ...mergedSite.banner,
            homeText: { ...mergedSite.banner?.homeText, title: mergedSite.title },
          };
        }
        return {
          site: mergedSite,
          profile: deepMerge(profileConfig, data.profile || {}),
          music: deepMerge(musicConfig, data.music || {}),
          announcement: deepMerge(announcementConfig, data.announcement || {}),
          footer: deepMerge(footerConfig, data.footer || {}),
        };
      }
    } catch {}

    return {
      site: structuredClone(siteConfig),
      profile: structuredClone(profileConfig),
      music: structuredClone(musicConfig),
      announcement: structuredClone(announcementConfig),
      footer: structuredClone(footerConfig),
    };
  };

  if (request) {
    const pending = fetchConfig();
    requestConfigs.set(request, pending);
    return pending;
  }
  cachedTime = now;
  cachedPromise = fetchConfig();
  return cachedPromise;
}
