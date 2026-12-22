import { getCurrentLang } from "./current-language.ts";
import type I18nKey from "./i18nKey.ts";
import { en } from "./languages/en.ts";
import { es } from "./languages/es.ts";
import { id } from "./languages/id.ts";
import { ja } from "./languages/ja.ts";
import { ko } from "./languages/ko.ts";
import { th } from "./languages/th.ts";
import { tr } from "./languages/tr.ts";
import { vi } from "./languages/vi.ts";
import { zh_CN } from "./languages/zh_CN.ts";
import { zh_TW } from "./languages/zh_TW.ts";

export type Translation = {
	[K in I18nKey]: string;
};

const defaultTranslation = zh_CN;

const map: { [key: string]: Translation } = {
	es: es,
	en: en,
	en_us: en,
	en_gb: en,
	en_au: en,
	zh_cn: zh_CN,
	zh_tw: zh_TW,
	ja: ja,
	ja_jp: ja,
	ko: ko,
	ko_kr: ko,
	th: th,
	th_th: th,
	vi: vi,
	vi_vn: vi,
	id: id,
	tr: tr,
	tr_tr: tr,
};

export { getCurrentLang, setServerLanguageResolver, setSiteLang } from "./current-language.ts";

/** Accept only supported UI locales before using a request value in Intl or cookies. */
export function normalizeUiLanguage(lang?: string | null): string | undefined {
	if (!lang || typeof lang !== "string") return undefined;
	const key = lang.toLowerCase().replace("-", "_");
	if (!Object.hasOwn(map, key)) return undefined;
	const [language, region] = key.split("_");
	return region ? `${language}_${region.toUpperCase()}` : language;
}

export function getTranslation(lang: string): Translation {
	const key = lang.toLowerCase().replace("-", "_");
	return Object.hasOwn(map, key) ? map[key] : defaultTranslation;
}

export function albumPhotoCount(count: number, lang = getCurrentLang()): string {
	const labels = getTranslation(lang);
	const unit = count === 1 && labels === en ? "photo"
		: count === 1 && labels === es ? "foto" : labels.albumsPhotos;
	return `${count} ${unit}`;
}

export function i18n(key: I18nKey, langOverride?: string): string {
	const lang = langOverride || getCurrentLang();
	return getTranslation(lang)[key];
}
