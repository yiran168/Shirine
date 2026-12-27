import { imageName, imageType, rasterTypes, validateImageMagicBytes } from "../../../shared/image-type";
import { audioTypes, validateAudioMagicBytes } from "../../../shared/audio-format";
import { digest } from "../../../shared/transfer";
import { stripExifFromBuffer } from "../utils/exif";
import { StorageError } from "./storage";

export const acceptedMedia = { ...rasterTypes, "image/jpg": "jpg", ...audioTypes };

export function permittedUpload(type: string, name: string) {
  return (
    Object.hasOwn(acceptedMedia, type) ||
    ((!type || type === "application/octet-stream") && /\.(jpe?g|webp|gif|png|avif)$/i.test(name))
  );
}

export async function prepareMedia(raw: ArrayBuffer, declared: string, name: string, thumbnail?: unknown) {
  const audio = declared.startsWith("audio/");
  const actual = audio ? undefined : imageType(raw);
  if (audio ? !validateAudioMagicBytes(raw, declared) : !actual)
    throw new StorageError(
      audio ? "音频数据无效或与格式不符，请重新导出" : "图片数据无效，请检查文件是否损坏或重新导出",
      400,
    );
  const mime = actual ?? declared;
  const safeExt = actual ? rasterTypes[actual] : audioTypes[mime];
  if (!safeExt) throw new StorageError("不支持此格式", 400);
  const fileBuffer = audio ? raw : stripExifFromBuffer(raw, mime);
  let preview: ArrayBuffer | undefined;
  if (thumbnail !== undefined && !(mime === "image/gif" && declared !== mime)) {
    if (
      audio ||
      mime === "image/gif" ||
      !(thumbnail instanceof File) ||
      thumbnail.type !== "image/webp" ||
      thumbnail.size > 262144
    )
      throw new StorageError("请上传 256 KiB 以内的 WebP 缩略图", 400);
    const bytes = await thumbnail.arrayBuffer();
    if (!validateImageMagicBytes(bytes, "image/webp") || bytes.byteLength < 30)
      throw new StorageError("缩略图格式无效", 400);
    preview = stripExifFromBuffer(bytes, "image/webp");
  }
  // Keep the existing fingerprint convention for presets. Each independent
  // upload retains its own random key and access policy.
  const hash = await digest(fileBuffer, "SHA-1");
  const filename = name.split(/[\\/]/).pop() || `file.${safeExt}`;
  const originalName = actual
    ? imageName(filename, actual)
    : filename
        .replace(/[\x00-\x1f\x7f]/g, "")
        .slice(0, 200)
        .replace(/[\uD800-\uDBFF]$/, "");
  return {
    preview,
    mime,
    fileBuffer,
    originalName,
    keyFor: (id: string) => `${audio ? "audio" : "uploads"}/${hash}-${id}.${safeExt}`,
  };
}
