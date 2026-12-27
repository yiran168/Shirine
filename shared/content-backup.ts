export const archiveKinds = ["post", "moment", "album", "page", "series"] as const;
export type ArchiveKind = (typeof archiveKinds)[number];
export type BackupRow = Record<string, string | number | null>;
export type ArchiveRecord = {
  kind: ArchiveKind;
  id: number;
  record: BackupRow;
  policy?: string;
  photos?: BackupRow[];
  posts?: { id: number; slug: string }[];
};
export type InventoryItem = {
  storage: string;
  key: string;
  size: number;
  uploaded: string;
  displayName: string;
  name: string;
};
export type Archive = {
  format: "Shirine";
  version: 1;
  created: number;
  records: ArchiveRecord[];
  buckets: string[];
  incomplete: string[];
  inventory: InventoryItem[];
};
export type RestoreStatus =
  "ready" | "existing" | "occupied" | "invalid" | "missing" | "review" | "protected" | "restored" | "changed";
export type Assessment = {
  kind: ArchiveKind;
  id: number;
  status: RestoreStatus;
  password: boolean;
  ticket?: string;
};
export type ReviewBatch = { items: Assessment[] };
export const archivePageSize = 6;
export const archivePartLimit = 8_000_000;
export const recordKey = ({ kind, id }: Pick<ArchiveRecord, "id" | "kind">) => kind + ":" + id;
export function validArchiveKind(value: unknown): value is ArchiveKind {
  return typeof value === "string" && (archiveKinds as readonly string[]).includes(value);
}
export function recordLabel(record: ArchiveRecord) {
  return String(record.record.title || record.record.content || "").slice(0, 80);
}
