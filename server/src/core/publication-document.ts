import { openAccessSql } from "./content-policy";
import { momentAttachments } from "./moment-document";

// Both manual checks and timed release must inspect the persisted revision.
export async function storedPublication(db: D1Database, kind: "post" | "moment", id: number) {
  const target = kind === "post" ? "posts" : "moments";
  const fields = kind === "post"
    ? `p.image,p.title,p.description,CASE WHEN ${openAccessSql("p.")} THEN 0 ELSE 1 END restricted`
    : "p.images,p.video";
  const row = await db
    .prepare(
      `SELECT p.id,p.content,coalesce(v.revision,'') revision,${fields}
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
      restricted: number;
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
        restricted: row.restricted !== 0,
      },
    };
  const attachments = momentAttachments(row);
  if (!attachments) return { revision, doc: { kind, id, content, invalidAttachments: true } };
  const media = attachments.images.map(image => image.src);
  for (const { cover } of attachments.videos) if (cover) media.push(cover);
  return { revision, doc: { kind, id, content, media } };
}
