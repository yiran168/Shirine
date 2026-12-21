import { collectionRows, layoutConfigPath } from "../../../shared/site-sections";
import { fetchApi } from "../services/ssr-api";
import { createRequestCache } from "./request-cache";

const siteRequests = createRequestCache();

export function getRawSiteConfigData(request?: Request): Promise<any> {
	return siteRequests.get(request, "site", () => getRawSiteConfigDataUncached(request));
}

async function getRawSiteConfigDataUncached(request?: Request): Promise<any> {
	try {
		const res = await fetchApi(layoutConfigPath(request), request);
		if (res && res.ok) {
			const json = await res.json();
			return json.success === false ? null : json.data || json.config || json.site || null;
		}
	} catch {}
	return null;
}

export async function getDynamicCompass(request?: Request): Promise<any[]> {
  const cfg = await getRawSiteConfigData(request);
  if (Array.isArray(cfg?.compass)) return collectionRows("compass", cfg.compass);
  const { compassData } = await import("../data/compass");
  return compassData;
}

export async function getDynamicAnime(request?: Request): Promise<any[]> {
  const cfg = await getRawSiteConfigData(request);
  if (Array.isArray(cfg?.anime)) {
    const { ANIME_STATUS_META } = await import("./anime/status");
    return collectionRows("anime", cfg.anime).map(row => {
      const item: Record<string, unknown> = row;
      const status = typeof item.status === "string" && Object.hasOwn(ANIME_STATUS_META, item.status)
        ? item.status : "planned";
      return { ...item, status, genres: [...new Set(Array.isArray(item.genres) ? item.genres : [])] };
    });
  }
  const { getAnimeList } = await import("./anime-data");
  return getAnimeList();
}

export async function getDynamicProjects(request?: Request): Promise<any[]> {
	const siteCfg = await getRawSiteConfigData(request);
	if (siteCfg && Array.isArray(siteCfg.projects)) {
		return siteCfg.projects;
	}
	const { projectsData } = await import("../data/projects");
	return projectsData;
}

export async function getDynamicDevices(request?: Request): Promise<any[]> {
	const siteCfg = await getRawSiteConfigData(request);
	if (siteCfg && Array.isArray(siteCfg.devices)) {
		return siteCfg.devices;
	}
	const { devicesData } = await import("../data/devices");
	return devicesData;
}

export async function getDynamicSkills(request?: Request): Promise<any[]> {
	const siteCfg = await getRawSiteConfigData(request);
	if (siteCfg && Array.isArray(siteCfg.skills)) {
		return siteCfg.skills;
	}
	const { skillsData } = await import("../data/skills");
	return skillsData;
}

export async function getDynamicTimeline(request?: Request): Promise<any[]> {
	const siteCfg = await getRawSiteConfigData(request);
	if (siteCfg && Array.isArray(siteCfg.timeline)) {
		return siteCfg.timeline;
	}
	const { timelineData } = await import("../data/timeline");
	return timelineData;
}

export async function getDynamicFriendApplyInfo(request?: Request): Promise<{
	name: string;
	url: string;
	avatar: string;
	desc: string;
}> {
	const defaultInfo = {
		name: "Shirine",
		url: "https://github.com/yiran168/Shirine",
		avatar: "/assets/images/demo-avatar.webp",
		desc: "The rain remembers what the sky forgot to say.",
	};
	const siteCfg = await getRawSiteConfigData(request);
	if (siteCfg && siteCfg.friendApplyInfo && typeof siteCfg.friendApplyInfo === "object") {
		return {
			name: siteCfg.friendApplyInfo.name || defaultInfo.name,
			url: siteCfg.friendApplyInfo.url || defaultInfo.url,
			avatar: siteCfg.friendApplyInfo.avatar || defaultInfo.avatar,
			desc: siteCfg.friendApplyInfo.desc || defaultInfo.desc,
		};
	}
	if (siteCfg) {
		return {
			name: siteCfg.site?.title || siteCfg.title || siteCfg.name || defaultInfo.name,
			url: (typeof siteCfg.site === "string" ? siteCfg.site : siteCfg.site?.site)
				|| (request ? new URL(request.url).origin : defaultInfo.url),
			avatar: siteCfg.avatar || siteCfg.profile?.avatar || defaultInfo.avatar,
			desc: siteCfg.bio || siteCfg.profile?.bio || siteCfg.subtitle || defaultInfo.desc,
		};
	}
	return defaultInfo;
}
