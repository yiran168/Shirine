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
}

export interface MediaReport {
  count: number;
  examples: MediaReference[];
  revision: string;
}

export type Replacement = Pick<MediaReference,"kind"|"id"> & { revision:string };
export type MediaTarget = MediaReference & {
  revision?:string;
  restricted?:boolean;
  occurrences?:number;
};
