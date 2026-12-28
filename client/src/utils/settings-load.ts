import { isSettingsObject, siteSettingsKeys } from "../../../shared/site-sections";
import { createLatestRead } from "./latest-read";

type Source<T> = (signal: AbortSignal) => Promise<{ success: boolean; data?: T }>;

// Both requests supply one editable snapshot. A failed or truncated section
// must never become an editable set of defaults on an administrator's page.
function complete(site: unknown, system: unknown) {
  return isSettingsObject(site) && isSettingsObject(system)
    && siteSettingsKeys.every(key => isSettingsObject(site[key]))
    && typeof system.registrationEnabled === "boolean"
    && typeof system.checkinMode === "string"
    && typeof system.turnstileEnable === "boolean";
}

export function createSettingsReader<S, T>(sources: {
  site: Source<S>; system: Source<T>;
}, timeoutMs = 30_000) {
  const current = createLatestRead();
  async function collect(request: AbortController) {
    const timer = setTimeout(() => request.abort(), timeoutMs);
    const { signal } = request;
    signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
    async function part<V>(source: Source<V>) {
      const reply = await source(signal);
      if (reply.success !== true || !isSettingsObject(reply.data)) throw new Error("Incomplete settings");
      return reply.data;
    }
    try {
      const [site, system] = await Promise.all([part(sources.site), part(sources.system)]);
      return complete(site, system) ? { site, system } : null;
    } catch {
      request.abort();
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  type Snapshot = Awaited<ReturnType<typeof collect>>;
  return {
    read: (commit: (value: Snapshot) => void) => current.read(collect, commit),
    cancel: current.cancel,
  };
}
