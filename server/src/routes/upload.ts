import { audioSizeLimit, streamAudioAt } from "../../../shared/audio-format";
import { audioLength, streamAudio } from "../core/audio-stream";
import { imageLimit } from "../../../shared/image-type";
import { storageAdapter, storageObjectKey, parseStorageObjectKey, StorageError } from "../core/storage";
import { Hono, type Context } from "hono";
import type { Replacement, ReplacementResult } from "../../../shared/media-references";
import { planReplacement, replacementBatch, replacementTargets, validImageKey } from "../core/media-replacement";
import type { Env, Variables } from "../types";
import { matchReader, requireAdmin, requireEditor, requireReader } from "../core/middleware";
import { permittedUpload, prepareMedia } from "../core/media-payload";
import { resumeRouter } from "./resume";
import { handleBlobStream } from "../core/blob-handler";
import { encodeMediaKey } from "../core/media-access";
import { indexOriginals, mediaNames, presetNames, renameMedia, forgetMediaName } from "../core/media-names";
import { previewMap, previewUrl, removePreview, reservedPreview, savePreview } from "../core/thumbnails";
import { inspectMedia, mediaReferences, unreferenced } from "../core/media-references";

export const uploadRouter = new Hono<{ Bindings: Env; Variables: Variables }>();

uploadRouter.route("/resume",resumeRouter);

export { getPublicR2Url } from "../core/r2-config";

// GET /api/upload (List files in the selected media library)
uploadRouter.get("/", requireReader, matchReader, async (c) => {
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
    if(adapter.id==="r2")await indexOriginals(c.env,objects);
    return c.json({ success: true, objects, cursor: listed.truncated ? listed.cursor : null });
  } catch (err) {
    return c.json({ success: false, error: err instanceof StorageError ? err.message : "读取媒体库失败" }, err instanceof StorageError ? err.status : 500);
  }
});

uploadRouter.get("/preset-names", requireReader, matchReader, async (c) => {
  return c.json({ success: true, names: await presetNames(c.env) });
});

uploadRouter.put("/name", requireEditor, matchReader, async (c) => {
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
uploadRouter.delete("/:key{.+$}", requireAdmin, matchReader, async (c) => {
  const key = c.req.param("key");
  if (!key) {
    return c.json({ success: false, error: "Key is required" }, 400);
  }
  try {
    const destination = parseStorageObjectKey(key);
    if (reservedPreview(destination.key)) return c.json({ success: false, error: "请通过原图管理缩略图" }, 400);
    if(await c.env.DB.prepare("SELECT 1 FROM media_transfers WHERE source=?").bind(key).first())
      return c.json({success:false,error:"请先回退迁移并清理副本"},409);
    const adapter = await storageAdapter(c.env,destination.id);
    const { report, pauseSchedules } = await inspectMedia(c.env, c.req.url, key);
    const confirmation = c.req.query("confirmedReferences");
    if ((report.count || confirmation !== undefined) && confirmation !== report.revision) {
      return c.json({
        success: false, code: "MEDIA_IN_USE", error: "请核对最新的媒体引用记录。", report,
      }, 409);
    }
    if (!(await pauseSchedules())) {
      return c.json({ success: false, code: "MEDIA_CHANGED", error: "排期已变更，请重新核对引用。" }, 409);
    }
    await removePreview(c.env, adapter, key);
    await adapter.bucket.delete(destination.key);
    await forgetMediaName(c.env, key);
    return c.json({ success: true });
  } catch (err) {
    return c.json({ success: false, error: err instanceof StorageError ? err.message : "删除媒体文件失败" }, err instanceof StorageError ? err.status : 500);
  }
});

uploadRouter.post("/usage", requireAdmin, matchReader, async c => {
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

uploadRouter.get("/references", requireAdmin, matchReader, async (c) => {
  const key = c.req.query("key");
  if (!key) return c.json({ success: false, error: "请选择要检查的文件" }, 400);
  try {
    parseStorageObjectKey(key);
    const page=c.req.query("page")===undefined ? undefined : Number(c.req.query("page"));
    if (page!==undefined && (!Number.isSafeInteger(page) || page<1 || page>100))
      return c.json({ success:false,error:"无效页码" },400);
    return c.json({ success: true, report: await mediaReferences(c.env, c.req.url, key,page) });
  } catch {
    return c.json({ success: false, error: "暂时无法检查引用，请稍后再试" }, 503);
  }
});

// List eligible targets before accepting any replacement bytes.
uploadRouter.get("/replacement", requireAdmin, matchReader, async c=>{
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
uploadRouter.post("/replacement",requireAdmin, matchReader,c=>upload(c,true));
uploadRouter.post("/",requireEditor, matchReader,c=>upload(c,false));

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
    if (!permittedUpload(declared,file.name))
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
    let payload: Awaited<ReturnType<typeof prepareMedia>>;
    try { payload=await prepareMedia(await file.arrayBuffer(),declared,file.name,body.thumbnail); }
    catch (error) {
      if (!(error instanceof StorageError)) throw error;
      return c.json({success:false,code:"UPLOAD_SIGNATURE",error:error.message},error.status);
    }
    const { fileBuffer, preview, mime, originalName, keyFor }=payload;
    const adapter = await storageAdapter(c.env,typeof body.storage === "string" ? body.storage : undefined);

    async function store(target: typeof plan) {
      const rawKey = keyFor(crypto.randomUUID());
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
      await indexOriginals(c.env,[{key,originalName,uploaded:stored.uploaded.toISOString()}]);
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
