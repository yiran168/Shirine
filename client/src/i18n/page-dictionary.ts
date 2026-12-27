import { zh_CN } from "./languages/zh_CN.ts";
import type { DictionaryCode, Translation } from "./translation.ts";

// Only the browser build uses this provider. Read the server-selected UI
// language once, before any islands mount. Never infer it from article.lang.
let page: { code: DictionaryCode; labels: Translation } | undefined;

export function getDictionary(code: DictionaryCode): Translation {
	if (code === "zh_CN") return zh_CN;
	if (!page) {
		const data = document.querySelector<HTMLScriptElement>("body > script[data-reader-messages]");
		if (data?.textContent) {
			try {
				const labels = JSON.parse(data.textContent);
				if (typeof labels?.home === "string" && typeof labels?.search === "string") {
					page = { code: data.dataset.readerMessages as DictionaryCode, labels };
				}
			} catch { /* A partial document can still use the bundled default. */ }
		}
	}
	return page?.code === code ? page.labels : zh_CN;
}
