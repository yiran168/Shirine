import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { clearBannerImage, recoverBannerCandidate, setBannerImage } from "../../client/src/utils/banner-image";
import { imageVariants } from "../../client/src/utils/reading-images";

const desktop = "/assets/images/banner/desktop/1.webp";
const mobile = "/assets/images/banner/mobile/1.webp";
const cover = "/assets/images/music/song.webp";
const candidates = [{ width: 480, src: "/_astro/banner-mobile-480.test.webp" }];
const music = [{ width: 64, src: "/_astro/music-cover-64.test.webp" }];
const manifest = { [mobile]: candidates, [cover]: music };

describe("image variants", () => {
  test("only the exact local source and the intended use select a preset", () => {
    expect(imageVariants(mobile.slice(1), "banner", manifest)).toBe(candidates);
    expect(imageVariants(cover, "music", manifest)).toBe(music);
    expect(imageVariants(cover, "banner", manifest)).toEqual([]);
    expect(imageVariants(mobile, "music", manifest)).toEqual([]);
    expect(imageVariants(mobile, "banner", Object.create(manifest))).toEqual([]);
  });

  test("never turns external or protected media into public copies", () => {
    for (const path of [
      mobile + "?token=user", mobile + "#v", "//example.com" + mobile,
      "https://example.com" + mobile, "/api/blob/private.webp", "/api/upload/blob/photo?expires=1",
      "/assets/images/banner/../music/song.webp", "__proto__", "constructor",
    ]) {
      expect(imageVariants(path, "banner", manifest)).toEqual([]);
      expect(imageVariants(path, "music", manifest)).toEqual([]);
    }
  });
});

const markup = readFileSync(new URL("../../client/src/components/organisms/BannerStage.astro", import.meta.url), "utf8");
const start = markup.match(/<script is:inline data-banner-start>([\s\S]*?)<\/script>/)![1];

function firstImage(phone: boolean, page: string, mode = "banner", image = mobile) {
  const img: { src?: string; srcset?: string; sizes?: string } = {};
  const stage = {
    dataset: {
      desktopImages: JSON.stringify([desktop]),
      mobileImages: JSON.stringify(image ? [image] : []),
      bannerSources: JSON.stringify({ [mobile]: candidates[0].src + " 480w" }),
    },
    querySelector: () => img,
  };
  runInNewContext(start, {
    document: {
      currentScript: { closest: () => stage },
      documentElement: { dataset: { wallpaperMode: mode } },
      body: { dataset: { currentPage: page } },
    },
    matchMedia: (query: string) => {
      expect(query).toBe("(min-width: 1024px)");
      return { matches: !phone };
    },
  });
  return img;
}

describe("banner before client startup", () => {
  test("selects one visible viewport and leaves the original as fallback", () => {
    expect(firstImage(true, "home")).toEqual({ src: mobile, srcset: candidates[0].src + " 480w", sizes: "100vw" });
    expect(firstImage(false, "home")).toEqual({ src: desktop });
    expect(firstImage(false, "post")).toEqual({ src: desktop });
  });

  test("does not request invisible, missing or disabled banners", () => {
    expect(firstImage(true, "post")).toEqual({});
    expect(firstImage(true, "home", "banner", "")).toEqual({});
    expect(firstImage(true, "home", "none")).toEqual({});
    expect(firstImage(false, "post", "none")).toEqual({});
  });

  test("a full-screen wallpaper starts the visible viewport even off the home page", () => {
    expect(firstImage(false, "post", "full")).toEqual({ src: desktop });
    expect(firstImage(true, "post", "full").src).toBe(mobile);
    expect(firstImage(true, "post", "full", "")).toEqual({});
  });

  test("preserves unmodified custom image URLs and ignores inherited keys", () => {
    for (const src of ["/api/blob/image?sig=x", "https://example.com/a.webp", "constructor"]) {
      expect(firstImage(true, "home", "banner", src)).toEqual({ src });
    }
  });
});

function fixture() {
  const removed: string[] = [];
  const attributes = new Map<string, string>();
  const image = {
    complete: false,
    naturalWidth: 0,
    onload: null as (() => void) | null,
    onerror: null as (() => void) | null,
    getAttribute: (name: string) => attributes.get(name) ?? null,
    hasAttribute: (name: string) => attributes.has(name),
    removeAttribute(name: string) {
      removed.push(name);
      attributes.delete(name);
    },
    set src(value: string) { attributes.set("src", value); },
    set srcset(value: string) { attributes.set("srcset", value); },
    set sizes(value: string) { attributes.set("sizes", value); },
  };
  const ready = (width: number) => {
    image.complete = true;
    image.naturalWidth = width;
    if (width) image.onload?.();
    else image.onerror?.();
  };
  return { image: image as unknown as HTMLImageElement, ready, removed, attributes };
}

describe("banner across resize and navigation", () => {
  test("a later density change can fail after the first image succeeded", () => {
    const { image, ready, attributes, removed } = fixture();
    let shown = 0;
    setBannerImage(image, mobile, "small.webp 480w, large.webp 828w", () => shown++);
    ready(480);
    ready(0);
    expect(attributes.get("src")).toBe(mobile);
    expect(attributes.has("srcset")).toBe(false);
    ready(0);
    ready(1200);
    expect(removed).toEqual(["srcset", "sizes"]);
    expect(shown).toBe(1);
  });

  test("rotation can require a fallback without an error event", async () => {
    const { image, ready, attributes } = fixture();
    setBannerImage(image, mobile, "small.webp 480w, large.webp 828w");
    ready(480);
    Object.assign(image, { naturalWidth: 0 });
    await recoverBannerCandidate(image);
    expect(attributes.get("src")).toBe(mobile);
    expect(attributes.has("srcset")).toBe(false);
  });

  test("a failed decode cannot remove a new slide's candidates", async () => {
    const { image, attributes } = fixture();
    setBannerImage(image, mobile, "small.webp 480w");
    image.decode = () => Promise.reject(new Error("old response"));
    const pending = recoverBannerCandidate(image);
    setBannerImage(image, desktop, "large.webp 1280w");
    Object.assign(image, { complete: true });
    await pending;
    expect(attributes.get("srcset")).toBe("large.webp 1280w");
  });

  test("an already failed candidate falls back once when the module starts", () => {
    const { image, ready, attributes } = fixture();
    image.src = mobile;
    image.srcset = "small.webp 480w";
    ready(0);
    let shown = 0;
    setBannerImage(image, mobile, "small.webp 480w", () => shown++);
    expect(attributes.has("srcset")).toBe(false);
    expect(shown).toBe(0);
    ready(1080);
    expect(shown).toBe(1);
  });

  test("hiding the banner drops every source without triggering the original or stale callbacks", () => {
    const { image, ready, removed, attributes } = fixture();
    let shown = 0;
    setBannerImage(image, mobile, "small.webp 480w", () => shown++);
    clearBannerImage(image);
    expect(removed).toEqual(["src", "srcset", "sizes"]);
    expect(attributes.size).toBe(0);
    ready(480);
    expect(shown).toBe(0);
    setBannerImage(image, mobile, "large.webp 828w", () => shown++);
    ready(828);
    expect(attributes.get("srcset")).toBe("large.webp 828w");
    expect(shown).toBe(1);
  });
});
