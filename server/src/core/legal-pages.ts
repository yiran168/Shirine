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
  const pages = ids.length ? (await env.DB.prepare("SELECT id,slug FROM pages WHERE draft=0 AND length(trim(content))>0 AND id IN (" +
    ids.map(()=>"?").join(",") + ")").bind(...ids).all<{ id:number;slug:string }>()).results : [];
  return resolveLegalLinks(settings, pages);
}

export function resolveLegalLinks(settings: LegalSettings, pages: readonly { id:number; slug:string }[]) {
  const links: LegalLinks = {};
  const available = new Map<number,string>();
  for (const p of pages) if (legalSlug(p.slug)) available.set(p.id,p.slug);
  for (const lang of legalLanguages) {
    for (const kind of legalKinds) {
      const slug = available.get(settings.pages[lang][kind]);
      if (slug) (links[lang] ??= {})[kind] = slug;
    }
  }
  return { links, available };
}
