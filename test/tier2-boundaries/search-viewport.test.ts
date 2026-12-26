import { expect, test } from "bun:test";
import { fitSearchViewport } from "../../client/src/utils/search-viewport";

function searchPanel() {
  const viewport = Object.assign(new EventTarget(), { height: 768, offsetTop: 0, scale: 1 });
  const frames = new Map<number, () => void>();
  let next = 0;
  const win = {
    visualViewport: viewport,
    requestAnimationFrame(fn: () => void) { frames.set(++next, fn); return next; },
    cancelAnimationFrame(id: number) { frames.delete(id); },
  };
  const style = new Map<string, string>();
  const panel = {
    ownerDocument: { defaultView: win },
    style: {
      setProperty(key: string, value: string) { style.set(key, value); },
      removeProperty(key: string) { style.delete(key); },
    },
  };
  const close = fitSearchViewport(panel as unknown as HTMLElement)!;
  const flush = () => { for (const run of frames.values()) run(); frames.clear(); };
  return { viewport, frames, style, close, flush };
}

test("keyboard resize and pan share a frame and keep only the latest visible area", () => {
  const { viewport, frames, style, close, flush } = searchPanel();
  expect(style.get("--search-view-height")).toBe("768px");
  viewport.height = 336;
  viewport.dispatchEvent(new Event("resize"));
  Object.assign(viewport, { height: 245.5, offsetTop: 93 });
  viewport.dispatchEvent(new Event("scroll"));
  expect(frames.size).toBe(1);
  flush();
  expect(style.get("--search-view-top")).toBe("93px");
  expect(style.get("--search-view-height")).toBe("245.5px");
  viewport.height = 0;
  viewport.dispatchEvent(new Event("resize"));
  flush();
  expect(style.get("--search-view-height")).toBe("245.5px");
  close();
});

test("zoom falls back to CSS and closing search cancels pending and future viewport work", () => {
  const { viewport, frames, style, close, flush } = searchPanel();
  viewport.scale = 2;
  viewport.dispatchEvent(new Event("resize"));
  flush();
  expect(style.size).toBe(0);
  Object.assign(viewport, { scale: 1, offsetTop: -20 });
  viewport.dispatchEvent(new Event("scroll"));
  flush();
  expect(style.get("--search-view-top")).toBe("0px");
  viewport.dispatchEvent(new Event("resize"));
  expect(frames.size).toBe(1);
  close();
  expect(style.size).toBe(0);
  viewport.dispatchEvent(new Event("scroll"));
  viewport.dispatchEvent(new Event("resize"));
  expect(frames.size).toBe(0);
  const fallback = { ownerDocument: { defaultView: { visualViewport: null } } };
  expect(fitSearchViewport(fallback as unknown as HTMLElement)).toBeUndefined();
});
