import { releaseInfo, type ReleaseInfo } from "../shared/deployment";

// GitHub sets GITHUB_SHA for both deployment jobs. Local, uncommitted
// builds must never be reported as a known production revision.
export function buildRecord(workerBytes: number, pages?: { staticFiles: number; largestBytes: number }): ReleaseInfo {
  return releaseInfo(JSON.stringify({
    commit: process.env.GITHUB_SHA, builtAt: Date.now(), workerBytes, ...pages,
  }));
}

export function stampPagesConfig(source: string, record: ReleaseInfo) {
  const line = "SHIRINE_RELEASE = " + JSON.stringify(JSON.stringify(record));
  const clean = source.replace(/^\s*SHIRINE_RELEASE\s*=.*$/gm,"");
  return /^\[vars\][ \t]*\r?$/m.test(clean)
    ? clean.replace(/^\[vars\][ \t]*\r?$/m, `[vars]\n${line}`)
    : clean.trimEnd() + `\n\n[vars]\n${line}\n`;
}
