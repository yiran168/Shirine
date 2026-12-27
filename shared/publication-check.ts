import { outsideExamples } from "./member-content";

export type PublicationKind = "post" | "moment" | "page" | "album";
export type PublicationInput = {
  kind: PublicationKind;
  id: number;
  title?: string;
  content: string;
  description?: string;
  cover?: string;
  media?: string[];
  restricted?: boolean;
};
export type IssueCode =
  | "malformedAccess"
  | "blank"
  | "noTitle"
  | "noCover"
  | "notFound"
  | "unavailable"
  | "mixed"
  | "externalPrivate"
  | "exposed"
  | "privateLink"
  | "invalid"
  | "tooMany"
  | "badLink"
  | "notChecked"
  | "externalFailed"
  | "checkingFailed"
  | "rawBucket";
export interface PublicationIssue {
  code: IssueCode;
  target?: string;
}
export type PublicationReport = { issues: PublicationIssue[]; objects: number; links: number };
export type StoredCheck = { kind: "post" | "moment"; id: number; stored: true; revision?: string };

export function toPostCheck(post: {
  id?: number;
  title: string;
  image?: string;
  description?: string;
  content: string;
  permissionType?: string;
  encrypted?: boolean | number;
}): PublicationInput {
  return {
    id: post.id || 0,
    kind: "post",
    title: post.title,
    cover: post.image,
    description: post.description,
    content: post.content,
    restricted: !!post.encrypted || (!!post.permissionType && post.permissionType !== "public"),
  };
}

// Only extract explicit media references. Never send a user's text or URLs to
// a link checker. Fenced examples are documentation rather than embedded images.
export function embeddedImages(doc: PublicationInput) {
  const images = new Set([doc.cover, ...(doc.media ?? [])].filter((s): s is string => !!s?.trim()));
  for (const section of [doc.description, doc.content]) {
    if (!section) continue;
    const markdown = outsideExamples(section);
    for (const raw of markdown.matchAll(
      /!\[[^\]\r\n]*\]\(\s*<?([^\s)>]+)|<img\b[^<>]*?\bsrc\s*=\s*["']([^"']+)/gi,
    ))
      images.add(raw[1] || raw[2]);
  }
  return [...images];
}

export function targetLabel(raw: string) {
  const path = raw.split(/[?#]/, 1)[0];
  if (/^data:/i.test(path)) return "data:";
  if (/^https?:\/\/[^/]+$/i.test(path)) return "";
  return (path.split("/").pop() || "").replace(/[\x00-\x1f\x7f]/g, "").slice(-96);
}
