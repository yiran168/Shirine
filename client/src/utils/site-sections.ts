import { collectionRows, isSettingsObject } from "../../../shared/site-sections";
import { readerLayout } from "../services/reader-api";

// Site sections accept a range of legacy object shapes. Keep that adaptation
// at the UI boundary rather than in the shared transport.
export const getRawSiteConfigData = readerLayout;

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

function firstText(...values: unknown[]) {
	return values.find((value): value is string => typeof value === "string" && !!value.trim()) ?? "";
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
	const info = siteCfg?.friendApplyInfo;
	if (isSettingsObject(info)) {
		return {
			name: firstText(info.name, defaultInfo.name),
			url: firstText(info.url, defaultInfo.url),
			avatar: firstText(info.avatar, defaultInfo.avatar),
			desc: firstText(info.desc, defaultInfo.desc),
		};
	}
	if (siteCfg) {
		const site = isSettingsObject(siteCfg.site) ? siteCfg.site : {};
		const profile = isSettingsObject(siteCfg.profile) ? siteCfg.profile : {};
		return {
			name: firstText(site.title, siteCfg.title, siteCfg.name, defaultInfo.name),
			url: firstText(siteCfg.site, site.site, request ? new URL(request.url).origin : defaultInfo.url),
			avatar: firstText(siteCfg.avatar, profile.avatar, defaultInfo.avatar),
			desc: firstText(siteCfg.bio, profile.bio, siteCfg.subtitle, defaultInfo.desc),
		};
	}
	return defaultInfo;
}
