import { checkPublication } from "./publication-check";
import { storedPublication } from "./publication-document";
import { tables, activeEditor, type Kind } from "./content-lifecycle";
import { contentDecision, requirements, type AccessItem } from "./content-policy";
import type { Env } from "../types";
import { memberContent } from "../../../shared/member-content";
import type { PublicationInput, PublicationIssue } from "../../../shared/publication-check";

export const inventory = Object.entries(tables)
  .map(
    ([kind, table]) =>
      `SELECT '${kind}' kind,id,substr(${kind === "moment" ? "content" : "title"},1,120) title,draft,updated_at FROM ${table} t
  WHERE NOT EXISTS(SELECT 1 FROM content_trash WHERE kind='${kind}' AND target_id=t.id)`,
  )
  .join(" UNION ALL ");

export async function inspect(env: Env, url: string, kind: Kind, id: number) {
  const db = env.DB;
  let doc: PublicationInput | undefined;
  let prior:PublicationIssue[]=[],version=0,cursor=0,scanned=0,next=0;
  if (kind === "post" || kind === "moment") doc = (await storedPublication(db, kind, id))?.doc;
  if (kind === "page") {
    const page = await db
      .prepare("SELECT title,content FROM pages WHERE id=?")
      .bind(id)
      .first<{ title: string; content: string }>();
    if (page) doc = { kind, id, ...page };
  }
  if (kind === "album") {
    const album=await db.prepare(`SELECT title,cover,description,updated_at,permission_type!='public' OR encrypted=1 OR coalesce(password,'')!='' restricted FROM albums WHERE id=?`)
      .bind(id).first<{title:string;cover:string;description:string;updated_at:number;restricted:number}>();
    if(!album)return;
    version=album.updated_at;
    const partial=await db.prepare("SELECT cursor,scanned,issues FROM album_audits WHERE album_id=? AND version=?").bind(id,version)
      .first<{cursor:number;scanned:number;issues:string}>();
    if(partial){cursor=partial.cursor;scanned=partial.scanned;prior=JSON.parse(partial.issues)}
    const media=await db.prepare("SELECT id,url FROM album_photos WHERE album_id=? AND id>? ORDER BY id LIMIT 19").bind(id,cursor).all<{id:number;url:string}>();
    const page=media.results.slice(0,18);
    scanned+=page.length;
    if(media.results.length>page.length)next=page.at(-1)!.id;
    doc={kind,id,...album,content:"",description:cursor?"":album.description,restricted:!!album.restricted,media:page.map(r=>r.url)};
  }
  if (!doc) return;
  const { issues } = await checkPublication(env, url, doc);
  // Retain the check code with a short, redacted filename only.

  const labels = issues
    .slice(0, 100)
    .map((i) => ({
      code: i.code,
      target: i.target && /^[\p{L}\p{N} _.-]{1,96}$/u.test(i.target) ? i.target : undefined,
    }));
  const merged=new Map<string,PublicationIssue>();
  for(const i of [...prior,...labels])merged.set(i.code+"|"+(i.target||""),i);
  const located=[...merged.values()].slice(0,300);
  if(merged.size>300){
    for(const {code} of merged.values())if(!located.some(i=>i.code===code))located.push({code});
    if(!located.some(i=>i.code==="tooMany"))located.push({code:"tooMany"});
  }
  const details=JSON.stringify(located),codes=[...new Set(located.map(i=>i.code))];
  if(kind==="album"){
    // Manual and scheduled passes may overlap. Only advance the cursor read by this page.
    const guard="EXISTS(SELECT 1 FROM albums WHERE id=? AND updated_at=?) AND coalesce((SELECT cursor FROM album_audits WHERE album_id=? AND version=?),0)=?";
    const args=[id,version,id,version,cursor];
    const update=next?db.prepare(`INSERT OR REPLACE INTO album_audits(album_id,version,cursor,scanned,issues) SELECT ?,?,?,?,? WHERE ${guard}`)
      .bind(id,version,next,scanned,details,...args):db.prepare(`INSERT OR REPLACE INTO desk_scans(kind,target_id,issues) SELECT 'album',?,? WHERE ${guard}`).bind(id,details,...args);
    const [result]=await db.batch(next?[update]:[update,db.prepare("DELETE FROM album_audits WHERE album_id=? AND changes()=1").bind(id)]);
    if(!result.meta.changes)return;
  }else await db.prepare("INSERT OR REPLACE INTO desk_scans(kind,target_id,issues) VALUES(?,?,?)").bind(kind,id,details).run();
  return {codes,details,scanned,more:!!next};
}
export async function simulate(
  db: D1Database,
  kind: "album" | "post",
  id: number,
  viewer: "guest" | "member" | "paid",
  verified: boolean,
) {
  const record = await db
    .prepare(
      `SELECT id,uid,permission_type permissionType,draft,encrypted,password,password_version passwordVersion,
    ${kind === "post" ? "content" : "description"} body, title,required_points points FROM ${tables[kind]} t WHERE id=? AND NOT EXISTS
    (SELECT 1 FROM content_trash WHERE kind=? AND target_id=t.id)`,
    )
    .bind(id, kind)
    .first<AccessItem & { body: string; title: string; points: number }>();
  if (!record) return;
  const signed = viewer !== "guest";
  const gates = contentDecision(kind, requirements(record, signed ? { id: -1, role: "user" } : undefined), {
    purchased: viewer === "paid",
    verified,
  });
  const visible = gates.allGatesSatisfied;
  const photos =
    visible && kind === "album"
      ? await db
          .prepare("SELECT count(*) total FROM album_photos WHERE album_id=?")
          .bind(id)
          .first<number>("total")
      : 0;
  return {
    visible,
    reason: gates.lockReason,
    photos,
    points: record.points,
    text: visible ? memberContent(record.body, signed).slice(0, 16000) : "",
    title: record.title,
  };
}
export async function dueDeskJobs(db: D1Database, now: number) {
  const jobs = await db
    .prepare("SELECT * FROM desk_jobs WHERE state='scheduled' AND due<=? ORDER BY due LIMIT 6")
    .bind(now)
    .all<{
      kind: Kind;
      target_id: number;
      due: number;
      actor: number;
      action: string;
      source_version: number;
    }>();
  for (const j of jobs.results) {
    const { kind, target_id: id, action, actor, source_version: v, due } = j;
    const key =
      "kind=? AND target_id=? AND action=? AND actor IS ? AND due=? AND source_version=? AND state='scheduled'";
    const args = [kind, id, action, actor, due, v];
    if (action === "review") {
      await db
        .prepare("UPDATE desk_jobs SET state='due' WHERE " + key)
        .bind(...args)
        .run();
      continue;
    }
    await db.batch([
      db
        .prepare(
          `UPDATE ${tables[kind]} SET draft=1,updated_at=unixepoch() WHERE id=? AND updated_at=? AND draft=0
        AND EXISTS(SELECT 1 FROM users WHERE id=? AND ${activeEditor})
        AND EXISTS(SELECT 1 FROM desk_jobs WHERE ${key})`,
        )
        .bind(id, v, actor, ...args),
      db
        .prepare(
          "UPDATE desk_jobs SET state=CASE WHEN changes()=1 THEN 'done' ELSE 'changed' END WHERE " + key,
        )
        .bind(...args),
      db
        .prepare(
          `INSERT INTO change_journal(actor,kind,target_id,action,changes_json) SELECT ?,?,?,'unpublish','{}'
        WHERE changes()=1 AND EXISTS(SELECT 1 FROM desk_jobs WHERE kind=? AND target_id=? AND action='hide' AND state='done')`,
        )
        .bind(actor, kind, id, kind, id),
    ]);
  }
}
export async function rotateScan(env: Env) {
  const db = env.DB;
  const enabled = await db
    .prepare("SELECT 1 FROM system_configs WHERE key='desk_scan' AND value='1'")
    .first();
  if (!enabled) return;
  const next = await db
    .prepare(
      `SELECT i.kind,i.id FROM (${inventory}) i LEFT JOIN desk_scans d ON d.kind=i.kind AND d.target_id=i.id
    WHERE d.checked IS NULL OR d.checked<i.updated_at OR d.checked<unixepoch()-86400 ORDER BY d.checked,i.id LIMIT 1`,
    )
    .first<{ kind: Kind; id: number }>();
  if (next) await inspect(env, "https://shirine.invalid", next.kind, next.id);
}
