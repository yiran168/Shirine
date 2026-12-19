// 循环依赖规避：navBarConfig 等配置消费 i18n，本模块只允许从具体文件导入 siteConfig，
// 禁止走 @/config barrel（见 src/config/README.md）
import { siteConfig } from "../config/siteConfig.ts";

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

if (typeof window !== "undefined") {
	window.addEventListener("shirine-lang-change", (e: Event) => {
		const detail = (e as CustomEvent).detail;
		if (detail?.lang) {
			setSiteLang(detail.lang);
		}
	});
}
