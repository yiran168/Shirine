/** Only this fixed, public-safe subset may cross the deployment boundary. */
export type ReleaseInfo = {
  commit: string | null; builtAt: number | null; workerBytes: number | null;
  staticFiles: number | null; largestBytes: number | null;
};
export type Health = "ok" | "missing" | "failed" | "unchecked";
export type SiteDeployment = {
  checkedAt: number; server: ReleaseInfo; database: Health; r2: Health;
  s3: Health; enabled: number | null; defaultProvider: "r2" | "s3" | null;
};
export const releaseHeader = "X-Shirine-Release";
const count = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
export function releaseInfo(raw: unknown): ReleaseInfo {
  let value: Partial<ReleaseInfo> = {};
  if (typeof raw === "string" && raw.length < 1024) {
    try { value = JSON.parse(raw) ?? {}; } catch { /* Local and old installations have no build record. */ }
  }
  const date = count(value.builtAt);
  return {
    commit: typeof value.commit === "string" && /^[0-9a-f]{40}$/i.test(value.commit) ? value.commit.toLowerCase() : null,
    builtAt: date && date < 8640000000000000 ? date : null,
    workerBytes: count(value.workerBytes), staticFiles: count(value.staticFiles), largestBytes: count(value.largestBytes),
  };
}
