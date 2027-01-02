import { readBoundedText } from "./response-json";
import { AwsClient } from "aws4fetch";
import type { Env } from "../types";
import { seal, unseal } from "./crypto";
import { encodeMediaKey } from "./media-access";

export type StorageChannel = {
  id: string;
  name: string;
  provider: string;
  endpoint: string;
  bucket: string;
  region: string;
  pathStyle: boolean;
  accessKeyId: string;
  secretAccessKey: string;
  enabled: boolean;
};
export type StorageConfig = { defaultId: string; channels: StorageChannel[] };
const settingsKey = "storage_channels_v1";
export class StorageError extends Error {
  constructor(
    message: string,
    public status: 400 | 503 = 503,
  ) {
    super(message);
  }
}
export class StorageRangeError extends Error {
  constructor(public readonly contentRange: string | null) {
    super("Requested range not satisfiable");
  }
}
export async function storageConfig(env: Env): Promise<StorageConfig> {
  const row = await env.DB.prepare("SELECT value FROM system_configs WHERE key=?")
    .bind(settingsKey)
    .first<{ value: string }>();
  if (!row) return { defaultId: "r2", channels: [] };
  try {
    return JSON.parse(await unseal(row.value, env, settingsKey));
  } catch {
    throw new StorageError("存储配置无法解密，请检查部署密钥");
  }
}
export async function saveStorageConfig(env: Env, config: StorageConfig) {
  await env.DB.prepare(
    "INSERT INTO system_configs(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=unixepoch()",
  )
    .bind(settingsKey, await seal(JSON.stringify(config), env, settingsKey))
    .run();
}
export function validateStorageEndpoint(raw: string): string {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new StorageError("存储端点不是有效 URL", 400);
  }
  // Only administrator-configured public HTTPS origins. No credentials, path, redirect or local address.
  const h = u.hostname.toLowerCase();
  if (
    u.protocol !== "https:" ||
    u.username ||
    u.password ||
    u.search ||
    u.hash ||
    u.pathname !== "/" ||
    (u.port && u.port !== "443") ||
    !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(h) ||
    /^\d+(?:\.\d+)+$/.test(h) ||
    /(?:^|\.)(localhost|local|internal|lan|home|test|invalid)$/.test(h)
  ) {
    throw new StorageError("请填写公网 HTTPS S3 根端点（不含存储桶、路径或凭据）", 400);
  }
  return u.origin;
}
export const storageObjectKey = (id: string, key: string) => (id === "r2" ? key : `_storage/${id}/${key}`);
export function parseStorageObjectKey(key: string) {
  if (!key.startsWith("_storage/")) return { id: "r2", key };
  const m = /^_storage\/([a-z0-9-]{1,48})\/(.+)$/.exec(key);
  if (!m || m[1] === "r2") throw new StorageError("存储文件地址无效", 400);
  return { id: m[1], key: m[2] };
}
const mediaTypes = new Map(
  Object.entries({
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    webp: "image/webp",
    gif: "image/gif",
    avif: "image/avif",
    mp3: "audio/mpeg",
    flac: "audio/flac",
    wav: "audio/wav",
    ogg: "audio/ogg",
    m4a: "audio/mp4",
    aac: "audio/aac",
    mp4: "video/mp4",
    webm: "video/webm",
  }),
);
export const mediaMimeType = (key: string) =>
  mediaTypes.get(key.split(".").pop()?.toLowerCase() || "") || "application/octet-stream";
const xmlDecode = (value: string) =>
  value.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[\da-f]+);/gi, (_, entity: string) => {
    if (entity.startsWith("#")) {
      const n = entity[1] === "x" ? parseInt(entity.slice(2), 16) : Number(entity.slice(1));
      return n <= 0x10ffff ? String.fromCodePoint(n) : "";
    }
    return ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" } as Record<string, string>)[entity] || "";
  });
export function parseS3List(xml: string) {
  if (
    xml.length > 2_000_000 ||
    /<!DOCTYPE|<!ENTITY/i.test(xml) ||
    !/<ListBucketResult(?:\s|>)/.test(xml) ||
    !/<\/ListBucketResult>\s*$/.test(xml)
  )
    throw new StorageError("存储服务返回了无效文件列表");
  const tag = (s: string, name: string) =>
    xmlDecode(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(s)?.[1] || "");
  const encoded = tag(xml, "EncodingType") === "url";
  const objects = [...xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)].map((m) => {
    const key = encoded ? decodeURIComponent(tag(m[1], "Key")) : tag(m[1], "Key");
    const modified = Date.parse(tag(m[1], "LastModified"));
    return {
      key,
      size: Number(tag(m[1], "Size")) || 0,
      uploaded: Number.isFinite(modified) ? new Date(modified) : undefined,
      httpMetadata: { contentType: mediaMimeType(key) },
      customMetadata: { originalName: "" },
    };
  });
  const truncated = tag(xml, "IsTruncated") === "true",
    cursor = tag(xml, "NextContinuationToken");
  if (truncated && !cursor) throw new StorageError("存储服务缺少分页游标");
  return { objects, truncated, cursor };
}

export async function storageAdapter(env: Env, id?: string, listSignal?: AbortSignal) {
  // Historical R2 links never depend on S3 credentials or a default-bucket lookup.
  const config = id === "r2" ? { defaultId: "r2", channels: [] } : await storageConfig(env);
  const selected = id || config.defaultId;
  if (selected === "r2") {
    if (!env.STORAGE) throw new StorageError("R2 存储未配置，请配置绑定或选择其他存储桶");
    return { id: "r2", bucket: env.STORAGE };
  }
  const found = config.channels.find((c) => c.id === selected);
  if (!found) throw new StorageError("存储桶配置不存在");
  const channel: StorageChannel = found;
  const endpoint = validateStorageEndpoint(channel.endpoint);
  const aws = new AwsClient({
    accessKeyId: channel.accessKeyId,
    secretAccessKey: channel.secretAccessKey,
    service: "s3",
    region: channel.region,
    retries: 0,
  });
  async function call(
    method: string,
    key = "",
    query?: Record<string, string>,
    body?: ArrayBuffer | ReadableStream<Uint8Array>,
    headers: Record<string, string> = {},
  ) {
    if (key.split("/").some((segment) => segment === "." || segment === ".."))
      throw new StorageError("对象键含不受支持的路径片段，无法安全读取", 400);
    const u = new URL(endpoint);
    const encoded = encodeMediaKey(key);
    if (channel.pathStyle) u.pathname = `/${channel.bucket}/${encoded}`;
    else {
      u.hostname = `${channel.bucket}.${u.hostname}`;
      u.pathname = `/${encoded}`;
    }
    if (query) for (const [k, v] of Object.entries(query)) u.searchParams.set(k, v);
    try {
      const signed = await aws.sign(u.href, { method, body, headers });
      // Do not cut active audio transfers off at the connection deadline.
      const stream = method === "GET" && !query;
      const controller = new AbortController();
      const timeout = stream ? setTimeout(() => controller.abort(), 30_000) : null;
      const response = await fetch(signed, {
        redirect: "manual",
        signal: stream ? controller.signal : query && listSignal ? listSignal : AbortSignal.timeout(body instanceof ReadableStream ? 165_000 : 30_000),
      }).finally(() => clearTimeout(timeout));
      if (response.status === 404 && (method === "GET" || method === "HEAD" || method==="DELETE"&&query?.uploadId)) {
        await response.body?.cancel();
        return null;
      }
      if (response.status === 416 && headers.Range) {
        await response.body?.cancel();
        const range = response.headers.get("Content-Range");
        throw new StorageRangeError(range && /^bytes \*\/\d+$/.test(range) ? range : null);
      }
      if (!response.ok) {
        await response.body?.cancel();
        throw new StorageError(`存储服务请求失败（HTTP ${response.status}），请检查端点、区域及凭据权限`);
      }
      return response;
    } catch (e) {
      if (e instanceof StorageError || e instanceof StorageRangeError) throw e;
      throw new StorageError("无法连接存储服务，请检查公网端点及网络");
    }
  }
  // Match the small R2 interface already used by uploads and the protected media proxy.
  function resumeMultipartUpload(key:string,uploadId:string){
    return {
      uploadId,
      async uploadPart(partNumber:number,bytes:ArrayBuffer){
        if(!channel.enabled)throw new StorageError("目标存储桶已禁用");
        const r=await call("PUT",key,{partNumber:String(partNumber),uploadId},bytes);
        await r?.body?.cancel();
        const etag=r?.headers.get("etag");
        if(!etag||etag.length>240||/[<>&\r\n]/.test(etag))throw new StorageError("未取得有效的分片标识");
        return {partNumber,etag};
      },
      async complete(parts:R2UploadedPart[]){
        if(!channel.enabled)throw new StorageError("目标存储桶已禁用");
        const xml="<CompleteMultipartUpload>"+parts.map(p=>"<Part><PartNumber>"+p.partNumber+"</PartNumber><ETag>"+p.etag+"</ETag></Part>").join("")+"</CompleteMultipartUpload>";
        const r=await call("POST",key,{uploadId},new Uint8Array(new TextEncoder().encode(xml)).buffer,{"Content-Type":"application/xml"});
        const result=r&&await readBoundedText(r,65536);
        if(!result||!/<CompleteMultipartUploadResult[\s>]/.test(result)||/<Error[\s>]/.test(result))
          throw new StorageError("目标存储桶未能合并分片");
      },
      async abort(){
        const r=await call("DELETE",key,{uploadId});
        await r?.body?.cancel();
      }
    }
  }
  const bucket = {
    resumeMultipartUpload,
    async createMultipartUpload(key:string,options:{httpMetadata:{contentType:string}}){
      if(!channel.enabled)throw new StorageError("目标存储桶已禁用");
      const r=await call("POST",key,{uploads:""},undefined,{"Content-Type":options.httpMetadata.contentType});
      const result=r&&await readBoundedText(r,65536);
      const uploadId=result&&xmlDecode(/<UploadId>([^<]+)<\/UploadId>/.exec(result)?.[1]||"");
      if(!uploadId||uploadId.length>4096)throw new StorageError("目标存储桶不支持分片上传");
      return resumeMultipartUpload(key,uploadId);
    },
    async head(key: string) {
      const response = await call("HEAD", key);
      await response?.body?.cancel();
      return response;
    },
    async put(key: string, body: ArrayBuffer | ReadableStream<Uint8Array>, options: any) {
      if (!channel.enabled) throw new StorageError("该存储桶已停用上传", 400);
      const name = options.customMetadata?.originalName || "";
      const response = await call("PUT", key, undefined, body, {
        "Content-Type": options.httpMetadata.contentType,
        "x-amz-meta-original-name": encodeURIComponent(name),
      });
      await response?.body?.cancel();
      const uploaded = new Date();
      await env.DB.prepare(
        "INSERT INTO storage_media(key,original_name,content_type,uploaded) VALUES(?,?,?,?) ON CONFLICT(key) DO UPDATE SET original_name=excluded.original_name,content_type=excluded.content_type,uploaded=excluded.uploaded",
      )
        .bind(storageObjectKey(selected, key), name, options.httpMetadata.contentType, uploaded.toISOString())
        .run();
      return { uploaded };
    },
    async list(options: any = {}) {
      const limit = Math.min(options.limit || 100, 100);
      const response = await call("GET", "", {
        "list-type": "2",
        "max-keys": String(limit),
        "encoding-type": "url",
        ...(options.cursor ? { "continuation-token": options.cursor } : {}),
      });
      if (!response) throw new StorageError("存储桶不存在");
      // Bound the XML response while reading, not after buffering arbitrary upstream data.
      const reader = response.body!.getReader();
      const decoder = new TextDecoder();
      let text = "";
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          text += decoder.decode(value, { stream: true });
          if (text.length > 2_000_000) throw new StorageError("文件列表响应过大");
        }
      } finally {
        await reader.cancel();
      }
      const result = parseS3List(text + decoder.decode());
      if (result.objects.length > limit) throw new StorageError("存储服务返回的文件数量超出分页上限");
      if (result.objects.length) {
        const keys = result.objects.map((o) => storageObjectKey(selected, o.key));
        const names = await env.DB.prepare(
          `SELECT key,original_name,content_type,uploaded FROM storage_media WHERE key IN (${keys.map(() => "?").join(",")})`,
        )
          .bind(...keys)
          .all<any>();
        const map = new Map(names.results.map((r) => [r.key, r]));
        for (const object of result.objects) {
          const metadata = map.get(storageObjectKey(selected, object.key));
          if (metadata) {
            object.customMetadata.originalName = metadata.original_name;
            object.httpMetadata.contentType = metadata.content_type;
            // Some S3-compatible catalogs omit LastModified. Use the original
            // upload record when available and keep undated files last.
            if (!object.uploaded && Number.isFinite(Date.parse(metadata.uploaded))) {
              object.uploaded = new Date(metadata.uploaded);
            }
          }
        }
      }
      return result;
    },
    async delete(key: string) {
      await (await call("DELETE", key))?.body?.cancel();
      await env.DB.prepare("DELETE FROM storage_media WHERE key=?")
        .bind(storageObjectKey(selected, key))
        .run();
    },
    async get(key: string, options?: { range: Headers }) {
      const requested = options?.range.get("Range");
      const response = await call("GET", key, undefined, undefined, requested ? { Range: requested } : {});
      if (!response) return null;
      let size = Number(response.headers.get("Content-Length") ?? NaN);
      let range: R2Range | undefined;
      if (response.status === 206) {
        const parts = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(response.headers.get("Content-Range") || "");
        const offset = Number(parts?.[1]),
          end = Number(parts?.[2]),
          total = Number(parts?.[3]);
        if (
          !requested ||
          ![offset, end, total].every(Number.isSafeInteger) ||
          offset > end ||
          end >= total ||
          (Number.isFinite(size) && size !== end - offset + 1)
        ) {
          await response.body?.cancel();
          throw new StorageError("存储服务返回了无效的媒体范围");
        }
        size = total;
        range = { offset, length: end - offset + 1 };
      }
      return {
        body: response.body,
        size,
        range,
        httpEtag: response.headers.get("etag") || "",
        writeHttpMetadata(headers: Headers) {
          headers.set("Content-Type", response.headers.get("content-type") || mediaMimeType(key));
        },
      };
    },
  };
  return { id: selected, bucket };
}
