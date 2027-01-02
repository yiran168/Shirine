import { hasAccessPassword, validPointCost } from "../../../shared/content-access";
import { inputTags } from "../../../shared/content-tags";
import { changedPrivateText } from "../../../shared/post-review";
import { toPostCheck, type PublicationInput } from "../../../shared/publication-check";
import type { MomentDocument, PostDocument, WritingReceipt } from "../../../shared/writing";
import type { WritingApi } from "../services/writing";
import { stableEditorMedia } from "./media-library";
import { splitMedia, type MomentForm } from "./moment-form";
import type { PostForm } from "./post-review";

type Entry =
  | { kind: "post"; form: PostForm; live: PostDocument | null }
  | { kind: "moment"; form: MomentForm; live: MomentDocument | null };
type Issue = "revision" | "enterTitle" | "missingPassword" | "invalidPoints" | "enterMoment" | "pendingImage" | "badVideo";
type Prepared = {
  body: object; check: PublicationInput; confirmPrivacy: boolean;
};
type Result =
  | { status: "invalid"; issue: Issue }
  | { status: "cancelled" }
  | { status: "failed"; conflict?: boolean; error?: string; accessChanged: boolean }
  | { status: "saved"; receipt: WritingReceipt; draft: boolean };
type Save = Pick<WritingApi, "save"> & {
  check: (input: PublicationInput) => Promise<boolean>;
  confirmPrivacy: () => boolean;
  current: () => boolean;
};

// The preflight receives only the public-check fields. A password, edit token,
// or new-thread policy belongs exclusively to the authenticated write.
function preparePost(form: PostForm, before: PostDocument | null): Prepared | Issue {
  if (!form.title.trim()) return "enterTitle";
  const password = hasAccessPassword(form.permissionType, form.encrypted);
  if (password && !form.password.trim() && !before?.requiresPassword) return "missingPassword";
  if (form.permissionType === "points_required" && !validPointCost(form.requiredPoints)) return "invalidPoints";
  const body = {
    id: form.id, title: form.title, slug: form.slug, content: form.content, description: form.description,
    category: form.category, tags: inputTags(form.tags), image: form.image, coverFocus: form.coverFocus,
    pinned: Number(form.pinned), draft: Number(form.draft), encrypted: Number(password),
    password: password ? form.password.trim() || undefined : before?.requiresPassword ? "" : undefined,
    passwordHint: password ? form.passwordHint.trim() : "",
    hideHomeContent: Number(form.hideHomeContent), permissionType: form.permissionType,
    requiredPoints: Number(form.requiredPoints) || 0,
  };
  return { body, check: toPostCheck(body), confirmPrivacy: false };
}

function prepareMoment(form: MomentForm, before: MomentDocument | null): Prepared | Issue {
  const content = form.content.trim();
  if (!content) return "enterMoment";
  if (form.imageUrl.trim()) return "pendingImage";
  const { videos, photos, valid } = splitMedia(form.media);
  if (!valid) return "badVideo";
  return {
    body: {
      content, category: form.category.trim(), mood: form.mood.trim(), location: form.location.trim(),
      videos, images: photos.map(({ src, alt }) => ({ src, alt: alt.trim() })),
      pinned: form.pinned, draft: form.draft, tags: inputTags(form.tags),
    },
    check: {
      kind: "moment", id: form.id, content,
      media: [...photos.map(p => p.src), ...videos.map(v => v.cover).filter(Boolean)],
    },
    confirmPrivacy: !!before && !form.draft && changedPrivateText(stableEditorMedia(before.content), content),
  };
}

// Create a stable copy before opening the asynchronous checks. A still-open
// editor must own the exact revision it started with, even for a draft.
export async function saveWriting(entry: Entry, policy: string, actions: Save): Promise<Result> {
  if (!actions.current()) return { status: "cancelled" };
  const { form, live } = entry;
  const { id, draft } = form;
  if (live ? live.kind !== entry.kind || !Number.isSafeInteger(id) || id <= 0 ||
      live.id !== id || !live.editToken : id !== 0) return { status: "invalid", issue: "revision" };
  const prepared = entry.kind === "post"
    ? preparePost(entry.form, entry.live) : prepareMoment(entry.form, entry.live);
  if (typeof prepared === "string") return { status: "invalid", issue: prepared };
  if (prepared.confirmPrivacy && !actions.confirmPrivacy()) return { status: "cancelled" };
  if (!draft && !await actions.check(prepared.check)) return { status: "cancelled" };
  if (!actions.current()) return { status: "cancelled" };
  const body = live ? { ...prepared.body, editToken: live.editToken } : { ...prepared.body, commentPolicy: policy };
  const result = await actions.save(entry.kind === "post" ? "posts" : "moments", id, body);
  if (result.success === true && result.data) return { status: "saved", receipt: result.data, draft };
  return {
    status: "failed", error: result.error,
    ...(["POST_CONFLICT","MOMENT_CONFLICT"].includes(result.code)?{conflict:true}:{}),
    accessChanged: result.code === "ACCESS_CHANGED" || result.httpStatus === 401 || result.httpStatus === 403,
  };
}
