// One URL policy for optional browser requests. Never probe these addresses from the Worker.
export function externalWebAddress(raw: string, siteOrigin?: string) {
  try {
    if (!/^https:\/\//i.test(raw) || /[\s\\<>\x00-\x1f\x7f]/.test(raw)) return null;
    const url = new URL(raw);
    const host = url.hostname.toLowerCase();
    if (
      url.protocol !== "https:" ||
      url.port ||
      url.username ||
      url.password ||
      !host.includes(".") ||
      !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(host) ||
      /^\d+(?:\.\d+)*$/.test(host) ||
      /(?:^|\.)(?:internal|localhost|local|test|invalid|lan|home|onion|localdomain|arpa)$/.test(host) ||
      /\/api\/(?:upload\/)?blob\//i.test(decodeURIComponent(url.pathname)) ||
      url.origin === siteOrigin
    )
      return null;
    return url;
  } catch {
    return null;
  }
}
