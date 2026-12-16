// 循环依赖规避：navBarConfig 等配置消费 i18n，本模块只允许从具体文件导入 siteConfig，
// 禁止走 @/config barrel（见 src/config/README.md）
import { siteConfig } from "../config/siteConfig.ts";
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

let activeRuntimeLang: string | null = null;
let serverLanguage: (() => string | undefined) | undefined;

// Installed by server middleware only; browser bundles do not import Node APIs.
export function setServerLanguageResolver(resolve: () => string | undefined) {
	serverLanguage = resolve;
}

export function setSiteLang(lang: string) {
	if (typeof window === "undefined") return;
	activeRuntimeLang = lang;
}

export function getCurrentLang(): string {
	if (typeof window !== "undefined") {
		// The server has already resolved query, cookie and site preferences.
		// An article's own language may differ from the visitor's interface.
		const root = typeof document === "undefined" ? undefined : document.documentElement;
		const pageLang = root?.dataset?.uiLang || root?.lang;
		if (pageLang) return pageLang.replace("-", "_");
		try {
			const stored = localStorage.getItem("shirine_lang");
			if (stored) return stored;
		} catch {}
	}
	return serverLanguage?.() || activeRuntimeLang || siteConfig.lang || "zh_CN";
}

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

export function i18n(key: I18nKey, langOverride?: string): string {
	const lang = langOverride || getCurrentLang();
	return getTranslation(lang)[key];
}

if (typeof window !== "undefined") {
	window.addEventListener("shirine-lang-change", (e: Event) => {
		const detail = (e as CustomEvent).detail;
		if (detail?.lang) {
			setSiteLang(detail.lang);
		}
	});
}
