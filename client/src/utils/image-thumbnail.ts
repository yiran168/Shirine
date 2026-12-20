/** Only static raster files go through canvas. Originals stay unchanged. */
export async function imageThumbnail(file: File): Promise<Blob | undefined> {
  if (!/^image\/(jpe?g|png|webp|avif)$/i.test(file.type) || file.size > 10 * 1024 * 1024 ||
    file.size < 1024 || typeof createImageBitmap !== "function" || typeof document === "undefined") return;
  let bitmap: ImageBitmap | undefined;
  try {
    const header = new Uint8Array(await file.slice(0, 4096).arrayBuffer());
    const text = String.fromCharCode(...header);
    if (text.includes("acTL") || text.includes("ANIM") || text.includes("avis")) return;
    bitmap = await createImageBitmap(file);
    const long = Math.max(bitmap.width, bitmap.height);
    if (long <= 512) return;
    const canvas = document.createElement("canvas");
    const scale = 512 / long;
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const result = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/webp", .79));
    if (result?.type === "image/webp" && result.size > 0 && result.size <= 262144 && result.size < file.size) return result;
  } catch {
    // Decoding support varies across browsers. Upload the original in all cases.
  } finally { bitmap?.close(); }
}
