import { request } from "@services/api";
import type { editionsText } from "@i18n/editions";
export type Labels = ReturnType<typeof editionsText>;
export type PublishKind = "post" | "moment";
export type ShelfKind = PublishKind | "page" | "album";
export type EditionProps = {
  lang: string;
  manager: boolean;
  message: (text: string, error?: boolean) => void;
  edit: (kind: PublishKind, id: number, resume?: boolean) => void;
};
export type EditionPanel = { changed?: () => boolean; busy?: () => boolean };
export function edition<T = unknown>(path: string, body?: unknown, method = "PUT", signal?: AbortSignal) {
  return request<T>("/admin/editions/" + path, {
    method: body === undefined ? "GET" : method,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    cache: "no-store",
    signal,
  });
}
export const dateLabel = (time?: number | null) =>
  time
    ? new Date(1000 * time).toLocaleString(undefined, {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";
export function localInput(timestamp?: number | null) {
  if (!timestamp) return "";
  const date = new Date(timestamp * 1000);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
