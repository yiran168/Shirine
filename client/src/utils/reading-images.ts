type ImageVariant = { width: number; src: string };
declare const __SHIRINE_READING_IMAGES__: Record<string, ImageVariant[]>;
const presets = typeof __SHIRINE_READING_IMAGES__ === "undefined" ? {} : __SHIRINE_READING_IMAGES__;

// Only exact, project-relative paths may select an optimized copy. In particular,
// a URL with a query or a proxied upload is kept intact as a single URL.
export function imageVariants(
  source: string, kind: "banner" | "music", manifest: Record<string, ImageVariant[]> = presets,
): ImageVariant[] {
  const key = source.startsWith("/") ? source : "/" + source;
  return key.startsWith(`/assets/images/${kind}/`) && Object.hasOwn(manifest, key) ? manifest[key] : [];
}
