import { diff3Merge } from "node-diff3";
import { postFormFrom } from "./post-review";
import { momentFormFrom } from "./moment-form";
import type { WritingDocument } from "../../../shared/writing";
export type Section = { value?: string[]; ours?: string[]; theirs?: string[]; pick?: "ours" | "theirs" };
export type DocumentMerge = {
  remote: WritingDocument;
  sections: Section[];
  fields: Record<string, unknown>;
  conflicts: string[];
  theirs: Record<string, unknown>;
};
export function blocks(local: string, base: string, remote: string): Section[] {
  const lines = (s: string) => s.replace(/\r\n/g, "\n").split("\n");
  const versions = [local, base, remote].map(lines);
  if (versions.some((v) => v.length > 4500 || (v.length > 350 && new Set(v).size < v.length * 0.08)))
    return [{ ours: versions[0], theirs: versions[2] }];
  return diff3Merge(...(versions as [string[], string[], string[]])).map((row) =>
    row.ok ? { value: row.ok } : { ours: row.conflict.a, theirs: row.conflict.b },
  );
}
export function planMerge(
  local: Record<string, unknown>,
  base: WritingDocument,
  remote: WritingDocument,
): DocumentMerge {
  if (base.id !== remote.id || base.kind !== remote.kind) throw Error("Document changed");
  const form = (d: WritingDocument): Record<string, unknown> =>
    d.kind === "post" ? postFormFrom(d) : momentFormFrom(d);
  const original = form(base),
    latest = form(remote),
    fields: Record<string, unknown> = {},
    conflicts: string[] = [];
  const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  for (const key of Object.keys(latest)) {
    if (
      ["content", "password", "id"].includes(key) ||
      eq(original[key], latest[key]) ||
      eq(local[key], latest[key])
    )
      continue;
    if (
      !eq(local[key], original[key]) ||
      ["draft", "permissionType", "requiredPoints", "encrypted", "hideHomeContent"].includes(key)
    )
      conflicts.push(key);
    else fields[key] = latest[key];
  }
  return {
    remote,
    fields,
    conflicts,
    theirs: latest,
    sections: blocks(String(local.content), String(original.content), String(latest.content)),
  };
}
