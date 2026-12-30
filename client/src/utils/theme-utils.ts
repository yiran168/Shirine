import { browserStorage } from "@utils/browser-storage";
import {
	MC_ROLES,
	MC_SPECS,
	MC_STYLES,
	type McSpec,
	type McStyle,
	resolveScheme,
} from "@utils/mc-utils";
import { getDefaultSpec as fallbackSpec, getDefaultStyle as fallbackStyle } from "@/config/siteConfig";

const STYLE_KEY = "mc-style";
const SPEC_KEY = "mc-spec";
const appliedSchemes = new WeakMap<HTMLElement, ReturnType<typeof resolveScheme>>();

/** CSS custom-property names emitted for each M3/M3E role. */
const roleProperties = MC_ROLES.map((role) => [
	role,
	"--mc-" + role.replace(/[A-Z]/g, (letter) => "-" + letter.toLowerCase()),
] as const);

export function isMcStyle(v: string): v is McStyle {
	return (MC_STYLES as readonly string[]).includes(v);
}

export function isMcSpec(v: string): v is McSpec {
	return (MC_SPECS as readonly string[]).includes(v);
}

function paletteConfig() {
	return typeof document === "undefined" ? undefined : document.getElementById("config-carrier")?.dataset;
}

export function isColorFixed(): boolean {
	return paletteConfig()?.colorFixed === "true";
}

export function getDefaultStyle(): McStyle {
	const value = paletteConfig()?.colorStyle || fallbackStyle();
	return isMcStyle(value) ? value : "tonalSpot";
}

export function getDefaultSpec(): McSpec {
	const value = paletteConfig()?.colorSpec || fallbackSpec();
	return isMcSpec(value) ? value : "2025";
}

export function getStyle(): McStyle {
	const stored = !isColorFixed() && browserStorage.getItem(STYLE_KEY);
	return stored && isMcStyle(stored) ? stored : getDefaultStyle();
}

export function getSpec(): McSpec {
	const stored = !isColorFixed() && browserStorage.getItem(SPEC_KEY);
	return stored && isMcSpec(stored) ? stored : getDefaultSpec();
}

export function setStyle(style: McStyle): void {
	if (style === getDefaultStyle()) browserStorage.removeItem(STYLE_KEY);
	else browserStorage.setItem(STYLE_KEY, style);
	applyCurrentScheme();
}

export function setSpec(spec: McSpec): void {
	if (spec === getDefaultSpec()) browserStorage.removeItem(SPEC_KEY);
	else browserStorage.setItem(SPEC_KEY, spec);
	applyCurrentScheme();
}

/**
 * Recompute and apply the dynamic M3/M3E scheme for the current hue, style,
 * spec and light/dark mode, writing concrete hex values onto CSS custom
 * properties on `:root`.
 */
export function applyCurrentScheme(): void {
	const root = document.querySelector(":root") as HTMLElement | null;
	if (!root) return;

	const value = Number(root.style.getPropertyValue("--hue").trim() || "240");
	const hue = Number.isFinite(value) && value >= 0 && value <= 360 ? value : 240;
	const isDark = root.classList.contains("dark");
	const style = getStyle();
	const spec = getSpec();
	const scheme = resolveScheme(hue, isDark, style, spec);
	if (appliedSchemes.get(root) === scheme && root.style.getPropertyValue("--mc-primary") === scheme.primary) return;

	for (const [role, cssVar] of roleProperties) {
		const value = scheme[role];
		if (value) {
			root.style.setProperty(cssVar, value);
		} else {
			root.style.removeProperty(cssVar);
		}
	}
	appliedSchemes.set(root, scheme);
}
