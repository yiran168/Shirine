import type { MediaReference, MediaTarget, Replacement } from "../../../shared/media-references";
import { MEDIA_LINKS, replacementBatchSize } from "../../../shared/media-references";
import type { Env, UserPayload } from "../types";
import { mediaOrigins } from "./r2-config";
import { mediaKeyFromUrl, mediaProxyOrigins, encodeMediaKey } from "./media-access";
import { mediaReferences } from "./media-references";
import { parseStorageObjectKey } from "./storage";
import { reservedPreview } from "./thumbnails";
import { indexPublicText } from "./post-search";
import { digest } from "./crypto";

// Only current, editable fields. Never rewrite archives, review submissions,
// private drafts belonging to an editor, or a visitor's comment.
const definition = {
  post: ["posts",["image","description","content"],["title","draft","permission_type","encrypted","password_version","updated_at"]],
  album: ["albums",["cover","description"],["title","draft","hidden","permission_type","encrypted","password_version","updated_at"]],
  moment: ["moments",["images","video","content"],["draft","updated_at"]],
  page: ["pages",["content"],["title","draft","updated_at"]],
  friend: ["friends",["avatar"],["name","accepted","updated_at"]],
  avatar: ["users",["avatar"],["updated_at"]],
  site: ["site_configs",["value"],["updated_at"]],
} as const;
const settings = new Set(["profile","site","music","projects","devices","skills","compass","anime","timeline"]);
type Kind=keyof typeof definition;
const photos="(SELECT json_group_array(json_array(id,url)) FROM (SELECT id,url FROM album_photos WHERE album_id=albums.id ORDER BY id))";
const guardActor="EXISTS(SELECT 1 FROM users WHERE id=? AND session_version=? AND status='active' AND (role='superadmin' OR (role='admin' AND workspace_access='manage')))";
type Matcher=(source:string,key:string)=>boolean;
export function validImageKey(key:unknown): key is string {
  if (typeof key!=="string" || !key || key.length>1100 || /[\x00-\x1f\x7f]/.test(key) ||
      !/\.(?:webp|png|avif|jpe?g|gif|svg|ico)$/i.test(key)) return false;
  try { return !reservedPreview(parseStorageObjectKey(key).key); } catch {return false;}
}
async function matcher(env: Env,url:string): Promise<Matcher> {
  const bases=await mediaOrigins(env), proxies=mediaProxyOrigins(env,url);
  return (source,key)=>mediaKeyFromUrl(source,bases,proxies)===key;
}

async function inspect(db:D1Database,key:string,ref:Pick<MediaReference,"kind"|"id">,matches:Matcher) {
  if (!Object.hasOwn(definition,ref.kind) || typeof ref.id!=="string") return;
  const kind=ref.kind as Kind;
  if (kind==="site" ? !settings.has(ref.id) : !/^[1-9]\d{0,14}$/.test(ref.id)) return;
  const [table,fields,flags]=definition[kind];
  const pk=kind==="site"?"key":"id";
  const id=kind==="site"?ref.id:Number(ref.id);
  const cols=[...fields,...flags];
  // A matching second-resolution timestamp alone is insufficient. Use the
  // identical projection in the write, including the ordered album photos.
  const passwordFlag = kind==="post" || kind==="album" ? ",coalesce(password,'')<>''" : "";
  const version=`json_array(${cols.join(",")}${kind==="album"?","+photos:""}${passwordFlag})`;
  const live = ["page","album","post","moment"].includes(kind)
    ? ` AND NOT EXISTS(SELECT 1 FROM content_trash WHERE kind='${kind}' AND target_id=${table}.id)` : "";
  const original=await db.prepare(`SELECT ${version} snapshot FROM ${table} WHERE ${pk}=?${live}`)
    .bind(id).first<string>("snapshot");
  if (!original) return;
  const values=JSON.parse(original);
  const data=Object.fromEntries(cols.map((name,i)=>[name,values[i]]));
  const rawPhotos=values[cols.length];
  const links:[number,string][]=kind==="album"?(typeof rawPhotos==="string"?JSON.parse(rawPhotos):rawPhotos):[];
  const restricted=Boolean(data.draft || data.hidden || data.encrypted || (data.permission_type && data.permission_type!=="public")
    || (passwordFlag && values.at(-1)) || (kind==="friend" && !data.accepted)
    || /:::\s*login\b/i.test(data.content || "") || /:::\s*login\b/i.test(data.description || ""));
  const revision=await digest(JSON.stringify([key,kind,id,original]));
  function change(url:string) {
    let occurrences=0;
    const replace=(value:string)=>value.replace(MEDIA_LINKS,source=>{
      if (!matches(source,key)) return source;
      occurrences++;
      return url;
    });
    const changed=fields.map(name=>replace(data[name]??""));
    const pictures=links.filter(([,v])=>matches(v,key)).map(([photoId])=>photoId);
    occurrences+=pictures.length;
    return {occurrences,changed,pictures};
  }
  const {occurrences,pictures}=change("");
  // Two differently signed copies cannot share the same unique album URL.
  // Show such a legacy reference as read-only before accepting any upload.
  if (!occurrences || pictures.length>1) return;
  return {revision,restricted,occurrences,async commit(actor:UserPayload,newKey:string) {
    const url="/api/blob/"+encodeMediaKey(newKey);
    const {changed,pictures}=change(url);
    const where=`${pk}=? AND ${version}=? AND ${guardActor}`;
    const args=[id,original,actor.id,actor.sessionVersion ?? null];
    const statements:D1PreparedStatement[]=[];
    if (kind==="post") {
      statements.push(db.prepare(`INSERT INTO post_revisions(post_id,title,content,description,image,cover_focus,category,tags)
        SELECT id,title,content,description,image,cover_focus,category,tags FROM posts WHERE ${where}`).bind(...args));
    }
    const writeIndex=statements.length;
    const assignments=fields.map(n=>n+"=?").join(",");
    statements.push(db.prepare(`UPDATE ${table} SET ${assignments},updated_at=unixepoch()
      WHERE ${kind==="post"?"id=? AND changes()=1":where}`).bind(...changed,...(kind==="post"?[id]:args)));
    if (pictures.length) {
      statements.push(db.prepare("UPDATE album_photos SET url=? WHERE id=? AND album_id=? AND changes()=1")
        .bind(url,pictures[0],id));
    }
    if (kind==="post") {
      statements.push(db.prepare(`DELETE FROM post_revisions WHERE post_id=? AND id NOT IN
        (SELECT id FROM post_revisions WHERE post_id=? ORDER BY id DESC LIMIT 10) AND changes()=1`).bind(id,id));
      statements.push(indexPublicText(db,Number(id),changed[2]));
    }
    const result=await db.batch(statements);
    return !!result[writeIndex].meta.changes;
  }};
}

export async function replacementTargets(env:Env,url:string,key:string,page:number) {
  const report=await mediaReferences(env,url,key,page);
  const matches=await matcher(env,url);
  const targets: MediaTarget[]=[];
  for (const ref of report.examples) {
    const plan=await inspect(env.DB,key,ref,matches);
    if (!plan) { targets.push(ref); continue; }
    const {revision,restricted,occurrences}=plan;
    targets.push({...ref,revision,restricted,occurrences});
  }
  return {targets,total:report.count,more:page*8<report.count,snapshot:report.revision};
}
export async function planReplacement(env:Env,url:string,key:string,value:unknown) {
  if (!validImageKey(key) || !value || typeof value!=="object") return;
  const ref=value as Replacement;
  if (typeof ref.kind!=="string" || typeof ref.revision!=="string") return;
  const plan=await inspect(env.DB,key,ref,await matcher(env,url));
  return plan && plan.revision===ref.revision ? plan : undefined;
}


// Validate the whole envelope before the first write. A well-formed target
// whose content has since changed is reported individually at commit time.
export function replacementBatch(value: unknown): Replacement[] | undefined {
  if (!Array.isArray(value) || !value.length || value.length > replacementBatchSize) return;
  const seen = new Set<string>();
  const rows: Replacement[] = [];
  for (const ref of value) {
    if (!ref || typeof ref.kind !== "string" || !Object.hasOwn(definition,ref.kind)
        || typeof ref.id !== "string" || typeof ref.revision !== "string"
        || !/^[a-zA-Z0-9_-]{43}$/.test(ref.revision)) return;
    const { kind, id, revision } = ref;
    if (kind === "site" ? !settings.has(id) : !/^[1-9]\d{0,14}$/.test(id)) return;
    const identity = kind + ":" + id;
    if (seen.has(identity)) return;
    seen.add(identity);
    rows.push({ kind, id, revision });
  }
  return rows;
}
