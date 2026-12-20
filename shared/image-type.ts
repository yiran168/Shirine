// Local Markdown import and the final upload handler use identical detection.
// The upload handler always performs its own check on the submitted bytes.
export const rasterTypes = {
  "image/jpeg":"jpg", "image/png":"png", "image/webp":"webp", "image/gif":"gif", "image/avif":"avif",
} as const;
export type RasterType = keyof typeof rasterTypes;
export const imageLimit = 10 * 1024 * 1024;
export function imageType(buffer:ArrayBuffer): RasterType | undefined {
  return (Object.keys(rasterTypes) as RasterType[]).find(type=>validateImageMagicBytes(buffer,type));
}

export function imageName(name:string, type:RasterType) {
  const clean=name.replace(/[\\/\x00-\x1f\x7f]/g,"").trim() || "image";
  const ext=rasterTypes[type];
  const match=/\.([a-z\d]{1,9})$/i.exec(clean);
  const current=match?.[1].toLowerCase();
  const suffix=current===ext || (current==="jpeg" && ext==="jpg") ? match![0] : "."+ext;
  return (clean.slice(0,match?.index).slice(0,200-suffix.length) || "image")+suffix;
}

export function validateImageMagicBytes(buffer: ArrayBuffer, mime: string): boolean {
  if (buffer.byteLength < 12) return false;
  const bytes = new Uint8Array(buffer,0,Math.min(buffer.byteLength,16));
  if (mime === "image/jpeg" || mime === "image/jpg") {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (mime === "image/png") {
    return (
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    );
  }
  if (mime === "image/gif") {
    return (
      bytes[0] === 0x47 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x38
    );
  }
  if (mime === "image/webp") {
    return (
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    );
  }
  if (mime === "image/avif") {
    if (String.fromCharCode(...bytes.slice(4, 8)) !== "ftyp") return false;
    const boxSize = new DataView(buffer).getUint32(0);
    if (boxSize < 16 || boxSize > buffer.byteLength || boxSize > 4096) return false;
    const brands = new Uint8Array(buffer, 8, boxSize - 8);
    for (let i = 0; i + 4 <= brands.length; i += 4) {
      if (i === 4) continue; // minor version, not a compatible brand
      if (["avif", "avis"].includes(String.fromCharCode(...brands.slice(i, i + 4)))) return true;
    }
    return false;
  }
  return false;
}
