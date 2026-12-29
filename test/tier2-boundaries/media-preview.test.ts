import { expect, test } from "bun:test";
import { createImageRenewal } from "../../client/src/utils/media-refresh";
import { syncCover } from "../../client/src/utils/cover-fallback";
import { momentPreviews } from "../../client/moment-previews.mjs";

const origin = "https://blog.example.test";
const link = (name = "photo", lifetime = -50) =>
  `/api/blob/images/${name}.webp?expires=${Math.floor(Date.now()/1000) + lifetime}&signature=${"a".repeat(64)}`;

function picture(path: string) {
  const img = Object.assign(new EventTarget(), {
    src: new URL(path, origin).href, srcset: "", currentSrc: "", isConnected: true,
    removeAttribute(name: string) { if (name === "srcset") this.srcset = ""; },
  });
  return img as unknown as HTMLImageElement;
}

test("partial or denied shared covers never replace an image source or start another download", () => {
  const changes: boolean[] = [];
  const src = origin + link("shared", 600);
  const image = {
    complete: false, naturalWidth: 0, src,
    toggleAttribute(key: string, value: boolean) {
      expect(key).toBe("data-cover-unavailable");
      changes.push(value);
      return value;
    },
  };
  const sync = () => syncCover(image as unknown as HTMLImageElement);
  sync();
  expect(changes).toEqual([]);
  image.complete = true;
  sync();
  expect(changes).toEqual([true]);
  image.naturalWidth = 800;
  sync();
  expect(changes).toEqual([true, false]);
  expect(image.src).toBe(src);
});

test("build previews cover local gallery assets, never signed, remote or dev URLs", () => {
  expect(momentPreviews(false).manifest).toEqual({});
  const manifest = momentPreviews(true).manifest;
  expect(Object.keys(manifest).length).toBeGreaterThan(0);
  for (const [src, variants] of Object.entries(manifest)) {
    expect(src).toStartWith("/images/moments/");
    expect(variants.map(v => v.width)).toEqual([256,512]);
    for (const variant of variants) {
      expect(variant.src).toBe(src.replace("/moments/", `/moment-previews/${variant.width}/`));
    }
  }
  expect(manifest[link()]).toBeUndefined();
  expect(manifest["https://example.org/picture.webp"]).toBeUndefined();
});

test("expired duplicates share a renewal and stale responses never overwrite a new selection", async () => {
  const expired = link(), renewed = link("photo", 600);
  let calls = 0;
  const refresh = createImageRenewal(origin, (async () => {
    calls++;
    return Response.json({success: true, url: renewed});
  }) as typeof fetch);
  const a = picture(expired), b = picture(expired), stale = picture(expired), detached = picture(expired);
  const updates = [a,b,stale,detached].map(img => refresh(img, new Event("error")));
  stale.src = "/new-selection.webp";
  Object.assign(detached, {isConnected: false});
  await Promise.all(updates);
  expect(calls).toBe(1);
  expect(a.src).toBe(renewed);
  expect(b.src).toBe(renewed);
  expect(stale.src).toBe("/new-selection.webp");
  expect(detached.src).toBe(origin + expired);
});

test("broken local files, external URLs and unexpired signed media do not trigger renewals", async () => {
  let calls = 0;
  const refresh = createImageRenewal(origin, (async () => { calls++; return new Response(); }) as typeof fetch);
  for (const path of ["/images/broken.webp", link("private", 500), "/api/blob/photo", "https://other.example" + link()]) {
    const img = picture(path);
    await refresh(img, new Event("error"));
    expect(img.src).toBe(new URL(path, origin).href);
  }
  expect(calls).toBe(0);
});

test("on a failed or mismatched renewal the component receives one error without an automatic loop", async () => {
  for (const result of [new Response(null,{status:403}), Response.json({success:true,url:link("other", 600)}),
    Response.json({success:true,url:"https://cdn.example.org" + link("photo", 600)})]) {
    const path = link();
    const img = picture(path);
    let calls = 0, errors = 0;
    const refresh = createImageRenewal(origin, (async () => { calls++; return result; }) as typeof fetch);
    img.addEventListener("error", e => { errors++; void refresh(img, e); });
    await refresh(img, new Event("error"));
    expect(errors).toBe(1);
    expect(calls).toBe(1);
    expect(img.src).toBe(origin + path);
  }
});
