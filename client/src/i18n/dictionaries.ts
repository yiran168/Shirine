import type { DictionaryCode, Translation } from "./translation.ts";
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

const dictionaries = { en, es, id, ja, ko, th, tr, vi, zh_CN, zh_TW } satisfies Record<DictionaryCode, Translation>;

export function getDictionary(code: DictionaryCode): Translation {
	return dictionaries[code];
}
