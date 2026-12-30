/**
 * Material 3 dynamic color engine (Shirine).
 *
 * Thin wrapper over Google's `@material/material-color-utilities` (HCT color
 * space) — the same algorithm family FolkPatch's MaterialKolor wraps — so both
 * the MD3 (2021) and M3 Expressive (2025) design specs and all 9 palette styles
 * (TonalSpot, Vibrant, Content, Expressive, …) resolve to real HCT tonal
 * palettes.
 *
 * The seed is derived from the existing `--hue` (0-360) so the hue slider keeps
 * working as before; the engine returns concrete hex values for every M3 role.
 */
import {
	type DynamicScheme,
	Hct,
	SchemeContent,
	SchemeExpressive,
	SchemeFidelity,
	SchemeFruitSalad,
	SchemeMonochrome,
	SchemeNeutral,
	SchemeRainbow,
	SchemeTonalSpot,
	SchemeVibrant,
} from "@material/material-color-utilities";

/** Palette style — mirrors `com.materialkolor.PaletteStyle`. */
export const MC_STYLES = [
	"tonalSpot",
	"vibrant",
	"content",
	"expressive",
	"rainbow",
	"fruitSalad",
	"monochrome",
	"neutral",
	"fidelity",
] as const;
export type McStyle = (typeof MC_STYLES)[number];

/** Design spec version — mirrors `ColorSpec.SpecVersion`. */
export const MC_SPECS = ["2021", "2025"] as const;
export type McSpec = (typeof MC_SPECS)[number];

/** Hue used by the dynamic engine's seed (mid-tone, medium chroma). */
const SEED_CHROMA = 60;
const SEED_TONE = 50;

/**
 * Build a seed ARGB from a hue (0-360). Uses a fixed chroma/tone so every hue
 * produces a usable, vibrant-but-not-muddy seed color.
 */
export function seedFromHue(hue: number): number {
	return Hct.from(hue, SEED_CHROMA, SEED_TONE).toInt();
}

// One list drives both resolution and the corresponding --mc-* variables.
export const MC_ROLES = [
	"primary", "onPrimary", "primaryContainer",
	"onPrimaryContainer", "inversePrimary", "primaryFixed",
	"primaryFixedDim", "onPrimaryFixed", "onPrimaryFixedVariant",
	"secondary", "onSecondary", "secondaryContainer",
	"onSecondaryContainer", "secondaryFixed", "secondaryFixedDim",
	"onSecondaryFixed", "onSecondaryFixedVariant", "tertiary",
	"onTertiary", "tertiaryContainer", "onTertiaryContainer",
	"tertiaryFixed", "tertiaryFixedDim", "onTertiaryFixed",
	"onTertiaryFixedVariant", "error", "onError",
	"errorContainer", "onErrorContainer", "surface",
	"surfaceDim", "surfaceBright", "surfaceContainerLowest",
	"surfaceContainerLow", "surfaceContainer", "surfaceContainerHigh",
	"surfaceContainerHighest", "onSurface", "surfaceVariant",
	"onSurfaceVariant", "outline", "outlineVariant",
	"inverseSurface", "inverseOnSurface", "shadow",
	"scrim", "surfaceTint", "primaryDim",
	"secondaryDim", "tertiaryDim", "errorDim",
] as const;
type ColorRole = (typeof MC_ROLES)[number];

/** Build the DynamicScheme for a style. */
function buildScheme(
	style: McStyle,
	isDark: boolean,
	seed: number,
	spec: McSpec,
): DynamicScheme {
	const hct = Hct.fromInt(seed);
	switch (style) {
		case "content":
			return new SchemeContent(hct, isDark, 0, spec);
		case "expressive":
			return new SchemeExpressive(hct, isDark, 0, spec);
		case "fidelity":
			return new SchemeFidelity(hct, isDark, 0, spec);
		case "fruitSalad":
			return new SchemeFruitSalad(hct, isDark, 0, spec);
		case "monochrome":
			return new SchemeMonochrome(hct, isDark, 0, spec);
		case "neutral":
			return new SchemeNeutral(hct, isDark, 0, spec);
		case "rainbow":
			return new SchemeRainbow(hct, isDark, 0, spec);
		case "vibrant":
			return new SchemeVibrant(hct, isDark, 0, spec);
		case "tonalSpot":
		default:
			return new SchemeTonalSpot(hct, isDark, 0, spec);
	}
}

function argbToHex(argb: number): string {
	return `#${[16, 8, 0]
		.map((shift) => ((argb >> shift) & 0xff).toString(16).padStart(2, "0"))
		.join("")}`;
}

export type McScheme = Record<ColorRole, string | null>;
type Preview = Pick<McScheme, "primary" | "secondary" | "tertiary">;
const schemeCache = new Map<string, McScheme>();
const previewCache = new Map<string, Preview>();

function remember<T>(cache: Map<string, T>, key: string, value: T): T {
	if (cache.size >= 32) cache.delete(cache.keys().next().value!);
	cache.set(key, value);
	return value;
}

function color(scheme: DynamicScheme, role: ColorRole): string | null {
	const resolver = scheme.colors[role]();
	return resolver ? argbToHex(resolver.getArgb(scheme)) : null;
}

function schemeKey(hue: number, dark: boolean, style: McStyle, spec: McSpec) {
	return [hue, dark, style, spec].join(":");
}

/** The active theme needs all roles, including the optional dim colors. */
export function resolveScheme(
	hue: number,
	isDark: boolean,
	style: McStyle,
	spec: McSpec,
): McScheme {
	const key = schemeKey(hue, isDark, style, spec);
	const cached = schemeCache.get(key);
	if (cached) return cached;
	const scheme = buildScheme(style, isDark, seedFromHue(hue), spec);
	const out = {} as McScheme;
	for (const role of MC_ROLES) out[role] = color(scheme, role);
	return remember(schemeCache, key, out);
}

/** Swatches share a single seed. Previewing other styles must not evict the
 * active theme or its light/dark counterpart while the slider moves. */
export function previewSchemes(hue: number, dark: boolean, spec: McSpec) {
	let seed: number | undefined;
	return MC_STYLES.map((style) => {
		const key = schemeKey(hue, dark, style, spec);
		const cached: Preview | undefined = previewCache.get(key) ?? schemeCache.get(key);
		if (cached) return { style, colors: cached };
		const scheme = buildScheme(style, dark, seed ??= seedFromHue(hue), spec);
		const colors = remember(previewCache, key, {
			primary: color(scheme, "primary"),
			secondary: color(scheme, "secondary"),
			tertiary: color(scheme, "tertiary"),
		});
		return { style, colors };
	});
}
