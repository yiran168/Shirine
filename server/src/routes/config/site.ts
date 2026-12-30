import { fitsContentRow, tooLarge } from "../../../../shared/content-size";
import { Hono } from "hono";
import type { Env, Variables } from "../../types";
import { getDb, schema } from "../../db";
import { requireAdmin } from "../../core/middleware";
import { sanitizeR2Url } from "../../utils/url";
import { validAppearance, sameAppearance, type Appearance } from "../../../../shared/appearance-presets";
import { writeAppearance, siteAppearance, AppearanceConflict } from "../../core/config/appearance";
import { validLayout } from "../../../../shared/reading-layout";
import { validGlass, validTexture, validWallpaper } from "../../../../shared/appearance";
import { validBannerFocus } from "../../../../shared/cover-focus";
import { musicTrackError, trackId, validMusicReturnMode } from "../../../../shared/music";
import { readCursorEffect, sameCursor, validCursorEffect, type CursorEffect } from "../../../../shared/cursor-effect";
import { collectionKeys, isCollectionKey, isCollectionList, isSettingsObject } from "../../../../shared/site-sections";
import { deepMerge } from "../../../../shared/config-merge";
import { defaultSiteConfig } from "../../core/config/defaults";
import { siteValue, updateConfigRow, type ConfigDb } from "../../core/config/store";

export const siteConfig = new Hono<{ Bindings: Env; Variables: Variables }>();

// URL Sanitizer to prevent javascript: / vbscript: / data: active content injection (V8-P0-16, V10-P0-05)
function sanitizeUrl(rawUrl: unknown): string {
  if (typeof rawUrl !== "string") return "#";
  const trimmed = rawUrl.trim();
  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith("javascript:") ||
    lower.startsWith("vbscript:") ||
    lower.startsWith("data:")
  ) {
    return "#";
  }
  if (
    lower.startsWith("http://") ||
    lower.startsWith("https://") ||
    lower.startsWith("mailto:") ||
    lower.startsWith("tel:") ||
    lower.startsWith("/") ||
    lower.startsWith("#")
  ) {
    return trimmed;
  }
  // Auto-prefix domains like store.steampowered.com, facebook.com, github.com
  if (/^[a-zA-Z0-9][-a-zA-Z0-9]*\.[a-zA-Z]{2,}/.test(trimmed)) {
    return "https://" + trimmed;
  }
  // Safe relative paths like assets/images/... or ./assets/... (V10-P0-05)
  if (lower.startsWith("assets/") || lower.startsWith("./assets/")) {
    return "/" + trimmed.replace(/^\.\//, "");
  }
  return "#";
}

class CursorConflict extends Error {
  constructor(readonly current: CursorEffect) {
    super("前台默认效果已在其他窗口修改");
  }
}

const objectKeys = ["site", "profile", "announcement", "music", "sidebar", "footer", "friendApplyInfo"] as const;
type ObjectKey = typeof objectKeys[number];
function isObjectKey(key: string): key is ObjectKey {
  return objectKeys.some(name => key === name);
}
class SiteConfigTooLarge extends Error {}

function patchSiteDomain(
  db: ConfigDb,
  key: ObjectKey,
  patch: Record<string, unknown>,
  previousCursor?: CursorEffect,
  previousAppearance?: Appearance,
) {
  let before: Appearance, after: Appearance;
  return updateConfigRow(db, schema.siteConfigs, key, stored => {
    if (previousCursor && validCursorEffect(patch.cursorEffect)) {
      const latest = readCursorEffect(stored.cursorEffect);
      if (!sameCursor(latest, previousCursor) && !sameCursor(latest, patch.cursorEffect)) {
        throw new CursorConflict(latest);
      }
    }
    const merged = deepMerge(deepMerge(defaultSiteConfig[key], stored), patch);
    if (!fitsContentRow({ key, merged })) throw new SiteConfigTooLarge();
    if (key==="site") {
      before=siteAppearance(stored);
      after=siteAppearance(merged);
      if (previousAppearance && !sameAppearance(before,previousAppearance) && !sameAppearance(before,after)) {
        throw new AppearanceConflict(before);
      }
    }
    return merged;
  }, key==="site" ? (raw,value)=>writeAppearance(db,raw,value,before,after) : undefined);
}

async function writeDomain(db: ConfigDb, key: string, data: unknown) {
  const value = JSON.stringify(data);
  const updatedAt = new Date();
  await db.insert(schema.siteConfigs).values({ key, value, updatedAt })
    .onConflictDoUpdate({ target: schema.siteConfigs.key, set: { value, updatedAt } });
}

function optionalRange(value: unknown, max: number, allowNumericText: boolean) {
  if (value === undefined) return true;
  const n = allowNumericText && typeof value === "string" && value.trim() ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= max;
}

// Admin: Save Site Configs (supports both domain updates and flat admin form #23, #76)
siteConfig.put("/site", requireAdmin, async (c) => {
  try {
    const db = getDb(c.env.DB);
    const body = await c.req.json();

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return c.json({ success: false, error: "站点配置格式不正确" }, 400);
    }
    if (typeof body.announcement === "string") {
      body.announcementContent ??= body.announcement;
      delete body.announcement;
    }
    if (body.domain === "announcement" && "config" in body) body.config = siteValue(body.domain, body.config);
    if (Object.values(body).some(v=>!fitsContentRow({v}))) return c.json(tooLarge,413);
    // Validate every supported request shape before writing any site settings.
    const domain = typeof body.domain === "string" && "config" in body ? body.domain : undefined;
    if (domain !== undefined && (!domain || ["__proto__", "prototype", "constructor"].includes(domain))) {
      return c.json({ success: false, error: "Invalid configuration domain" }, 400);
    }
    for (const key of objectKeys) {
      if ((key in body && !isSettingsObject(body[key])) || (domain === key && !isSettingsObject(body.config))) {
        return c.json({ success: false, error: "Expected a settings object" }, 400);
      }
    }
    for (const key of collectionKeys) {
      if ((key in body && !isCollectionList(body[key], key)) || (domain === key && !isCollectionList(body.config, key))) {
        return c.json({ success: false, error: "Invalid collection data" }, 400);
      }
    }
    for (const site of [body, body.site, body.domain === "site" ? body.config : undefined]) {
      const flat = site === body;
      const wallpaper = site?.wallpaperMode;
      if (wallpaper !== undefined &&
          !(flat ? validWallpaper(wallpaper) : isSettingsObject(wallpaper) && validWallpaper(wallpaper.defaultMode)))
        return c.json({ success: false, error: "壁纸模式无效" }, 400);
      if (!optionalRange(flat ? site.themeHue : site?.themeColor?.hue, 360, flat))
        return c.json({ success: false, error: "主题色相应在 0 到 360 之间" }, 400);
      if (!optionalRange(flat ? site.textureOpacity : site?.texture?.defaultOpacity, 1, flat))
        return c.json({ success: false, error: "纹理不透明度应在 0 到 1 之间" }, 400);
      if ((site?.texturePreset !== undefined && !validTexture(site.texturePreset)) ||
          (site?.texture?.defaultPreset !== undefined && !validTexture(site.texture.defaultPreset)))
        return c.json({ success: false, error: "背景纹理无效" }, 400);
      if (site?.readingLayout !== undefined && !validLayout(site.readingLayout))
        return c.json({ success: false, code: "INVALID_LAYOUT", error: "卡片或侧栏设置无效" }, 400);
      if (site?.liquidGlassMode !== undefined && !validGlass(site.liquidGlassMode))
        return c.json({ success: false, error: "Invalid liquid glass style" }, 400);
      if (site?.bannerFocus !== undefined && !validBannerFocus(site.bannerFocus))
        return c.json({ success: false, error: "横幅焦点无效" }, 400);
      if (site?.navigation !== undefined) return c.json({ success: false, error: "请使用独立导航设置" }, 400);
      if (site && site.cursorEffect !== undefined && !validCursorEffect(site.cursorEffect)) {
        return c.json({ success: false, code: "INVALID_CURSOR_EFFECT", error: "Invalid cursor effect" }, 400);
      }
    }
    if (body.previousAppearance !== undefined && !validAppearance(body.previousAppearance)) {
      return c.json({success:false,code:"INVALID_APPEARANCE",error:"外观配置格式无效"},400);
    }
    if (body.previousCursorEffect !== undefined &&
        (!validCursorEffect(body.previousCursorEffect) || !validCursorEffect(body.cursorEffect))) {
      return c.json({ success: false, code: "INVALID_CURSOR_EFFECT", error: "Invalid cursor effect" }, 400);
    }
    const music = { tracks: body.musicTracks, autoplay: body.musicAutoplay, returnMode: body.musicReturnMode };
    for (const update of [music, body.music, body.domain === "music" ? body.config : undefined]) {
      if (update === undefined) continue;
      if (!update || typeof update !== "object" || Array.isArray(update)) {
        return c.json({ success: false, error: "音乐配置格式不正确" }, 400);
      }
      if (update.returnMode !== undefined && !validMusicReturnMode(update.returnMode)) {
        return c.json({ success: false, error: "再次进入网站的音乐播放方式无效" }, 400);
      }
      if (update.autoplay !== undefined && typeof update.autoplay !== "boolean") {
        return c.json({ success: false, error: "音乐自动播放开关必须为布尔值" }, 400);
      }
      if (update.tracks !== undefined) {
        const error = musicTrackError(update.tracks);
        if (error) return c.json({ success: false, error }, 400);
        update.tracks = update.tracks.map((track: any, index: number) => ({ ...track, id: trackId(track.id, index) }));
      }
    }

    // 1. Check if flat site fields from admin settings are submitted
    if (
      "title" in body ||
      "subtitle" in body ||
      "lang" in body ||
      "defaultLang" in body ||
      "readingLayout" in body || "themeHue" in body ||
      "themeStyle" in body ||
      "topAppBarAlign" in body ||
      "wallpaperMode" in body ||
      "texturePreset" in body ||
      "textureOpacity" in body ||
      "textureAllowMotion" in body ||
      "bannerDesktop" in body ||
      "bannerMobile" in body ||
      "bannerSubtitles" in body ||
      "publicR2Url" in body ||
      "bannerFocus" in body || "cursorEffect" in body || "liquidGlassMode" in body || "githubUrl" in body
    ) {
      const siteUpdates: Record<string, any> = {};
      if (body.title !== undefined) {
        siteUpdates.title = body.title;
        if (!siteUpdates.banner) siteUpdates.banner = {};
        if (!siteUpdates.banner.homeText) siteUpdates.banner.homeText = {};
        siteUpdates.banner.homeText.title = body.title;
      }
      if (body.subtitle !== undefined) siteUpdates.subtitle = body.subtitle;
      if (body.lang !== undefined || body.defaultLang !== undefined) {
        siteUpdates.lang = body.lang || body.defaultLang;
      }
      if (body.bannerFocus !== undefined) siteUpdates.bannerFocus = body.bannerFocus;
      if (body.cursorEffect !== undefined) siteUpdates.cursorEffect = readCursorEffect(body.cursorEffect);
      if (body.liquidGlassMode !== undefined) siteUpdates.liquidGlassMode = body.liquidGlassMode;
      if (body.readingLayout !== undefined) siteUpdates.readingLayout = body.readingLayout;
      if (body.githubUrl !== undefined) {
        try {
          const link = new URL(String(body.githubUrl));
          if (link.protocol !== "https:") throw new Error("HTTPS required");
          siteUpdates.githubUrl = link.href;
        } catch { return c.json({ success: false, error: "GitHub 跳转地址必须是有效的 HTTPS 地址" }, 400); }
      }
      if (body.themeHue !== undefined || body.themeStyle !== undefined) {
        const hue = Number(body.themeHue);
        siteUpdates.themeColor = {
          ...(body.themeHue !== undefined && { hue: Number.isFinite(hue) ? hue : 240 }),
          ...(body.themeStyle && { style: body.themeStyle }),
        };
      }
      if (body.topAppBarAlign !== undefined) siteUpdates.topAppBar = { contentAlign: body.topAppBarAlign };
      if (body.wallpaperMode !== undefined) siteUpdates.wallpaperMode = { defaultMode: body.wallpaperMode };
      if (body.texturePreset !== undefined || body.textureOpacity !== undefined || body.textureAllowMotion !== undefined || body.allowMotion !== undefined) {
        const opNum = Number(body.textureOpacity);
        const motion = body.textureAllowMotion ?? body.allowMotion;
        siteUpdates.texture = {
          ...(body.texturePreset && { enable: body.texturePreset !== "none", defaultPreset: body.texturePreset }),
          ...(Number.isFinite(opNum) && { defaultOpacity: opNum }),
          ...(motion !== undefined && { allowMotion: Boolean(motion) }),
        };
      }
      if (body.bannerDesktop !== undefined || body.bannerMobile !== undefined || body.bannerSubtitles !== undefined) {
        if (!siteUpdates.banner) siteUpdates.banner = {};
        if (body.bannerDesktop !== undefined) {
          const arr = Array.isArray(body.bannerDesktop) ? body.bannerDesktop : [body.bannerDesktop].filter(Boolean);
          siteUpdates.banner.src = { ...(siteUpdates.banner.src || {}), desktop: arr.map(sanitizeUrl) };
        }
        if (body.bannerMobile !== undefined) {
          const arr = Array.isArray(body.bannerMobile) ? body.bannerMobile : [body.bannerMobile].filter(Boolean);
          siteUpdates.banner.src = { ...(siteUpdates.banner.src || {}), mobile: arr.map(sanitizeUrl) };
        }
        if (body.bannerSubtitles !== undefined) {
          const subs = Array.isArray(body.bannerSubtitles)
            ? body.bannerSubtitles
            : String(body.bannerSubtitles).split("\n").map((s: string) => s.trim()).filter(Boolean);
          if (!siteUpdates.banner.homeText) siteUpdates.banner.homeText = {};
          siteUpdates.banner.homeText.subtitle = subs;
        }
      }

      if (body.publicR2Url !== undefined) {
        siteUpdates.publicR2Url = sanitizeR2Url(body.publicR2Url);
      }

      await patchSiteDomain(db, "site", siteUpdates, body.previousCursorEffect, body.previousAppearance);
    }

    // 1.5 publicR2Url standalone update (persisted directly to D1 site_configs and system_configs)
    if ("publicR2Url" in body) {
      const publicR2Url = sanitizeR2Url(body.publicR2Url);
      await db
        .insert(schema.siteConfigs)
        .values({
          key: "publicR2Url",
          value: JSON.stringify(publicR2Url),
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: schema.siteConfigs.key,
          set: { value: JSON.stringify(publicR2Url), updatedAt: new Date() },
        });

      await db
        .insert(schema.systemConfigs)
        .values({
          key: "publicR2Url",
          value: JSON.stringify(publicR2Url),
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: schema.systemConfigs.key,
          set: { value: JSON.stringify(publicR2Url), updatedAt: new Date() },
        });
    }

    // 2. Profile updates
    if ("authorName" in body || "bio" in body || "avatar" in body || "profileLinks" in body) {
      const profileUpdates: Record<string, any> = {};
      if (body.authorName !== undefined) profileUpdates.name = body.authorName;
      if (body.bio !== undefined) profileUpdates.bio = body.bio;
      if (body.avatar !== undefined) profileUpdates.avatar = sanitizeUrl(body.avatar);
      if (body.profileLinks !== undefined && Array.isArray(body.profileLinks)) {
        profileUpdates.links = body.profileLinks.map((item: any) => ({
          name: String(item.name || "").trim().slice(0, 50),
          icon: String(item.icon || "").trim().slice(0, 100),
          url: sanitizeUrl(item.url),
        }));
      }

      await patchSiteDomain(db, "profile", profileUpdates);
    }

    // 3. Music updates
    if (
      "musicEnable" in body ||
      "musicAutoplay" in body ||
      "musicReturnMode" in body ||
      "musicProvider" in body ||
      "musicVolume" in body ||
      "musicTracks" in body ||
      "musicMetingId" in body ||
      "musicMetingServer" in body
    ) {
      const musicUpdates: Record<string, any> = {};
      if (body.musicEnable !== undefined) musicUpdates.enable = Boolean(body.musicEnable);
      if (music.returnMode !== undefined) musicUpdates.returnMode = music.returnMode;
      if (body.musicAutoplay !== undefined) musicUpdates.autoplay = body.musicAutoplay;
      if (body.musicProvider !== undefined) musicUpdates.provider = body.musicProvider;
      if (body.musicVolume !== undefined) musicUpdates.defaultVolume = Number(body.musicVolume);
      if (music.tracks !== undefined) {
        musicUpdates.tracks = music.tracks;
      }
      if (body.musicMetingId !== undefined || body.musicMetingServer !== undefined) {
        const server = String(body.musicMetingServer || "netease").toLowerCase().trim();
        musicUpdates.meting = {
          ...(body.musicMetingServer !== undefined && { server: server === "qq" ? "tencent" : server }),
          ...(body.musicMetingId !== undefined && { id: String(body.musicMetingId || "14164869977") }),
          type: "playlist",
        };
      }

      await patchSiteDomain(db, "music", musicUpdates);
    }

    // 4. Announcement updates
    if (
      "announcementTitle" in body ||
      "announcementContent" in body ||
      "announcementLinkText" in body ||
      "announcementLinkUrl" in body ||
      "announcementEnable" in body ||
      "announcementLinks" in body
    ) {
      const annUpdates: Record<string, any> = {};
      if (body.announcementEnable !== undefined) annUpdates.enable = Boolean(body.announcementEnable);
      if (body.announcementTitle !== undefined) annUpdates.title = body.announcementTitle;
      if (body.announcementContent !== undefined) annUpdates.content = body.announcementContent;
      if (body.announcementLinks !== undefined && Array.isArray(body.announcementLinks)) {
        annUpdates.links = body.announcementLinks
          .map((l: any) => ({
            text: String(l.text || "").trim(),
            url: sanitizeUrl(l.url),
            external: true,
            enable: l.enable !== false,
          }))
          .filter((l: any) => l.text && l.url && l.url !== "#");
        if (annUpdates.links.length > 0) {
          annUpdates.link = {
            enable: true,
            text: annUpdates.links[0].text,
            url: annUpdates.links[0].url,
          };
        } else {
          annUpdates.link = { enable: false, text: "", url: "" };
        }
      }
      if (body.announcementLinkText !== undefined || body.announcementLinkUrl !== undefined) {
        const safeUrl = sanitizeUrl(body.announcementLinkUrl);
        annUpdates.link = {
          enable: Boolean(body.announcementLinkUrl && safeUrl !== "#"),
          text: body.announcementLinkText || "链接",
          url: safeUrl,
        };
      }

      await patchSiteDomain(db, "announcement", annUpdates);
    }

    // Older integrations still send lists in the flat settings form.
    for (const key of collectionKeys) {
      if (!Array.isArray(body[key])) continue;
      await writeDomain(db, key, body[key]);
    }
    // Legacy object and domain requests use the same compare-and-write as
    // the flat form. A concurrent navigation or profile edit must survive.
    if (body.friendApplyInfo) await patchSiteDomain(db, "friendApplyInfo", body.friendApplyInfo);
    if (domain !== undefined) {
      if (isObjectKey(domain)) await patchSiteDomain(db, domain, body.config, undefined, body.previousAppearance);
      else if (isCollectionKey(domain) || !isSettingsObject(body.config)) {
        await writeDomain(db, domain, body.config);
      } else {
        await updateConfigRow(db, schema.siteConfigs, domain, stored => {
          const merged = deepMerge(stored, body.config);
          if (!fitsContentRow({ domain, merged })) throw new SiteConfigTooLarge();
          return merged;
        });
      }
    } else {
      for (const key of objectKeys) {
        if (key !== "friendApplyInfo" && body[key]) await patchSiteDomain(db, key, body[key], undefined, body.previousAppearance);
      }
    }

    return c.json({ success: true, message: "Site configuration saved successfully" });
  } catch (err: any) {
    if (err instanceof SiteConfigTooLarge) return c.json(tooLarge, 413);
    if (err instanceof AppearanceConflict) {
      return c.json({ success:false,code:"APPEARANCE_CONFLICT",current:err.current,error:err.message },409);
    }
    if (err instanceof CursorConflict) {
      return c.json({ success: false, code: "CURSOR_CONFLICT", current: err.current, error: err.message }, 409);
    }
    return c.json({ success: false, error: "Failed to save site config" }, 500);
  }
});
