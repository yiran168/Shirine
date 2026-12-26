export type DiscussionPolicy = "public" | "login_required" | "off";

export interface Interaction {
  policy: DiscussionPolicy;
  comments: number;
  likes: number;
  liked: boolean;
  authenticated: boolean;
}

/** The source always comes from the thread's foreign key. */
export interface CommentSource {
  id: number;
  target: string;
  title: string;
  slug?: string | null;
  pending?: boolean;
  deleted?: boolean;
}

export interface CommentActivity extends CommentSource {
  unread?: boolean;
  name: string;
  content: string;
  createdAt: number;
  likes: number;
  replyTo: string | null;
}

export function commentLink(item: CommentSource) {
  const [type, id] = item.target.split(":");
  const slug = item.slug?.split("/").filter(part => part && part !== "." && part !== "..").map(encodeURIComponent).join("/");
  const path = type === "moment" ? "/moments/" + id + "/" : type === "album" ? "/albums/id/" + id + "/" :
    "/posts/" + (slug || id) + "/";
  const suffix = item.pending || item.deleted ? "" : "-comment-" + item.id;
  return path + "#discussion-" + item.target + suffix;
}
