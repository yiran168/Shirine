import { audioTypes, audioSizeLimit, streamAudioAt, validateAudioMagicBytes } from "../../../shared/audio-format";
import { audioLength, streamAudio } from "../core/audio-stream";
import { rasterTypes, imageName, imageType, imageLimit, validateImageMagicBytes } from "../../../shared/image-type";
import { storageAdapter, storageObjectKey, parseStorageObjectKey, StorageError } from "../core/storage";
import { Hono, type Context } from "hono";
import type { Replacement, ReplacementResult } from "../../../shared/media-references";
import { planReplacement, replacementBatch, replacementTargets, validImageKey } from "../core/media-replacement";
import type { Env, Variables } from "../types";
import { requireAdmin, requireEditor, requireReader } from "../core/middleware";
import { stripExifFromBuffer } from "../utils/exif";
import { handleBlobStream } from "../core/blob-handler";
import { encodeMediaKey } from "../core/media-access";
import { mediaNames, presetNames, renameMedia, forgetMediaName } from "../core/media-names";
import { previewMap, previewUrl, removePreview, reservedPreview, savePreview } from "../core/thumbnails";
import { mediaReferences, unreferenced } from "../core/media-references";

export const uploadRouter = new Hono<{ Bindings: Env; Variables: Variables }>();

export { getPublicR2Url } from "../core/r2-config";

const ALLOWED_MIME_TYPES: Record<string, string> = {
  ...rasterTypes,
  "image/jpg": "jpg",
  ...audioTypes,
};

function buf2hex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

// GET /api/upload (List files in the selected media library)
uploadRouter.get("/", requireReader, async (c) => {
  try {
    const options: R2ListOptions & { include: ("httpMetadata" | "customMetadata")[] } = {
      limit: 100, cursor: c.req.query("cursor") || undefined, include: ["httpMetadata", "customMetadata"],
    };
    const adapter = await storageAdapter(c.env,c.req.query("storage"));
    const listed = await adapter.bucket.list(options);
    const originals = listed.objects.filter(obj => !reservedPreview(obj.key));
    const keys = originals.map(obj => storageObjectKey(adapter.id, obj.key));
    const [names, previews] = await Promise.all([mediaNames(c.env, keys), previewMap(c.env, keys)]);
    const objects = originals.map((obj, index) => ({
      thumbnail: previewUrl(previews.get(keys[index])),
      thumbnailBytes: previews.get(keys[index])?.byte_size,
      displayName: names.get(storageObjectKey(adapter.id, obj.key)),
      key: storageObjectKey(adapter.id,obj.key),
      size: obj.size,
      uploaded: obj.uploaded?.toISOString() ?? "",
      httpMetadata: obj.httpMetadata,
      originalName: obj.customMetadata?.originalName || obj.key.split("/").pop() || obj.key,
      url: `/api/blob/${encodeMediaKey(storageObjectKey(adapter.id,obj.key))}`,
    }));
    return c.json({ success: true, objects, cursor: listed.truncated ? listed.cursor : null });
  } catch (err) {
    return c.json({ success: false, error: err instanceof StorageError ? err.message : "读取媒体库失败" }, err instanceof StorageError ? err.status : 500);
  }
});

uploadRouter.get("/preset-names", requireReader, async (c) => {
  return c.json({ success: true, names: await presetNames(c.env) });
});

uploadRouter.put("/name", requireEditor, async (c) => {
  try {
    const { name, conflict } = await renameMedia(c.env, await c.req.json().catch(() => null));
    if (conflict) return c.json({ success: false, code: "MEDIA_NAME_CONFLICT", name }, 409);
    return c.json({ success: true, name });
  } catch (err) {
    return c.json({ success: false, error: err instanceof StorageError ? err.message : "无法保存媒体名称" },
      err instanceof StorageError ? err.status : 503);
  }
});

// DELETE /api/upload/:key{.+$} (Delete from the original bucket)
uploadRouter.delete("/:key{.+$}", requireAdmin, async (c) => {
  const key = c.req.param("key");
  if (!key) {
    return c.json({ success: false, error: "Key is required" }, 400);
  }
  try {
    const destination = parseStorageObjectKey(key);
    if (reservedPreview(destination.key)) return c.json({ success: false, error: "请通过原图管理缩略图" }, 400);
    const adapter = await storageAdapter(c.env,destination.id);
    const report = await mediaReferences(c.env, c.req.url, key);
    if (report.count && c.req.query("confirmedReferences") !== report.revision) {
      return c.json({
        success: false, code: "MEDIA_IN_USE", error: "文件仍被引用，请先核对引用记录。", report,
      }, 409);
    }
    await removePreview(c.env, adapter, key);
    await adapter.bucket.delete(destination.key);
    await forgetMediaName(c.env, key);
    return c.json({ success: true });
  } catch (err) {
    return c.json({ success: false, error: err instanceof StorageError ? err.message : "删除媒体文件失败" }, err instanceof StorageError ? err.status : 500);
  }
});

uploadRouter.post("/usage", requireAdmin, async c => {
  const body = await c.req.json().catch(() => null);
  if (typeof body?.storage !== "string" || !Array.isArray(body.keys) || body.keys.length > 30 || !body.keys.length)
    return c.json({ success: false, error: "请按存储桶分批检查，每批最多 30 个文件" }, 400);
  try {
    for (const key of body.keys) {
      if (typeof key !== "string" || !key || key.length > 1100 || /[\x00-\x1f\x7f]/.test(key))
        return c.json({ success: false, error: "文件编号无效" }, 400);
      const source = parseStorageObjectKey(key);
      if (source.id !== body.storage || reservedPreview(source.key)) return c.json({ success: false, error: "请选择同一个桶的原文件" }, 400);
    }
    return c.json({ success: true, unused: await unreferenced(c.env, c.req.url, body.keys) });
  } catch {
    return c.json({ success: false, error: "未能完成引用扫描，请重试" }, 503);
  }
});

uploadRouter.get("/references", requireAdmin, async (c) => {
  const key = c.req.query("key");
  if (!key) return c.json({ success: false, error: "请选择要检查的文件" }, 400);
  try {
    parseStorageObjectKey(key);
    return c.json({ success: true, report: await mediaReferences(c.env, c.req.url, key) });
  } catch {
    return c.json({ success: false, error: "暂时无法检查引用，请稍后再试" }, 503);
  }
});

// List eligible targets before accepting any replacement bytes.
uploadRouter.get("/replacement", requireAdmin, async c=>{
  const key=c.req.query("key");
  const page=Number(c.req.query("page") || 1);
  if (!validImageKey(key) || !Number.isInteger(page) || page<1 || page>100)
    return c.json({success:false,error:"请选择有效的原图和页码"},400);
  try {
    return c.json({success:true,...await replacementTargets(c.env,c.req.url,key,page)},200,{"Cache-Control":"private, no-store"});
  } catch {return c.json({success:false,error:"未能完整检查引用，请稍后再试"},503);}
});

// A replacement always starts from a new file, never an existing public URL.
// One private object per selected record also separates mixed access rules.
uploadRouter.post("/replacement",requireAdmin,c=>upload(c,true));
uploadRouter.post("/",requireEditor,c=>upload(c,false));

async function upload(c:Context<{ Bindings:Env; Variables:Variables }>,replace:boolean) {
  try {
    const request = c.req.raw;
    const type = (request.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
    if (replace && type!=="multipart/form-data") return c.json({success:false,error:"请上传新图片"},400);
    if (type.startsWith("audio/")) {
      const size = audioLength(request);
      if (!size || !request.body) return c.json({success:false, code:"UPLOAD_SIZE",error:"音频大小无效，最多 50 MiB"},413);
      let name: string;
      try { name = decodeURIComponent(request.headers.get("X-Shirine-Filename") || ""); }
      catch { return c.json({success:false, error:"文件名格式无效"},400); }
      return c.json(await streamAudio(c.env,request.body,size,type,name,request.headers.get("X-Shirine-Storage") || undefined));
    }

    const body = await c.req.parseBody();
    const file = body.file as File | undefined;

    if (!(file instanceof File)) {
      return c.json({ success: false, error: "No file provided" }, 400);
    }

    const declared = file.type?.toLowerCase() || "";
    const isAudio = declared.startsWith("audio/");
    const unknownImage = (!declared || declared==="application/octet-stream") && /\.(jpe?g|webp|gif|png|avif)$/i.test(file.name);
    if (!Object.hasOwn(ALLOWED_MIME_TYPES,declared) && !unknownImage)
      return c.json({success:false,code:"UPLOAD_FORMAT",error:"不支持此格式。图片可用 JPEG、PNG、WebP、GIF、AVIF，音频可用 MP3、FLAC、WAV、OGG、M4A、AAC。"},400);
    if (file.size > (isAudio ? audioSizeLimit : imageLimit))
      return c.json({success:false,code:"UPLOAD_SIZE",error:isAudio?"音频不能超过 50 MiB":"图片不能超过 10 MiB"},400);

    let plan: Awaited<ReturnType<typeof planReplacement>>;
    let batch: Replacement[] | undefined;
    if (replace) {
      const multiple = body.references !== undefined;
      const payload = multiple ? body.references : body.reference;
      if (isAudio || !validImageKey(body.original) || typeof payload !== "string" || payload.length > 1024
        || (multiple && (body.reference !== undefined || typeof body.storage !== "string" || !body.storage)))
        return c.json({success:false,error:"请选择图片和待更新的位置"},400);
      let ref: unknown;
      try { ref = JSON.parse(payload); } catch { return c.json({success:false,error:"无效的引用"},400); }
      if (multiple) {
        batch = replacementBatch(ref);
        if (!batch) return c.json({success:false,error:"请检查引用、数量及重复项"},400);
      } else {
        plan = await planReplacement(c.env,c.req.url,body.original,ref);
        if (!plan) return c.json({success:false,code:"MEDIA_CHANGED",error:"引用已变化，请重新检查"},409);
      }
    }
    if (isAudio && file.size >= streamAudioAt) {
      if (body.thumbnail !== undefined) return c.json({success:false,error:"音频不支持缩略图"},400);
      return c.json(await streamAudio(c.env,file.stream(),file.size,declared,file.name,typeof body.storage==="string" ? body.storage : undefined));
    }
    const rawBuffer=await file.arrayBuffer();
    const actual=isAudio ? undefined : imageType(rawBuffer);
    if (isAudio ? !validateAudioMagicBytes(rawBuffer,declared) : !actual)
      return c.json({success:false,code:"UPLOAD_SIGNATURE",error:isAudio?"音频数据无效或与格式不符，请重新导出":"图片数据无效，请检查文件是否损坏或重新导出"},400);
    const mime=actual ?? declared;
    const safeExt=ALLOWED_MIME_TYPES[mime];

    // Strip EXIF metadata to protect user privacy (GPS, camera info, serial numbers) for images only
    const fileBuffer = isAudio ? rawBuffer : stripExifFromBuffer(rawBuffer, mime);

    let preview: ArrayBuffer | undefined;
    if (body.thumbnail !== undefined && !(mime==="image/gif" && declared!==mime)) {
      if (isAudio || mime === "image/gif" || !(body.thumbnail instanceof File) ||
        body.thumbnail.type !== "image/webp" || body.thumbnail.size > 262144)
        return c.json({ success: false, error: "请上传 256 KiB 以内的 WebP 缩略图" }, 400);
      const bytes = await body.thumbnail.arrayBuffer();
      if (!validateImageMagicBytes(bytes, "image/webp") || bytes.byteLength < 30)
        return c.json({ success: false, error: "缩略图格式无效" }, 400);
      preview = stripExifFromBuffer(bytes, "image/webp");
    }

    const hashBuffer = await crypto.subtle.digest("SHA-1", fileBuffer);
    const hash = buf2hex(hashBuffer);
    const prefix = isAudio ? "audio" : "uploads";
    const adapter = await storageAdapter(c.env,typeof body.storage === "string" ? body.storage : undefined);

    const filename = file.name.split(/[\\/]/).pop() || `file.${safeExt}`;
    const originalName = actual ? imageName(filename,actual) : filename.replace(/[\x00-\x1f\x7f]/g, "").slice(0, 200);
    async function store(target: typeof plan) {
      const rawKey = `${prefix}/${hash}-${crypto.randomUUID()}.${safeExt}`;
      const key = storageObjectKey(adapter.id, rawKey);
      const stored = await adapter.bucket.put(rawKey, batch ? fileBuffer.slice(0) : fileBuffer, {
        httpMetadata: { contentType: mime },
        customMetadata: { originalName },
      });
      if (!stored) return { status: "failed" } as const;
      if (target && !(await target.commit(c.get("user")!,key))) {
        // Only delete after a definite compare-and-swap failure. If the DB
        // response was lost, a published reference may already use this file.
        await adapter.bucket.delete(rawKey);
        return { status: "changed" } as const;
      }
      const thumbnail = preview ? await savePreview(c.env, adapter, key, batch ? preview.slice(0) : preview) : undefined;
      return { status: "updated", key, stored, thumbnail } as const;
    }

    if (batch) {
      const results: ReplacementResult[] = [];
      for (const ref of batch) {
        const {kind,id} = ref;
        try {
          const target = await planReplacement(c.env, c.req.url, body.original as string, ref);
          const status = target ? (await store(target)).status : "changed";
          results.push({kind,id,status});
        } catch {
          results.push({kind,id,status:"failed"});
        }
      }
      return c.json({success:true,results},200,{"Cache-Control":"private, no-store"});
    }

    const saved = await store(plan);
    if (saved.status==="failed") return c.json({ success: false, error: "文件未能写入存储桶，请重试" }, 503);
    if (saved.status==="changed") return c.json({success:false,code:"MEDIA_CHANGED",error:"内容已变化，请重新检查"},409);
    const {stored, key, thumbnail} = saved;
    const publicUrl = `/api/blob/${key}`;

    return c.json({
      success: true,
      url: publicUrl,
      thumbnail, thumbnailBytes: thumbnail ? preview?.byteLength : undefined,
      key,
      size: fileBuffer.byteLength,
      type: mime,
      originalName,
      uploaded: stored.uploaded.toISOString(),
    });
  } catch (err) {
    return c.json({ success: false, error: err instanceof StorageError ? err.message : "上传文件失败" }, err instanceof StorageError ? err.status : 500);
  }
}

// GET /api/upload/blob/* (Legacy media proxy alias)
uploadRouter.get("/blob/*", async (c) => {
  return handleBlobStream(c);
});
