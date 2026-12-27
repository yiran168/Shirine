import { expect, test } from "bun:test";
import { createNavigationProgress } from "../../client/src/utils/navigation-progress";

function preview() {
  let seq = 0;
  const frames = new Map<number, () => void>();
  const timers = new Map<number, () => void>();
  const delays: number[] = [];
  const classes = new Set(["opacity-0"]);
  const bar = { classList: { add: (name: string) => classes.add(name), remove: (name: string) => classes.delete(name) } };
  const line = { style: { transform: "", transition: "" } };
  const clock = {
    requestAnimationFrame: (cb: () => void) => { frames.set(++seq, cb); return seq; },
    cancelAnimationFrame: (id: number) => frames.delete(id),
    setTimeout: (cb: () => void, delay: number) => { delays.push(delay); timers.set(++seq, cb); return seq; },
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
    state: () => [classes.has("opacity-0"), line.style.transform, frames.size, timers.size],
    finishing: () => classes.has("progress-finishing"),
    transition: () => line.style.transition,
    delays,
  };
}

test("a cached or aborted visit never flashes a bar or an outgoing dim", () => {
  const page = preview();
  const visit = {};
  page.start(visit);
  expect(page.state()).toEqual([true, "", 0, 1]);
  page.finish(visit);
  page.frame();
  page.timeout();
  page.finish(visit);
  expect(page.state()).toEqual([true, "", 0, 0]);
});

test("rapid visits share a running transform and late responses cannot finish a newer visit", () => {
  const page = preview();
  const first = {}, second = {}, third = {};
  page.start(first);
  page.start(second);
  expect(page.state()).toEqual([true, "", 0, 1]);
  page.timeout();
  expect(page.state()).toEqual([false, "translateX(max(-94%, 28px - 100%))", 1, 0]);
  page.frame();
  page.start(third);
  page.finish(second);
  page.finish(first);
  page.timeout();
  expect(page.state()).toEqual([false, "translateX(-18%)", 0, 0]);
  page.finish(third);
  expect(page.state()).toEqual([false, "translateX(0)", 0, 1]);
  page.timeout();
  expect(page.state()).toEqual([true, "translateX(0)", 0, 0]);
});

test("pagehide and a visit ending between reveal and paint leave no animation callbacks", () => {
  const page = preview();
  const visit = {};
  page.start(visit);
  page.timeout();
  page.finish(visit);
  page.frame();
  expect(page.state()).toEqual([false, "translateX(0)", 0, 1]);
  page.start({});
  expect(page.state()).toEqual([true, "translateX(0)", 0, 1]);
  page.reset();
  page.timeout();
  expect(page.state()).toEqual([true, "translateX(-100%)", 0, 0]);
});

test("pagehide stops horizontal movement even after the first paint", () => {
  const page = preview();
  page.start({});
  page.timeout();
  page.frame();
  expect(page.transition()).toContain("6s");
  page.reset();
  expect(page.transition()).toBe("none");
  expect(page.state()).toEqual([true, "translateX(-100%)", 0, 0]);
});

test("one timer retires the line and portrait after travel and their shared fade", () => {
  const page = preview();
  const visit = {};
  page.start(visit);
  page.timeout();
  page.frame();
  page.finish(visit);
  expect(page.transition()).toBe("transform 150ms ease-out");
  expect(page.delays).toEqual([95, 150 + 100]);
  expect(page.finishing()).toBe(true);
  expect(page.state()).toEqual([false, "translateX(0)", 0, 1]);
  page.timeout();
  expect(page.state()).toEqual([true, "translateX(0)", 0, 0]);
});

test("a new visit interrupts the shared fade without inheriting an old timer", () => {
  const page = preview();
  const a = {}, b = {};
  page.start(a);
  page.timeout();
  expect(page.finishing()).toBe(false);
  page.finish(a);
  expect(page.finishing()).toBe(true);
  page.start(b);
  page.timeout();
  expect(page.finishing()).toBe(false);
  page.finish(a);
  expect(page.finishing()).toBe(false);
  page.finish(b);
  page.timeout();
  expect(page.state()).toEqual([true, "translateX(0)", 0, 0]);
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
  expect(active.size).toBe(0);
  page.timeout();
  expect(active.has(main)).toBe(true);
  page.start(b, next);
  page.finish(a);
  expect([...active]).toEqual([next]);
  page.reset();
  page.frame();
  page.timeout();
  expect(active.size).toBe(0);
  expect(page.state()).toEqual([true, "translateX(-100%)", 0, 0]);
});
