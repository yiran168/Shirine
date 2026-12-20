export const legalLanguages = ["default", "zh_CN", "zh_TW", "en", "ja"] as const;
export const legalKinds = ["terms", "privacy"] as const;
export type LegalLanguage = typeof legalLanguages[number];
export type LegalKind = typeof legalKinds[number];
type LegalMap<T> = Record<LegalLanguage, Record<LegalKind, T>>;
export type LegalSettings = { pages: LegalMap<number>; inMenu: boolean };
export type LegalLinks = Partial<Record<LegalLanguage,Partial<Record<LegalKind,string>>>>;

export function emptyLegal(): LegalSettings {
  return { pages: Object.fromEntries(legalLanguages.map(lang =>
    [lang, {terms:0,privacy:0}])) as LegalMap<number>, inMenu:false };
}
export function parseLegal(value: unknown): LegalSettings | null {
  if (!value || typeof value !== "object" || !("inMenu" in value) || typeof value.inMenu !== "boolean" ||
      !("pages" in value) || !value.pages || typeof value.pages !== "object") return null;
  const parsed = emptyLegal();
  parsed.inMenu = value.inMenu;
  for (const lang of legalLanguages) {
    const pair = (value.pages as LegalSettings["pages"])[lang];
    for (const kind of legalKinds) {
      const id = pair?.[kind];
      if (!Number.isSafeInteger(id) || id < 0) return null;
      parsed.pages[lang][kind] = id;
    }
  }
  return parsed;
}

export function legalIds(settings: LegalSettings) {
  return [...new Set(Object.values(settings.pages).flatMap(v => [v.terms,v.privacy]).filter(Boolean))];
}
export function legalSlug(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length < 512 && !/[\x00-\x20\x7f\\/%?#]/.test(value)
    && ![".", "..", "skills", "devices", "projects"].includes(value);
}

export function legalHrefs(links: LegalLinks | undefined, lang: Exclude<LegalLanguage,"default">) {
  return legalKinds.flatMap(kind => {
    const slug = links?.[lang]?.[kind] || links?.default?.[kind];
    if (!legalSlug(slug)) return [];
    const path = slug === "about" ? "/about/" : "/pages/" + encodeURIComponent(slug) + "/";
    return [{ kind, href: path + "?lang=" + encodeURIComponent(lang) }];
  });
}
