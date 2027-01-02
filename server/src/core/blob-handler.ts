import type { Context } from "hono";
import type { Env, Variables } from "../types";
import { verifyMediaSignature } from "./media-access";
import { storageAdapter, parseStorageObjectKey, StorageError, StorageRangeError, mediaMimeType } from "./storage";
import { inBackground } from "./background";
import { cachedPolicy, optionsFor, sample, mediaTicket } from "./signals";
import { digest } from "./crypto";
import { transferPrefix } from "./media-transfer";
import { mediaDenial } from "./media-permissions";

/**
 * Handles /api/blob/* and /api/upload/blob/* requests with fail-closed security,
 * pre-R2 ACL checks, unattached asset gating, and reversible caching headers
 * (V10-P0-13, V10-P0-14, V10-P0-15, V10-P0-16, V10-P0-17).
 */
export async function handleBlobStream(
  c: Context<{ Bindings: Env; Variables: Variables }>,
  rawKey?: string
): Promise<Response> {
  const response=await fetchMedia(c,rawKey);
  if(response.status>=400&&c.req.header("Sec-Fetch-Site")!=="cross-site"){
    const status=String(response.status);
    // Never log addresses, credentials or media keys. Invalid signatures do not
    // cause fresh D1 reads when the monitoring option hasn't been loaded.
    const policy=await (response.status===403?cachedPolicy(c.env):optionsFor(c.env).catch(()=>null));
    if(policy?.traffic)await inBackground(c,sample(c.env.DB,"denied",status,1).run().then(()=>{}));
  }
  return response;
}

async function fetchMedia(c:Context<{Bindings:Env;Variables:Variables}>,rawKey?:string):Promise<Response>{
  try {
    const key = rawKey || c.req.path.replace(/^(?:\/api)?(?:\/upload)?\/blob\/?/, "");
    if (!key) {
      return c.text("Key is required", 400);
    }

    let objectKey: string;
    try { objectKey = decodeURIComponent(key); } catch { return c.text("Invalid media key",400); }
    if (!c.env.STORAGE && !objectKey.startsWith("_storage/") && !c.get("user") && !new URL(c.req.url).search) return c.text("Storage bucket not bound",404);
    if (parseStorageObjectKey(objectKey).key.startsWith(transferPrefix)) return c.text("Not found",404);

    // Reject browser hotlinks before any database or R2 access. A short-lived
    // signature limits replay of copied public links; protected media still
    // requires the live account/grant checks below on every request.
    if (c.req.header("Sec-Fetch-Site") === "cross-site") return c.text("Hotlink denied", 403);
    const currentUser = c.get("user");
    const adminPreview = currentUser?.role === "admin" || currentUser?.role === "superadmin";
    if (!adminPreview && !await verifyMediaSignature(objectKey, new URL(c.req.url), c.env)) return c.text("Media link expired or invalid", 403);
    const denied = await mediaDenial(c, objectKey);
    if (denied) return denied;

    const settings=await optionsFor(c.env).catch(()=>null);
    if(!settings)return c.text("Media policy unavailable",503);
    if(!adminPreview&&settings.limit&&!await mediaTicket(c.env,c.req.header("CF-Connecting-IP")||"",settings.limit)){
      c.header("Retry-After","60");
      return c.text("Too many requests",429);
    }
    // Fetch only after checking access. Forward one byte range, never client credentials.
    const migrated=await c.env.DB.prepare("SELECT destination FROM media_transfers WHERE source=? AND state='active'").bind(objectKey).first<string>("destination");
    const destination = parseStorageObjectKey(migrated||objectKey);
    if(!migrated&&destination.id==="r2"&&!c.env.STORAGE)return c.text("Storage bucket not bound",404);
    const { bucket } = await storageAdapter(c.env, destination.id);
    const requested = c.req.header("Range");
    const ranged = requested && !c.req.header("If-Range") && /^bytes=(?:\d{1,16}-\d{0,16}|-\d{1,16})$/i.test(requested);
    const options = ranged ? {range:new Headers({Range: requested!})} : undefined;
    const object = await bucket.get(destination.key, options).catch(async (error: unknown) => {
      // R2's native API reports unsatisfiable byte ranges with code 10039.
      if (options && error instanceof Error && error.message.endsWith("(10039)") && destination.id === "r2") {
        const metadata = await c.env.STORAGE?.head(destination.key);
        throw new StorageRangeError(metadata ? `bytes */${metadata.size}` : null);
      }
      throw error;
    });
    if (!object) {
      return c.text("Object not found", 404);
    }

    const headers = new Headers();
    object.writeHttpMetadata(headers);
    if (object.httpEtag) headers.set("etag", object.httpEtag);
    headers.set("Accept-Ranges","bytes");
    const {range, size} = object;
    if (range && options) {
      const start = "suffix" in range ? Math.max(0,size-range.suffix) : range.offset ?? 0;
      const length = "suffix" in range ? size-start : Math.min(range.length ?? size, size-start);
      headers.set("Content-Range",`bytes ${start}-${start+length-1}/${size}`);
      headers.set("Content-Length",String(length));
    } else if (Number.isSafeInteger(size) && size >= 0) {
      headers.set("Content-Length",String(size));
    }
    headers.set("X-Content-Type-Options", "nosniff");

    let contentType = (headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (!contentType || contentType === "application/octet-stream") {
      contentType = mediaMimeType(destination.key);
      headers.set("Content-Type",contentType);
    }
    // Existing buckets can hold arbitrary objects; never serve active documents or scripts inline.
    if (!/^(?:image\/(?:jpe?g|png|gif|webp|avif|bmp|x-icon)|audio\/[a-z0-9.+-]+|video\/[a-z0-9.+-]+)$/.test(contentType)) {
      headers.set("Content-Security-Policy", "default-src 'none'; sandbox");
      headers.set("Content-Type", "application/octet-stream");
      headers.set("Content-Disposition", "attachment");
    }

    // Recheck authorization after permission changes; never cache ACL responses at an edge.
    headers.set("Cache-Control", "private, no-cache, no-store, must-revalidate");
    headers.set("Cross-Origin-Resource-Policy", "same-origin");

    if(settings.traffic && !adminPreview) {
      const code=(await digest(objectKey)).slice(0,12);
      const bytes=Number(headers.get("Content-Length"))||0;
      await inBackground(c,sample(c.env.DB,"media",code,bytes).run().then(()=>{}));
    }
    return new Response(object.body, { status:range && options ? 206 : 200, headers });
  } catch (err: unknown) {
    if (err instanceof StorageRangeError) {
      const headers = new Headers({"Accept-Ranges":"bytes","Cache-Control":"private, no-store"});
      if (err.contentRange) headers.set("Content-Range",err.contentRange);
      return new Response(null,{status:416,headers});
    }
    if (err instanceof StorageError) return c.text("Media storage unavailable",err.status);
    return c.text("Error fetching file", 500);
  }
}
