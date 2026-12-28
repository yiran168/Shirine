import type { MomentDto, PostListDto } from "./dto";
import type { PlacedVideo } from "./moment-video";

export type DocumentKind = "post" | "moment";
export type WritingPage = { kind: DocumentKind; id: number };
export type WritingSuggestions = { categories: string[]; tags: string[] };

// Editor reads are distinct from reader details, list cards and personal autosaves.
// In particular, a saved password is represented by a flag, never its value.
type Revision = {
  id: number; content: string; category: string; tags: string[];
  pinned: boolean; draft: boolean; editToken: string;
};
export type PostDocument = Revision & {
  kind: "post"; coverFocus: string; passwordHint: string;
  requiresPassword: boolean; hideHomeContent: boolean;
} & Pick<PostListDto, "title" | "slug" | "description" | "image" | "permissionType" |
  "requiredPoints" | "reviewState" | "reviewTask" | "reviewMine">;
export type MomentDocument = Revision & {
  kind: "moment"; videos: PlacedVideo[];
} & Pick<MomentDto, "images" | "location" | "mood">;
export type WritingDocument = PostDocument | MomentDocument;
export type WritingReceipt = { id: number; slug?: string };

// The list keeps the fields used for filters, bulk classification and the
// calendar. Only moment cards render the full text and media in management.
type ListItem = Pick<PostListDto, "id" | "category" | "tags" | "pinned" | "draft" |
  "createdAt" | "updatedAt" | "publishedAt" | "commentCount">;
export type PostEntry = ListItem & Pick<PostDocument, "title" | "slug" | "permissionType" |
  "requiredPoints" | "requiresPassword" | "reviewState" | "reviewTask" | "reviewMine"> & {
  hasCover: boolean; unpublishedChanges?: boolean;
};
export type MomentEntry = ListItem & Pick<MomentDocument, "images" | "videos" | "content" | "mood" | "location">;
