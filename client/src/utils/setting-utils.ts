import { readingChange } from "./data-saver";
import { browserStorage } from "@utils/browser-storage";
import {
	AUTO_MODE,
	DARK_MODE,
	DEFAULT_THEME,
	LIGHT_MODE,
	TEXTURE_CHANGE_EVENT,
	TEXTURE_OPACITY_KEY,
	TEXTURE_PRESET_KEY,
	THEME_CHANGE_EVENT,
	WALLPAPER_MODE_CHANGE_EVENT,
	WALLPAPER_MODE_KEY,
} from "@constants/constants.ts";
import { applyCurrentScheme, isColorFixed } from "@utils/theme-utils";
import { validTexture, validWallpaper } from "../../../shared/appearance";
import { expressiveCodeConfig } from "@/config/expressiveCodeConfig";
import { siteConfig } from "@/config/siteConfig";
import type { LIGHT_DARK_MODE, WallpaperMode } from "@/types/config";
import type { TexturePreset } from "@/types/textureConfig";

export { validTexture as isTexturePreset, validWallpaper as isWallpaperMode };

export function getDefaultTexturePreset(): TexturePreset {
	const textureCfg =
		typeof siteConfig.texture === "object" ? siteConfig.texture : undefined;
	const fallback = textureCfg?.defaultPreset ?? "starlight";
	const value =
		document.getElementById("config-carrier")?.dataset.texturePreset;
	return validTexture(value) ? value : fallback;
}

export function getStoredTexturePreset(): TexturePreset {
	const value = browserStorage.getItem(TEXTURE_PRESET_KEY);
	return validTexture(value) ? value : getDefaultTexturePreset();
}

export function setTexturePreset(preset: TexturePreset): void {
	if (preset === getDefaultTexturePreset()) browserStorage.removeItem(TEXTURE_PRESET_KEY);
	else browserStorage.setItem(TEXTURE_PRESET_KEY, preset);
	document.documentElement.dataset.texturePreset = preset;
	window.dispatchEvent(
		new CustomEvent(TEXTURE_CHANGE_EVENT, {
			detail: { preset, opacity: getStoredTextureOpacity() },
		}),
	);
}

export function getDefaultTextureOpacity(): number {
	const textureCfg =
		typeof siteConfig.texture === "object" ? siteConfig.texture : undefined;
	const fallback = textureCfg?.defaultOpacity ?? 0.12;
	const carrier = document.getElementById("config-carrier");
	const val = carrier?.dataset.textureOpacity;
	if (val) {
		const parsed = Number.parseFloat(val);
		if (!Number.isNaN(parsed) && parsed >= 0 && parsed <= 1) {
			return parsed;
		}
	}
	return fallback;
}

export function getStoredTextureOpacity(): number {
	const value = browserStorage.getItem(TEXTURE_OPACITY_KEY);
	if (value) {
		const parsed = Number.parseFloat(value);
		if (!Number.isNaN(parsed) && parsed >= 0 && parsed <= 1) {
			return parsed;
		}
	}
	return getDefaultTextureOpacity();
}

export function setTextureOpacity(opacity: number): void {
	const clamped = Math.min(Math.max(opacity, 0), 1);
	if (clamped === getDefaultTextureOpacity()) browserStorage.removeItem(TEXTURE_OPACITY_KEY);
	else browserStorage.setItem(TEXTURE_OPACITY_KEY, String(clamped));
	document.documentElement.style.setProperty(
		"--texture-opacity",
		String(clamped),
	);
	window.dispatchEvent(
		new CustomEvent(TEXTURE_CHANGE_EVENT, {
			detail: { preset: getStoredTexturePreset(), opacity: clamped },
		}),
	);
}

export function getDefaultWallpaperMode(): WallpaperMode {
	const value =
		document.getElementById("config-carrier")?.dataset.wallpaperMode;
	return validWallpaper(value) ? value : "banner";
}

export function getStoredWallpaperMode(): WallpaperMode {
	const value = browserStorage.getItem(WALLPAPER_MODE_KEY);
	return validWallpaper(value) ? value : getDefaultWallpaperMode();
}

export function setWallpaperMode(mode: WallpaperMode): void {
	if (mode === getDefaultWallpaperMode()) browserStorage.removeItem(WALLPAPER_MODE_KEY);
	else browserStorage.setItem(WALLPAPER_MODE_KEY, mode);
	document.documentElement.dataset.wallpaperMode = mode;
	window.dispatchEvent(
		new CustomEvent(WALLPAPER_MODE_CHANGE_EVENT, { detail: { mode } }),
	);
}

export function getDefaultHue(): number {
	const configCarrier = typeof document === "undefined" ? null : document.getElementById("config-carrier");
	const configured = Number(configCarrier?.dataset.hue ?? 240);
	return Number.isFinite(configured) && configured >= 0 && configured <= 360 ? configured : 240;
}

export function getHue(): number {
	if (isColorFixed()) return getDefaultHue();
	let stored = browserStorage.getItem("hue");
	// Migrate previous pink defaults once; later intentional choices remain valid.
	if (browserStorage.getItem("shirine-hue-default-v2") !== "1") {
		if (stored === "315" || stored === "320") {
			stored = null;
			browserStorage.removeItem("hue");
		}
		browserStorage.setItem("shirine-hue-default-v2", "1");
	}
	const value = stored === null || stored.trim() === "" ? NaN : Number(stored);
	return Number.isFinite(value) && value >= 0 && value <= 360 ? value : getDefaultHue();
}

export function setHue(hue: number): void {
	if (hue === getDefaultHue()) browserStorage.removeItem("hue");
	else browserStorage.setItem("hue", String(hue));
	const r = document.querySelector(":root") as HTMLElement;
	if (!r) {
		return;
	}
	r.style.setProperty("--hue", String(hue));
	applyCurrentScheme();
}

// A rapid sequence of changes must keep transitions suppressed until the
// latest palette, including the code highlighting colors, has painted.
let themeFrame: number | undefined;

export function applyThemeToDocument(theme: LIGHT_DARK_MODE) {
	const root = document.documentElement;
	root.classList.add("theme-switching");
	if (themeFrame !== undefined) cancelAnimationFrame(themeFrame);
	themeFrame = requestAnimationFrame(() => {
		themeFrame = requestAnimationFrame(() => {
			themeFrame = undefined;
			root.classList.remove("theme-switching");
		});
	});
	switch (theme) {
		case LIGHT_MODE:
			document.documentElement.classList.remove("dark");
			break;
		case DARK_MODE:
			document.documentElement.classList.add("dark");
			break;
		case AUTO_MODE:
			if (window.matchMedia("(prefers-color-scheme: dark)").matches) {
				document.documentElement.classList.add("dark");
			} else {
				document.documentElement.classList.remove("dark");
			}
			break;
	}

	// Set the theme for Expressive Code based on current mode
	// (light/dark code block themes)
	const isDark = document.documentElement.classList.contains("dark");
	document.documentElement.setAttribute(
		"data-theme",
		isDark
			? (expressiveCodeConfig.darkTheme ?? expressiveCodeConfig.theme)
			: (expressiveCodeConfig.lightTheme ?? expressiveCodeConfig.theme),
	);

	// 广播明暗状态变化，供按需加载的第三方组件（如 giscus iframe）同步主题
	window.dispatchEvent(
		new CustomEvent(THEME_CHANGE_EVENT, { detail: { isDark } }),
	);

	// Dark mode affects the resolved M3/M3E scheme
	applyCurrentScheme();
}

export function setTheme(theme: LIGHT_DARK_MODE): void {
	browserStorage.setItem("theme", theme);
	applyThemeToDocument(theme);
}

export function getStoredTheme(): LIGHT_DARK_MODE {
	return (browserStorage.getItem("theme") as LIGHT_DARK_MODE) || DEFAULT_THEME;
}

const MOTION_KEY = "mc-motion";

/** 是否开启「减少动态效果」（手动覆盖 prefers-reduced-motion） */
export function getMotionPreference(): boolean {
	return browserStorage.getItem(MOTION_KEY) === "reduced";
}

export function applyMotionPreference(reduced: boolean): void {
	if (document.documentElement.classList.contains("motion-reduced")===reduced)return;
	document.documentElement.classList.toggle("motion-reduced", reduced);
	window.dispatchEvent(new Event(readingChange));
}

export function setMotionPreference(reduced: boolean): void {
	browserStorage.setItem(MOTION_KEY, reduced ? "reduced" : "full");
	applyMotionPreference(reduced);
}
