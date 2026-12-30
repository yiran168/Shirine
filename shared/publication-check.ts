import { malformedLogin, outsideExamples } from "./member-content";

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
  invalidAttachments?: boolean;
};
export type IssueCode =
  | "malformedAccess"
  | "invalidAttachments"
  | "accessChanged"
  | "blank"
  | "noTitle"
  | "noCover"
  | "notFound"
  | "unavailable"
  | "mixed"
  | "externalPrivate"
  | "sharedAlbum"
  | "exposed"
  | "privateLink"
  | "invalid"
  | "tooMany"
  | "badLink"
  | "notChecked"
  | "externalFailed"
  | "checkingFailed"
  | "draftChanged"
  | "rawBucket";
export interface PublicationIssue {
  code: IssueCode;
  target?: string;
}
export type PublicationReport = { issues: PublicationIssue[]; objects: number; links: number };
export type StoredCheck = { kind: "post" | "moment"; id: number; stored: true; revision?: string };

const requiredChecks = ["noTitle", "blank", "malformedAccess", "invalidAttachments"] as const;
export function blocksPublication(code: IssueCode, schedule: boolean) {
  return requiredChecks.some(item => item === code) || code === "draftChanged" || code === "accessChanged" ||
    (schedule && code === "checkingFailed");
}
export function publicationBlockers(doc: PublicationInput) {
  const errors: (typeof requiredChecks)[number][] = [];
  const readable = (value?: string) => !!value && /[^\s\u200b\ufeff]/.test(value);
  if (doc.kind !== "moment" && !readable(doc.title)) errors.push("noTitle");
  if (doc.kind === "album" ? !doc.media?.length : !readable(doc.content)) errors.push("blank");
  if (malformedLogin(doc.content) || malformedLogin(doc.description || "")) errors.push("malformedAccess");
  if (doc.kind === "moment" && doc.invalidAttachments) errors.push("invalidAttachments");
  return errors;
}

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
