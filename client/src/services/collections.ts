import { request } from "./api";
import type { CollectionKey, CollectionSnapshot } from "../../../shared/site-sections";

export function readCollection(key: CollectionKey, signal: AbortSignal) {
  return request<CollectionSnapshot>("/config/collections/" + key, { signal });
}

export function saveCollection(key: CollectionKey, snapshot: CollectionSnapshot) {
  return request<{ version: string }>("/config/collections/" + key, {
    method: "PUT", body: JSON.stringify(snapshot),
  });
}
