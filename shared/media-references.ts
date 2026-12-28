// Match a complete link so an external path containing /api/blob/ is never
// interpreted as a second, local resource by either the API or the editor.
export const MEDIA_LINKS = /(?:(?:https?:)?\/\/|\/api\/(?:upload\/)?blob\/)[^\s"'<>()[\]\\]+/gi;

export type MediaReferenceKind =
  | "post" | "album" | "moment" | "page" | "friend" | "avatar" | "site" | "comment" | "legacyComment"
  | "revision" | "editorDraft";

export interface MediaReference {
  kind: MediaReferenceKind;
  id: string;
  title: string;
  draft: boolean;
  state?: "trash" | "scheduled" | "paused";
  dueAt?: number;
}

export interface MediaReport {
  count: number;
  scheduled?: number;
  examples: MediaReference[];
  totals?: Partial<Record<MediaReferenceKind, number>>;
  revision: string;
}

export type Replacement = Pick<MediaReference,"kind"|"id"> & { revision:string };
export type MediaTarget = MediaReference & {
  revision?:string;
  restricted?:boolean;
  occurrences?:number;
};


// Share one validated upload across a small, bounded set of independent writes.
// Each write rechecks its own version and receives a distinct object key.
export const replacementBatchSize = 4;
export type ReplacementResult = Pick<Replacement, "kind" | "id"> & {
  status: "updated" | "changed" | "failed";
};
export type ReplacementPage = {
  targets: MediaTarget[];
  total: number;
  more: boolean;
  snapshot: string;
};
