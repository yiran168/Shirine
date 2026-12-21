export function normalizeApiUrl(rawUrl?: string): string {
  if (!rawUrl) return "";
  let base = rawUrl.trim().replace(/\/+$/, "");
  if (base.startsWith("http") && !base.endsWith("/api")) {
    base = `${base}/api`;
  }
  return base;
}
