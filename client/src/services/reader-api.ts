import { isReaderLayout, readerPath, type NavigationPage, type PublicSystemConfig, type ReaderPolicy, type ReaderSnapshot } from "../../../shared/reader";
import { isSettingsObject, layoutConfigPath, pageSection, type PageSection } from "../../../shared/site-sections";
import { createRequestCache } from "../utils/request-cache";
import { fetchApi } from "./ssr-api";

type Read = { signal: AbortSignal; snapshot: Promise<ReaderSnapshot | null> };
const documents = new WeakMap<Request, Read>();
const reads = createRequestCache();

/** Only full reader documents opt in. A partial visit never pays for the
 * navigation, footer policies and sidebar already mounted in the browser. */
export function startReaderDocument(request: Request, stats: boolean) {
  if (documents.has(request)) return;
  const section = pageSection(new URL(request.url).pathname);
  const signal = AbortSignal.timeout(3500);
  const snapshot = loadSnapshot(section, stats, signal);
  documents.set(request, { signal, snapshot });
}

// Public data is independent of the visitor. Preserve the render's origin
// through withRenderApi, but do not forward cookies, authorization or IP.
async function read(path: string, signal?: AbortSignal) {
  if (signal?.aborted) return null;
  try {
    const res = await fetchApi(path, undefined, { signal });
    if (!res?.ok) {
      if (res?.body) void res.body.cancel().catch(() => {});
      return null;
    }
    const payload: unknown = await res.json();
    return isSettingsObject(payload) && payload.success !== false ? payload : null;
  } catch {
    return null;
  }
}

async function loadSnapshot(section: PageSection | undefined, stats: boolean, signal: AbortSignal) {
  const payload = await read(readerPath(section, stats), signal);
  const data = payload?.data;
  if (!isSettingsObject(data) || data.version !== 1) return null;
  const { layout, system, navigation, momentCount } = data;
  if (!isReaderLayout(layout, section) || !isSettingsObject(system) ||
      typeof system.registrationEnabled !== "boolean" || typeof system.live2dGuestEnabled !== "boolean" ||
      !Array.isArray(navigation) || (stats && !validCount(momentCount))) return null;
  return data as ReaderSnapshot;
}

// During a rolling deployment the Worker can still be on the previous
// interface. All fallback reads share the initial deadline and remain
// independent, so an unavailable table does not drop unrelated settings.
function layoutResponse(request?: Request) {
  return reads.get(request, "layout", async () => {
    const doc = request && documents.get(request);
    const snapshot = await doc?.snapshot;
    if (snapshot) return { layout: snapshot.layout, policy: snapshot.system };
    const result = await read(layoutConfigPath(request), doc?.signal);
    const layout = result?.data ?? result?.config ?? result?.site;
    return { layout: isSettingsObject(layout) ? layout : null, policy: result?.policy };
  });
}

export async function readerLayout(request?: Request): Promise<Record<string, unknown> | null> {
  return (await layoutResponse(request)).layout;
}

// Only an explicit boolean can enable counting. Older or unavailable APIs
// must not start counting or silently reopen a disabled registration form.
export async function visitPolicy(request: Request): Promise<Partial<ReaderPolicy>> {
  const { policy } = await layoutResponse(request);
  if (!isSettingsObject(policy)) return {};
  return {
    ...(policy.maintenance===true?{maintenance:true}:{}),
    ...(policy.performance===true?{performance:true}:{}),
    ...(policy.searchAnalytics===true?{searchAnalytics:true}:{}),
    readingCountsEnabled: policy.readingCountsEnabled === true,
    registrationEnabled: typeof policy.registrationEnabled === "boolean" ? policy.registrationEnabled : undefined,
  };
}

export function readerSystem(request: Request): Promise<PublicSystemConfig | null> {
  return reads.get(request, "system", async () => {
    const doc = documents.get(request);
    const snapshot = await doc?.snapshot;
    if (snapshot) return snapshot.system;
    const result = await read("/config/system", doc?.signal);
    const data = result?.data || result?.config;
    return result?.success && isSettingsObject(data) ? data : null;
  });
}

function validCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function readerMomentCount(request: Request): Promise<number | undefined> {
  return reads.get(request, "moments", async () => {
    const doc = documents.get(request);
    const total = (await doc?.snapshot)?.momentCount;
    if (validCount(total)) return total;
    const result = await read("/moments?view=count", doc?.signal);
    if (result?.success && validCount(result.total)) return result.total;
    if (Array.isArray(result?.data)) return result.data.filter(m => isSettingsObject(m) && !m.draft).length;
  });
}

export function readerNavigation(request?: Request): Promise<NavigationPage[]> {
  return reads.get(request, "navigation", async () => {
    const doc = request && documents.get(request);
    const snapshot = await doc?.snapshot;
    const pages = snapshot?.navigation ?? (await read("/pages?view=navigation", doc?.signal))?.data;
    // A legacy server can return full pages. Never pass drafts, bodies or
    // database fields to either the top bar or the mobile drawer.
    if (!Array.isArray(pages)) return [];
    const items: NavigationPage[] = [];
    for (const page of pages) {
      if (!isSettingsObject(page) || page.draft || page.status === "draft" ||
          typeof page.slug !== "string" || !page.slug || typeof page.title !== "string") continue;
      const icon = typeof page.icon === "string" ? page.icon : null;
      items.push({ slug: page.slug, title: page.title, icon });
    }
    return items;
  });
}
