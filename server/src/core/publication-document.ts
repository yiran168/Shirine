import { isAccessMode } from "../../../shared/content-access";
import { readMomentVideos } from "../../../shared/moment-video";

// Both manual checks and timed release must inspect the persisted revision.
export async function storedPublication(db: D1Database, kind: "post" | "moment", id: number) {
  const target = kind === "post" ? "posts" : "moments";
  const row = await db
    .prepare(
      `SELECT p.id,p.content,coalesce(v.revision,'') revision,
    ${kind === "post" ? "p.image,p.title,p.description,p.encrypted,p.permission_type mode" : "p.images,p.video"}
    FROM ${target} p LEFT JOIN draft_versions v ON v.kind=? AND v.target_id=p.id WHERE p.id=?
    AND NOT EXISTS(SELECT 1 FROM content_trash WHERE kind=? AND target_id=p.id)`,
    )
    .bind(kind, id, kind)
    .first<{
      id: number;
      title: string;
      description: string;
      image: string;
      content: string;
      images: string;
      video: string;
      mode: string;
      encrypted: number;
      revision: string;
    }>();
  if (!row) return;
  const { content, revision } = row;
  if (kind === "post")
    return {
      revision,
      doc: {
        kind,
        id,
        content,
        title: row.title,
        description: row.description,
        cover: row.image,
        restricted: !!row.encrypted || !isAccessMode(row.mode) || row.mode !== "public",
      },
    };
  const media: string[] = [];
  try {
    const images = JSON.parse(row.images);
    if (Array.isArray(images))
      for (const image of images) {
        const source = typeof image === "string" ? image : image?.src || image?.url;
        if (typeof source === "string") media.push(source);
      }
  } catch {
    /* legacy moments with no images */
  }
  for (const { cover } of readMomentVideos(row.video)) if (cover) media.push(cover);
  return { revision, doc: { kind, id, content, media } };
}
