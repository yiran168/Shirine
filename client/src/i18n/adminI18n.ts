import { normalizePermissionLang } from "./permission";
import type { AdminLang } from "./admin-entry";

export { SUPPORTED_LANGUAGES, type LanguageOption } from "./language-options";
export type { AdminLang };

const loaders = {
  zh_CN: () => import("./admin/admin-zh_CN"),
  zh_TW: () => import("./admin/admin-zh_TW"),
  en: () => import("./admin/admin-en"),
  ja: () => import("./admin/admin-ja"),
} satisfies Record<AdminLang, () => Promise<unknown>>;

type AdminText = Awaited<ReturnType<(typeof loaders)[AdminLang]>>["default"];
const loaded = new Map<AdminLang, AdminText>();
const pending = new Map<AdminLang, Promise<AdminText>>();

// Prepare the dictionary before mounting the dashboard or updating the reactive
// locale. A delayed import may populate its own cache, never change the UI.
export function loadAdminText(lang: string): AdminText | Promise<AdminText> {
  const code = normalizePermissionLang(lang);
  const existing = loaded.get(code) ?? pending.get(code);
  if (existing) return existing;
  const request = loaders[code]().then(({ default: text }) => {
    loaded.set(code, text);
    return text;
  }).finally(() => pending.delete(code));
  pending.set(code, request);
  return request;
}

// The synchronous API is used in derived Svelte values and in the guide.
export function getAdminText(lang = "zh_CN"): AdminText {
  const code = normalizePermissionLang(lang);
  const text = loaded.get(code);
  if (!text) throw new Error("Admin language has not been prepared: " + code);
  return text;
}

export const adminI18n = {
  get zh_CN() { return getAdminText("zh_CN"); },
  get zh_TW() { return getAdminText("zh_TW"); },
  get en() { return getAdminText("en"); },
  get ja() { return getAdminText("ja"); },
} satisfies Record<AdminLang, AdminText>;
