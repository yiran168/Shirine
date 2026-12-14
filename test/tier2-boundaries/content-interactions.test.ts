import { afterEach, expect, test } from "bun:test";
import { keepTappable, mascotRootMargin, observeMascotOverlap } from "../../client/src/utils/mascot-avoidance";
import { listenForUnlock } from "../../client/src/utils/content-unlock";
import { renderDynamicMarkdown } from "../../client/src/utils/dynamic-markdown";

const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
const originalObserver = Object.getOwnPropertyDescriptor(globalThis, "IntersectionObserver");
afterEach(() => {
  if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
  else Reflect.deleteProperty(globalThis, "window");
  if (originalObserver) Object.defineProperty(globalThis, "IntersectionObserver", originalObserver);
  else Reflect.deleteProperty(globalThis, "IntersectionObserver");
});

test("each inline unlock updates only the corresponding post or album and stops on navigation", () => {
  const events = new EventTarget();
  Object.defineProperty(globalThis, "window", { configurable: true, value: events });
  const seen: string[] = [];
  const stop = ["post:5", "post:51", "album:5"].map(key => listenForUnlock(key, () => seen.push(key)));
  const emit = (itemType: string, postId: number | string) => events.dispatchEvent(
    new CustomEvent("shirine-content-unlocked", { detail: { itemType, postId } }),
  );
  emit("post", 5);
  emit("album", "5");
  emit("album", 51);
  expect(seen).toEqual(["post:5", "album:5"]);
  for (const unsubscribe of stop) unsubscribe?.();
  emit("post", 5);
  expect(seen).toHaveLength(2);
});

test("the mascot avoids controls at its actual position, including the toolbar on either side", () => {
  const view = { width: 390, height: 844 };
  const body = { x: 68, y: 578, width: 156, height: 156 };
  expect(mascotRootMargin(body, 224, view)).toBe("-572px -110px -104px -62px");
  expect(mascotRootMargin({ ...body, x: 234, y: 0 }, 184, view)).toBe("0px 0px -682px -178px");
  expect(mascotRootMargin({ ...body, x: 0, y: 688 }, 156, view)).toBe("-682px -178px 0px 0px");
});

test("overlapping controls share an observer and release the character as targets disappear", () => {
  const observed = new Set<Element>();
  let notify: (node: Element, visible: boolean) => void;
  let instances = 0;
  class Observer {
    constructor(callback: (entries: { target: Element; isIntersecting: boolean }[]) => void) {
      instances++;
      notify = (target, isIntersecting) => callback([{ target, isIntersecting }]);
    }
    observe(target: Element) { observed.add(target); }
    unobserve(target: Element) { observed.delete(target); }
    disconnect() { observed.clear(); }
  }
  Object.defineProperty(globalThis, "IntersectionObserver", { configurable: true, value: Observer });
  const form = {} as HTMLElement;
  const comment = {} as HTMLElement;
  const a = keepTappable(form);
  let dimmed = false;
  const stop = observeMascotOverlap("0px", value => { dimmed = value; });
  const b = keepTappable(comment);
  try {
    expect(instances).toBe(1);
    expect(observed.size).toBe(2);
    notify!(form, true);
    notify!(comment, true);
    notify!(comment, false);
    expect(dimmed).toBe(true);
    a.destroy();
    expect(dimmed).toBe(false);
    notify!(form, true);
    expect(dimmed).toBe(false);
    notify!(comment, true);
    expect(dimmed).toBe(true);
  } finally {
    stop?.();
    a.destroy();
    b.destroy();
  }
  expect(observed.size).toBe(0);
  notify!(comment, true);
  expect(dimmed).toBe(false);
});

test("Markdown used by previews and inline unlocks preserves headings, formatting and local images", () => {
  const html = renderDynamicMarkdown("# 湖畔日落\n\n**旅行日记**\n\n![风景](/images/albums/AcgExample/01.webp)\n\n## 城市夜景");
  expect(html).toContain('<h1 id="湖畔日落">湖畔日落</h1>');
  expect(html).toContain('<h2 id="城市夜景">城市夜景</h2>');
  expect(html).toContain("<strong>旅行日记</strong>");
  expect(html).toContain('src="/images/albums/AcgExample/01.webp"');
  expect(html).toContain('alt="风景"');
});
