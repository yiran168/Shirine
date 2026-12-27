// One small part in memory at a time. Even the largest audio file fits a
// single integer bitmap and leaves room for cleanup in a Worker invocation.
export const partBytes = 4 * 1024 * 1024;
export const resumeFor = 86400;
export const partCount = (size: number) => Math.ceil(size / partBytes);
export const partLength = (size: number, i: number) => Math.min(partBytes, size - i * partBytes);

export type Manifest = { name: string; size: number; type: string; hashes: string[] };
export async function digest(bytes: ArrayBuffer, algorithm: "SHA-256" | "SHA-1" = "SHA-256") {
  const hash = await crypto.subtle.digest(algorithm, bytes);
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, "0")).join("");
}
