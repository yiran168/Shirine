import { expect, test } from "bun:test";
import { settingsAnchor } from "../../client/src/utils/settings-anchor";

function mount(hash = "#ai-service") {
  let observed: unknown;
  let resize = () => {};
  let offset = 3000;
  let pending: FrameRequestCallback | undefined;
  const view = Object.assign(new EventTarget(), {
    location: { hash },
    requestAnimationFrame(callback: FrameRequestCallback) { pending = callback; return 1; },
    cancelAnimationFrame() { pending = undefined; },
    ResizeObserver: class {
      constructor(callback: () => void) { resize = callback; }
      observe(node: unknown) { observed = node; }
      disconnect() { observed = undefined; }
    },
  });
  const doc = { defaultView: view, activeElement: null as EventTarget | null };
  const container = {};
  const panel = Object.assign(new EventTarget(), {
    id: "ai-service", isConnected: true, parentElement: container, ownerDocument: doc,
    focus() { doc.activeElement = panel; },
    scrollIntoView() { offset = 16; },
    getBoundingClientRect: () => ({ top: offset + 64 }),
    closest: () => ({
      getBoundingClientRect: () => ({ top: 64 }),
      scrollBy({ top }: { top: number }) { offset -= top; },
    }),
  });
  const action = settingsAnchor(panel as unknown as HTMLElement);
  return {
    view, panel, action, doc, offset: () => offset, observing: () => observed === container,
    grow(by: number) { offset += by; resize(); },
    paint() { const frame = pending; pending = undefined; frame?.(0); },
  };
}

test("a linked setting stays in place after asynchronous sections above it expand or shrink", () => {
  const run = mount();
  expect(run.doc.activeElement).toBe(run.panel);
  expect(run.observing()).toBe(true);
  for (const delta of [3500, -160, 0, 750]) {
    run.grow(delta);
    run.paint();
    expect(run.offset()).toBe(16);
  }
  run.action?.destroy();
  expect(run.observing()).toBe(false);
  run.grow(200);
  run.paint();
  expect(run.offset()).toBe(216);
});

test("normal tab entry and user interaction take priority over the original settings link", () => {
  for (const hash of ["", "#other"]) {
    const run = mount(hash);
    expect(run.doc.activeElement).toBeNull();
    expect(run.offset()).toBe(3000);
    expect(run.observing()).toBe(false);
  }
  for (const event of ["wheel", "keydown", "touchstart", "pointerdown", "hashchange", "blur"]) {
    const run = mount();
    run.grow(200);
    (event === "blur" ? run.panel : run.view).dispatchEvent(new Event(event));
    run.paint();
    run.grow(300);
    run.paint();
    expect(run.observing()).toBe(false);
    expect(run.offset()).toBe(516);
  }
});
