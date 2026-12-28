import type { MomentImageDto } from "./dto";

// Older imports stored a string or { url, alt } instead of { src, alt }.
// A preview can skip an unreadable image. Editable data must round-trip
// every entry, including the image order used to position videos.
export function momentImages(raw: unknown, mode: "preview" | "edit"): MomentImageDto[] | null {
  if (typeof raw === "string") {
    try { raw = JSON.parse(raw); }
    catch { return null; }
  }
  if (!Array.isArray(raw)) return null;
  const images: MomentImageDto[] = [];
  for (const photo of raw) {
    const source = typeof photo === "string" ? photo : photo?.src || photo?.url;
    const alt = photo?.alt ?? "";
    if (typeof source !== "string" || !source.trim() || typeof alt !== "string") {
      if (mode === "edit") return null;
      if (typeof source !== "string" || !source.trim()) continue;
    }
    images.push({ src: source.trim(), alt: typeof alt === "string" ? alt : "" });
  }
  return images;
}
