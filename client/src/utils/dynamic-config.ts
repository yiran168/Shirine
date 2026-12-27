import type { ReadingLayout } from "../../../shared/reading-layout";
import { siteConfig } from "@/config/siteConfig";
import { readGlass } from "../../../shared/appearance";
import { readCursorEffect } from "../../../shared/cursor-effect";
import { profileConfig } from "@/config/profileConfig";
import { musicConfig } from "@/config/musicConfig";
import { announcementConfig } from "@/config/announcementConfig";
import { footerConfig } from "@/config/footerConfig";
import type { TrackDescriptor } from "@/types/musicConfig";
import { getRawSiteConfigData } from "./site-sections";
import { isSettingsObject } from "../../../shared/site-sections";
import { createRequestCache } from "./request-cache";
import { deepMerge as mergeConfig } from "../../../shared/config-merge";

function deepMerge<T extends object>(target: T, value: unknown): T {
  if (!value || typeof value !== "object" || Array.isArray(value)) return target;
  return mergeConfig(target, value);
}

export interface DynamicSiteConfigResult {
  site: typeof siteConfig & {readingLayout?:ReadingLayout};
  profile: typeof profileConfig;
  music: typeof musicConfig & { tracks?: readonly TrackDescriptor[] | TrackDescriptor[] };
  announcement: typeof announcementConfig;
  footer: typeof footerConfig;
}

const configs = createRequestCache();

export function getDynamicSiteConfig(request?: Request): Promise<DynamicSiteConfigResult> {
  return configs.get(request, "layout", async () => {
    try {
      const data = await getRawSiteConfigData(request);
      if (data) {
        const rawSite = isSettingsObject(data.site) ? data.site : {};
        const mergedSite = deepMerge(siteConfig, {
          ...rawSite,
          cursorEffect: readCursorEffect(data.cursorEffect ?? rawSite.cursorEffect ?? siteConfig.cursorEffect),
          liquidGlassMode: readGlass(data.liquidGlassMode ?? rawSite.liquidGlassMode ?? siteConfig.liquidGlassMode),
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
  });
}
