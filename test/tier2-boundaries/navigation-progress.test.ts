import { expect, test } from "bun:test";
import { createNavigationProgress } from "../../client/src/utils/navigation-progress";

function preview() {
  let seq = 0;
  const frames = new Map<number, () => void>();
  const timers = new Map<number, () => void>();
  const classes = new Set(["opacity-0"]);
  const bar = { classList: { add: (name: string) => classes.add(name), remove: (name: string) => classes.delete(name) } };
  const line = { style: { width: "", transition: "" } };
  const clock = {
    requestAnimationFrame: (cb: () => void) => { frames.set(++seq, cb); return seq; },
    cancelAnimationFrame: (id: number) => frames.delete(id),
    setTimeout: (cb: () => void) => { timers.set(++seq, cb); return seq; },
    clearTimeout: (id: number) => timers.delete(id),
  };
  const flush = (tasks: Map<number, () => void>) => {
    const ready = [...tasks.values()];
    tasks.clear();
    ready.forEach(cb => cb());
  };
  return {
    ...createNavigationProgress(bar as unknown as HTMLElement, line as HTMLElement, clock as unknown as Window),
    frame: () => flush(frames),
    timeout: () => flush(timers),
    state: () => [classes.has("opacity-0"), line.style.width, frames.size, timers.size],
  };
}

test("a fast navigation cannot regress from complete to loading on the next animation frame", () => {
  const page = preview();
  const visit = {};
  page.start(visit);
  expect(page.state()).toEqual([false, "0%", 1, 0]);
  page.finish(visit);
  page.frame();
  page.finish(visit);
  expect(page.state()).toEqual([false, "100%", 0, 1]);
  page.timeout();
  expect(page.state()).toEqual([true, "100%", 0, 0]);
});

test("rapid visits and late responses cannot finish a newer navigation", () => {
  const page = preview();
  const first = {}, second = {}, third = {};
  page.start(first);
  page.frame();
  page.finish(first);
  page.start(second);
  page.timeout();
  expect(page.state()).toEqual([false, "0%", 1, 0]);
  page.start(third);
  page.frame();
  page.finish(second);
  page.finish(first);
  page.timeout();
  expect(page.state()).toEqual([false, "82%", 0, 0]);
  page.finish(third);
  page.timeout();
  expect(page.state()).toEqual([true, "100%", 0, 0]);
});

test("leaving state follows the most recent document, including cancelled and restored pages", () => {
  const active = new Set<object>();
  const node = () => ({
    setAttribute(name: string) { if (name === "data-leaving") active.add(this); },
    removeAttribute(name: string) { if (name === "data-leaving") active.delete(this); },
  }) as unknown as HTMLElement;
  const page = preview();
  const a = {}, b = {}, main = node(), next = node();
  page.start(a, main);
  expect(active.has(main)).toBe(true);
  page.start(b, next);
  page.finish(a);
  expect([...active]).toEqual([next]);
  page.reset();
  page.frame();
  page.timeout();
  expect(active.size).toBe(0);
  expect(page.state()).toEqual([true, "100%", 0, 0]);
});
