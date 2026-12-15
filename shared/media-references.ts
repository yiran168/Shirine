export type MediaReferenceKind =
  | "post" | "album" | "moment" | "page" | "friend" | "avatar" | "site" | "comment" | "legacyComment";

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
