import { resolveImageAsset } from "./asset-utils";
import { url } from "./url-utils";

type Variant = { width: number; src: string };
declare const __SHIRINE_OWNER_IMAGES__: Variant[];
const variants = typeof __SHIRINE_OWNER_IMAGES__ === "undefined" ? [] : __SHIRINE_OWNER_IMAGES__;
const bundled = "/assets/images/demo-avatar.webp";

export function ownerImage(size: "loading" | "moment" | "card", candidates = variants) {
  const widths = size === "loading" ? [64] : size === "moment" ? [64, 96] : [192, 256, 384, 512];
  const choices = [...candidates, { width: 512, src: bundled }].filter(v => widths.includes(v.width));
  const preferred = size === "card" ? 256 : 64;
  return {
    src: url(choices.find(v => v.width === preferred)?.src || bundled),
    srcset: choices.length > 1 ? choices.map(v => `${url(v.src)} ${v.width}w`).join(", ") : undefined,
    width: 512, height: 512,
  };
}

export async function profileImage(path: string, size: "moment" | "card") {
  if (path === bundled) return ownerImage(size);
  const image = await resolveImageAsset(path);
  if (typeof image === "string") return { src: image, srcset: undefined, width: undefined, height: undefined };
  return { src: image.src, srcset: undefined, width: image.width, height: image.height };
}
