export const imageDefaults = { active: false, max: 2048, quality: 85, format: "webp", watermark: "" };
export type ImageOptions = typeof imageDefaults;

export function fitImage(w: number, h: number, max: number) {
  if (!w || !h || w * h > 40_000_000 || !Number.isInteger(max) || max < 64 || max > 8192)
    throw Error("图片尺寸超出处理范围");
  const ratio = Math.min(1, max / Math.max(w, h));
  return [Math.max(1, Math.round(w * ratio)), Math.max(1, Math.round(h * ratio))];
}

// Never flatten a motion image or strip the audio track of a media upload.
export async function prepareImage(file: File, options: ImageOptions) {
  const { active, max, quality, format, watermark } = options;
  if (!active || !/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 32 * 1024 * 1024) return file;
  if (!["webp", "png", "jpeg"].includes(format)) throw Error("图片格式无效");
  if (file.type !== "image/jpeg") {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const view = new DataView(bytes.buffer);
    const png = file.type === "image/png";
    for (let at = png ? 8 : 12; at + 8 <= bytes.length;) {
      const p = at + (png ? 4 : 0);
      const kind = String.fromCharCode(...bytes.subarray(p, p + 4));
      if (kind === "acTL" || kind === "ANIM" || kind === "ANMF") return file;
      const size = view.getUint32(at + (png ? 0 : 4), !png);
      at += size + (png ? 12 : 8 + (size % 2));
    }
  }
  const image = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  try {
    const [w, h] = fitImage(image.width, image.height, max);
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error("当前设备无法处理图片");
    ctx.imageSmoothingQuality = "high";
    if (format === "jpeg") {
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, w, h);
    }
    ctx.drawImage(image, 0, 0, w, h);
    if (watermark.trim()) {
      const size = Math.min(90, Math.max(10, Math.min(w, h) * 0.043));
      ctx.font = "600 " + size + "px sans-serif";
      ctx.textAlign = "right";
      ctx.fillStyle = "rgba(255,255,255,.8)";
      ctx.shadowColor = "rgba(0,0,0,.65)";
      ctx.shadowBlur = size * 0.16;
      ctx.fillText(
        watermark.trim().slice(0, 48),
        w - size * 0.65,
        h - size * 0.65,
        Math.max(1, w - size * 1.3),
      );
    }
    const type = "image/" + format;
    const result = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality / 100));
    if (!result || result.type !== type) throw Error("无法转换到所选格式");
    return new File(
      [result],
      file.name.replace(/\.[^.]+$/, "") + "." + (format === "jpeg" ? "jpg" : format),
      { type, lastModified: file.lastModified },
    );
  } finally {
    image.close();
    canvas.width = canvas.height = 0;
  }
}
