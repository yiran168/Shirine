import { getCurrentLang } from "./current-language.ts";
import type I18nKey from "./i18nKey.ts";
import { getDictionary } from "./dictionaries.ts";

export type Translation = {
	[K in I18nKey]: string;
};

const map = {
	es: "es",
	en: "en",
	en_us: "en",
	en_gb: "en",
	en_au: "en",
	zh_cn: "zh_CN",
	zh_tw: "zh_TW",
	ja: "ja",
	ja_jp: "ja",
	ko: "ko",
	ko_kr: "ko",
	th: "th",
	th_th: "th",
	vi: "vi",
	vi_vn: "vi",
	id: "id",
	tr: "tr",
	tr_tr: "tr",
} as const;

export type DictionaryCode = (typeof map)[keyof typeof map];

export { getCurrentLang, setServerLanguageResolver, setSiteLang } from "./current-language.ts";

/** Accept only supported UI locales before using a request value in Intl or cookies. */
export function normalizeUiLanguage(lang?: string | null): string | undefined {
	if (!lang || typeof lang !== "string") return undefined;
	const key = lang.toLowerCase().replace("-", "_");
	if (!Object.hasOwn(map, key)) return undefined;
	const [language, region] = key.split("_");
	return region ? `${language}_${region.toUpperCase()}` : language;
}

export function dictionaryCode(lang: string): DictionaryCode {
	const key = lang.toLowerCase().replace("-", "_");
	return Object.hasOwn(map, key) ? map[key as keyof typeof map] : "zh_CN";
}

export function getTranslation(lang: string): Translation {
	return getDictionary(dictionaryCode(lang));
}

export function albumPhotoCount(count: number, lang = getCurrentLang()): string {
	const code = dictionaryCode(lang);
	const unit = count === 1 && code === "en" ? "photo"
		: count === 1 && code === "es" ? "foto" : getDictionary(code).albumsPhotos;
	return `${count} ${unit}`;
}

export function i18n(key: I18nKey, langOverride?: string): string {
	const lang = langOverride || getCurrentLang();
	return getTranslation(lang)[key];
}
