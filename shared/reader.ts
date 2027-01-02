import type { GlassMode } from "./appearance";
import type { LegalLinks } from "./legal-pages";
import { isSettingsObject, type PageSection } from "./site-sections";

// Only data that is identical for every reader at this origin belongs here.
// Posts, albums, unlocks, drafts and account state have their own requests.
export type NavigationPage = { slug: string; title: string; icon?: string | null };
export type PublicSystemConfig = {
  liquidGlassMode?: GlassMode;
  performance?: boolean;
  searchAnalytics?:boolean;
  maintenance?:boolean;
  mascotQuality?:"auto"|"light";
  readingCountsEnabled?: boolean;
  registrationEnabled?: boolean;
  legalLinks?: LegalLinks;
  live2dGuestEnabled?: boolean;
  live2dAdminEnabled?: boolean;
  live2dModel?: string;
  live2dLang?: string;
  live2dQuotes?: string[] | string;
  turnstileEnabled?: boolean;
  commentTurnstileEnabled?: boolean;
  recoveryTurnstileEnabled?: boolean;
  turnstileSiteKey?: string;
  defaultLang?: string;
};

// Partial navigations retain the shell and need only the public feature switches.
export type ReaderPolicy = Required<Pick<PublicSystemConfig, "readingCountsEnabled" | "registrationEnabled">> & Pick<PublicSystemConfig, "performance"|"maintenance"|"searchAnalytics"|"mascotQuality">;

export const layoutKeys = ["site", "profile", "announcement", "music", "footer"] as const;
export type ReaderLayout = Record<typeof layoutKeys[number], Record<string, unknown>>
  & Partial<Record<PageSection, unknown>>;

/** Keep validation of older collection items in collectionRows so that one
 * incomplete item cannot invalidate an otherwise usable document. */
export function isReaderLayout(value: unknown, section?: PageSection): value is ReaderLayout {
  if (!isSettingsObject(value) || !layoutKeys.every(key => isSettingsObject(value[key]))) return false;
  if (!section) return true;
  return section === "friendApplyInfo" ? isSettingsObject(value[section]) : Array.isArray(value[section]);
}

export type ReaderSnapshot = {
  version: 1;
  layout: ReaderLayout;
  system: PublicSystemConfig;
  navigation: NavigationPage[];
  momentCount?: number;
};

export function readerPath(section: PageSection | undefined, stats: boolean) {
  const query = new URLSearchParams();
  if (section) query.set("section", section);
  if (stats) query.set("stats", "1");
  return "/config/reader" + (query.size ? "?" + query : "");
}
