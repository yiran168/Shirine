import { siteDay, dayStart } from "../../../shared/writing-calendar";
import { publicExcerpt } from "../../../shared/content-excerpt";
import { momentSummary } from "../../../shared/content-summary";
import { unanswered } from "./inbox";

export const metrics = ["comments", "unanswered", "likes", "reads"] as const;
type Metric = typeof metrics[number];

const enabled = "EXISTS(SELECT 1 FROM system_configs WHERE key='reading_counts_v1' AND value='true')";
export async function countingEnabled(db: D1Database) {
  return (await db.prepare(`SELECT ${enabled} AS active`).first<number>("active")) === 1;
}

export async function setCounting(db: D1Database, active: boolean) {
  const save = db.prepare(`INSERT INTO system_configs(key,value) VALUES ('reading_counts_v1',?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=unixepoch()`).bind(String(active));
  // Opting out erases only the optional totals. Discussion data is independent.
  await db.batch(active ? [save] : [save, db.prepare("DELETE FROM content_reads")]);
}

export async function countRead(db: D1Database, key: string) {
  const day = siteDay();
  await db.batch([
    db.prepare("DELETE FROM content_reads WHERE day<?").bind(day - 29),
    db.prepare(`INSERT INTO content_reads(target,day) SELECT ?,? WHERE ${enabled}
      ON CONFLICT(target,day) DO UPDATE SET total=total+1`).bind(key,day),
  ]);
}

export async function performanceRows(db: D1Database, range: 7 | 30, metric: Metric) {
  const today = siteDay(), start = today - range + 1;
  const active = await countingEnabled(db);
  const order = metric === "reads" && !active ? "comments" : metric;
  // Only look up the published items with activity, via their integer primary keys.
  const result = await db.prepare(`WITH actions AS (
      SELECT c.thread_key target,count(*) comments,0 likes,
        sum(CASE WHEN ${unanswered} THEN 1 ELSE 0 END) unanswered,0 reads
      FROM discussion_comments c LEFT JOIN users u ON u.id=c.user_id
      WHERE c.deleted=0 AND c.created_at>=? AND c.created_at<? GROUP BY c.thread_key
      UNION ALL SELECT thread_key,0,count(*),0,0 FROM discussion_reactions
        WHERE created_at>=? AND created_at<? GROUP BY thread_key
      UNION ALL SELECT target,0,0,0,sum(total) FROM content_reads
        WHERE day BETWEEN ? AND ? AND ${enabled} GROUP BY target
    ), totals AS (
      SELECT target,substr(target,instr(target,':')+1) item_id,sum(comments) comments,
        sum(likes) likes,sum(unanswered) unanswered,sum(reads) reads FROM actions GROUP BY target
    )
    SELECT target,coalesce(p.title,a.title,substr(m.content,1,96),'') title,
      comments,likes,unanswered,reads FROM totals
    LEFT JOIN posts p ON target LIKE 'post:%' AND p.id=item_id AND p.draft=0
    LEFT JOIN albums a ON target LIKE 'album:%' AND a.id=item_id AND a.draft=0
    LEFT JOIN moments m ON target LIKE 'moment:%' AND m.id=item_id AND m.draft=0
    WHERE coalesce(p.id,a.id,m.id) IS NOT NULL
    ORDER BY ${order} DESC, comments DESC, likes DESC, target LIMIT 10`)
    .bind(dayStart(start),dayStart(today + 1),dayStart(start),dayStart(today + 1),start,today)
    .all<{target:string; title:string; comments:number; likes:number; unanswered:number; reads:number}>();
  return {
    active, range, order,
    rows: result.results.map(row => ({
      ...row, title: (row.target.startsWith("moment:") ? momentSummary(row.title) : publicExcerpt(row.title)).slice(0,96) || row.target, reads: active ? row.reads : null,
    })),
  };
}
