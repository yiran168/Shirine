import type { Env } from "../types";
import { emptyLegal, legalIds, legalKinds, legalLanguages, legalSlug, parseLegal,
  type LegalLinks, type LegalSettings } from "../../../shared/legal-pages";

export const legalKey = "legalPages";
export function storedLegal(raw?: string | null): LegalSettings {
  try { return (raw && parseLegal(JSON.parse(raw))) || emptyLegal(); }
  catch { return emptyLegal(); }
}

export async function legalSettings(env: Env) {
  const raw = await env.DB.prepare("SELECT value FROM system_configs WHERE key=?").bind(legalKey).first<string>("value");
  return storedLegal(raw);
}

export async function publicLegal(env: Env, settings: LegalSettings) {
  const ids = legalIds(settings);
  const links: LegalLinks = {};
  const available = new Map<number,string>();
  if (ids.length) {
    const pages = await env.DB.prepare("SELECT id,slug FROM pages WHERE draft=0 AND length(trim(content))>0 AND id IN (" +
      ids.map(()=>"?").join(",") + ")").bind(...ids).all<{ id:number;slug:string }>();
    for (const p of pages.results) if (legalSlug(p.slug)) available.set(p.id,p.slug);
    for (const lang of legalLanguages) {
      for (const kind of legalKinds) {
        const slug = available.get(settings.pages[lang][kind]);
        if (slug) (links[lang] ??= {})[kind] = slug;
      }
    }
  }
  return { links, available };
}
