import { expect, test } from "bun:test";
import { FancyboxHandler } from "../../client/src/utils/fancybox-handler";
import { viewerLabels } from "../../client/src/utils/fancybox-config";

const photos = [1, 2, 3, 4].map(n => ({ src: "/photos/" + n + ".webp", caption: "Photo " + n }));

test("viewer controls and screen reader labels use the site language", () => {
  for (const lang of ["en", "es", "id", "ja", "ko", "th", "tr", "vi", "zh_CN", "zh_TW"]) {
    const labels = viewerLabels(lang);
    expect(Object.values(labels).every(value => !!value?.trim())).toBe(true);
    expect(labels.GOTO.match(/%d/g)).toHaveLength(1);
    expect(labels.MODAL).toContain("Esc");
    expect(labels.ROTATE_CCW).not.toBe(labels.ROTATE_CW);
  }
  expect(viewerLabels("zh-CN").ZOOM_IN).toBe("放大");
  expect(viewerLabels("zh_TW").TOGGLE_FULLSCREEN).toBe("切換全螢幕");
  expect(viewerLabels("ja").ROTATE_CW).toBe("右に回転");
  expect(viewerLabels("en").FLIP_Y).toBe("Flip vertically");
});

function viewer() {
  type Options = { startIndex: number; triggerEl?: HTMLElement; Carousel: { Lazyload: { preload: number }; Thumbs: false | object } };
  const calls: { slides: typeof photos; options: Options }[] = [];
  const module = {
    Fancybox: {
      show: (slides: typeof photos, options: Options) => { calls.push({ slides, options }); },
      getInstance: () => undefined,
    } as unknown as typeof import("@fancyapps/ui").Fancybox,
  };
  const handler = new FancyboxHandler(async () => module);
  return { calls, handler };
}

test("galleries open at the clicked photo with a focus target and no full-size thumbnail strip", async () => {
  const { handler, calls } = viewer();
  const button = { isConnected: true } as HTMLElement;
  await handler.showGallery(photos, 2, button);
  expect(calls).toHaveLength(1);
  const { slides, options } = calls[0];
  expect(slides.map(slide => slide.src)).toEqual(photos.map(photo => photo.src));
  expect(options.startIndex).toBe(2);
  expect(options.triggerEl).toBe(button);
  expect(options.Carousel.Thumbs).toBe(false);
  expect(options.Carousel.Lazyload.preload).toBe(1);
  await handler.showGallery(photos.map(photo => ({ ...photo, thumbSrc: photo.src })));
  expect(calls[1].options.Carousel.Thumbs).toBe(false);
  await handler.showGallery(photos.map(photo => ({ ...photo, thumbSrc: photo.src + "?small" })));
  expect(calls[2].options.Carousel.Thumbs).toMatchObject({ showOnStart: true });
});

test("a delayed viewer never opens in another page or on a removed trigger", async () => {
  const { handler, calls } = viewer();
  const pending = handler.showGallery(photos, 3);
  handler.cleanup();
  await pending;
  await handler.showGallery(photos, 0, { isConnected: false } as HTMLElement);
  await handler.showGallery(photos, -1);
  await handler.showGallery(photos, photos.length);
  expect(calls).toHaveLength(0);
  await handler.showGallery(photos, 1);
  expect(calls.map(call => call.options.startIndex)).toEqual([1]);
});

test("when two photos are clicked before the module loads, only the last one opens", async () => {
  const { handler, calls } = viewer();
  await Promise.all([handler.showGallery(photos, 1), handler.showGallery(photos, 2)]);
  expect(calls.map(call => call.options.startIndex)).toEqual([2]);
});

test("cancelling a pending gesture during a viewer import never opens a late modal", async () => {
  const { handler, calls } = viewer();
  const request = new AbortController();
  const pending = handler.showGallery(photos, 2, undefined, request.signal);
  request.abort();
  await pending;
  await handler.showGallery(photos, 0, undefined, request.signal);
  expect(calls).toHaveLength(0);
  await handler.showGallery(photos, 3);
  expect(calls.map(call => call.options.startIndex)).toEqual([3]);
});
