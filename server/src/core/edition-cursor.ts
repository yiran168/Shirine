import { contentKind, type Kind } from "./content-lifecycle";
import { positiveId } from "./positive-id";

type List = "schedule" | "trash";
type Removed = { kind: Kind; id: number; removedAt: number };
type Timed = { kind: "post" | "moment"; id: number; updatedAt: number; dueAt: number | null };

// Rows can leave these lists while someone is paging. Keep the full sort position,
// including the tie breakers, so the boundary row itself need not still exist.
export function editionWindow(list: List, cursor?: string, offset?: string) {
  if (cursor === undefined) return { offset: positiveId(offset) || 0, clause: "", values: [] };
  if (offset !== undefined || cursor.length > 96) return null;
  const parts = cursor.split(":");
  if (parts[0] !== list || parts.length !== (list === "trash" ? 4 : 5)) return null;
  const id = positiveId(parts.at(-1));
  const kind = parts.at(-2)!;
  const time = parts.at(-3)!;
  if (!id || !contentKind(kind) || !/^-?\d+$/.test(time) || !Number.isSafeInteger(Number(time))) return null;
  if (list === "trash") {
    return {
      offset: 0,
      clause: "AND (-a.removed_at,a.kind,-a.target_id) > (?,?,?)",
      values: [-Number(time), kind, -id],
    };
  }
  const due = parts[1] === "-" ? null : positiveId(parts[1]);
  if ((kind !== "post" && kind !== "moment") || (due === null && parts[1] !== "-")) return null;
  return {
    offset: 0,
    clause: "AND (s.due_at IS NULL,coalesce(s.due_at,0),-d.updatedAt,d.kind,-d.id) > (?,?,?,?,?)",
    values: [due === null ? 1 : 0, due ?? 0, -Number(time), kind, -id],
  };
}

export function editionPage<T extends Removed | Timed>(results: T[]) {
  const data = results.slice(0, 30);
  const last = data.at(-1);
  const more = results.length > data.length;
  const nextCursor = !more || !last
    ? undefined
    : "removedAt" in last
      ? ["trash", last.removedAt, last.kind, last.id].join(":")
      : ["schedule", last.dueAt ?? "-", last.updatedAt, last.kind, last.id].join(":");
  return { success: true, data, more, nextCursor };
}
