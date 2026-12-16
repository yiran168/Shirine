import { expect, test } from "bun:test";
import { fitAuthViewport } from "../../client/src/utils/auth-viewport";

function mobileDialog() {
  const viewport = Object.assign(new EventTarget(), { height: 568, offsetTop: 0, scale: 1 });
  const panel = { scrollTop: 0, getBoundingClientRect: () => ({ top: 105, bottom: viewport.offsetTop + viewport.height - 12 }) };
  class Field {
    top = 370;
    closest(selector: string) { return selector === ".auth-scroll" ? panel : null; }
    getBoundingClientRect() { return { top: this.top - panel.scrollTop, bottom: this.top + 44 - panel.scrollTop }; }
  }
  const field = new Field();
  const pending = new Map<number, () => void>();
  let next = 0;
  const win = {
    visualViewport: viewport,
    HTMLInputElement: Field,
    requestAnimationFrame(fn: () => void) { pending.set(++next, fn); return next; },
    cancelAnimationFrame(id: number) { pending.delete(id); },
  };
  const properties = new Map<string, string>();
  const dialog = Object.assign(new EventTarget(), {
    ownerDocument: { defaultView: win, activeElement: field },
    contains: (target: unknown) => target === field,
    style: { setProperty(key: string, value: string) { properties.set(key, value); } },
  });
  const action = fitAuthViewport(dialog as unknown as HTMLDialogElement)!;
  const flush = () => { for (const run of pending.values()) run(); pending.clear(); };
  return { dialog, action, field, panel, viewport, properties, pending, flush };
}

test("auth keeps focused fields above a panned soft keyboard and supports moving focus back up", () => {
  const { dialog, field, panel, viewport, properties, pending, flush } = mobileDialog();
  expect(properties.get("--auth-height")).toBe("568px");
  expect(panel.scrollTop).toBe(0);
  Object.assign(viewport, { height: 179, offsetTop: 40 });
  viewport.dispatchEvent(new Event("resize"));
  viewport.dispatchEvent(new Event("scroll"));
  expect(pending.size).toBe(1);
  flush();
  expect(properties.get("--auth-height")).toBe("179px");
  expect(properties.get("--auth-top")).toBe("40px");
  expect(field.getBoundingClientRect().bottom).toBe(panel.getBoundingClientRect().bottom - 12);
  field.top = 125;
  dialog.dispatchEvent(new Event("focusin"));
  flush();
  expect(field.getBoundingClientRect().top).toBe(panel.getBoundingClientRect().top + 12);
});

test("auth ignores pinch zoom, empty frames and focus outside the dialog, then removes all listeners", () => {
  const { dialog, action, panel, viewport, properties, pending, flush } = mobileDialog();
  for (const [scale, height] of [[2, 215], [1, 0]]) {
    Object.assign(viewport, { scale, height });
    viewport.dispatchEvent(new Event("resize"));
    flush();
    expect(properties.get("--auth-height")).toBe("568px");
  }
  dialog.contains = () => false;
  Object.assign(viewport, { height: 234, offsetTop: -10 });
  viewport.dispatchEvent(new Event("resize"));
  flush();
  expect(properties.get("--auth-top")).toBe("0px");
  expect(properties.get("--auth-height")).toBe("234px");
  expect(panel.scrollTop).toBe(0);
  viewport.dispatchEvent(new Event("resize"));
  action.destroy();
  viewport.dispatchEvent(new Event("resize"));
  viewport.dispatchEvent(new Event("scroll"));
  dialog.dispatchEvent(new Event("focusin"));
  expect(pending.size).toBe(0);
});

test("auth without VisualViewport keeps its CSS layout", () => {
  const dialog = { ownerDocument: { defaultView: { visualViewport: null } } };
  expect(fitAuthViewport(dialog as unknown as HTMLDialogElement)).toBeUndefined();
});
