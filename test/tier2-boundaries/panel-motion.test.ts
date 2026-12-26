import { expect, test } from "bun:test";
import { dialogExit } from "../../client/src/utils/modal-dialog";
import { captureCardLayout, collapse, menuFade, panelChange, reveal, sidePanel } from "../../client/src/utils/motion";

function motionPreferences(system: boolean, site: boolean, run: () => void) {
  const originals = ["window", "document"].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
  try {
    Object.defineProperty(globalThis, "window", { configurable: true, value: {
      innerHeight: 810,
      matchMedia: (query: string) => ({ matches: system && query === "(prefers-reduced-motion: reduce)" }),
    } });
    Object.defineProperty(globalThis, "document", { configurable: true, value: {
      documentElement: { clientWidth: 390, classList: { contains: (name: string) => site && name === "motion-reduced" } },
    } });
    run();
  } finally {
    for (const [key, desc] of originals) {
      if (desc) Object.defineProperty(globalThis, key, desc);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
}

test("panel, menu and native dialog transitions honor both motion preferences", () => {
  for (const system of [true, false]) for (const site of [true, false]) {
    motionPreferences(system, site, () => {
      const enabled = !system && !site;
      const node = { open: true } as HTMLDialogElement;
      for (const transition of [menuFade(node), sidePanel(node), dialogExit(node)]) {
        expect(transition.duration > 0).toBe(enabled);
        expect(transition.css(0)).toContain("opacity:0");
        expect(transition.css(1)).toContain("opacity:1");
      }
      node.open = false;
      expect(dialogExit(node).duration).toBe(0);
    });
  }
});

test("Svelte passes an empty options object to menus without explicit parameters", () => {
  motionPreferences(false, false, () => {
    const node = {} as HTMLElement;
    for (const t of [0, .25, .5, .75, 1]) {
      const plain = menuFade(node, {}).css(t);
      expect(plain).toBe(menuFade(node).css(t));
      expect(plain).toContain(`translateY(${-4 * (1 - t)}px)`);
      expect(menuFade(node, { offset: 4 }).css(t)).toContain(`translateY(${4 * (1 - t)}px)`);
    }
  });
});

test("a new panel cancels the preceding animation and hidden panels stay idle", () => {
  motionPreferences(false, false, () => {
    const running = new Set<number>();
    let count = 0;
    const node = { animate() {
      const id = ++count;
      running.add(id);
      return { cancel: () => running.delete(id) };
    } } as unknown as HTMLElement;
    const effect = panelChange(node, "posts");
    expect([...running]).toEqual([1]);
    effect.update("posts");
    expect(count).toBe(1);
    effect.update("moments");
    expect([...running]).toEqual([2]);
    effect.update("");
    expect(running.size).toBe(0);
    effect.update("overview");
    effect.destroy();
    expect(running.size).toBe(0);
    motionPreferences(false, true, () => panelChange(node, "posts").destroy());
    expect(count).toBe(3);
  });
});

function surface() {
  const effects: { frames: Keyframe[]; timing: KeyframeAnimationOptions; cancelled: boolean; onfinish?: () => void }[] = [];
  let position = { left: 20, right: 360, top: 30, bottom: 130, width: 340, height: 100 };
  let reads = 0;
  const node = {
    style: { height: "max-content", overflow: "clip", opacity: ".8", transform: "rotate(1deg)" },
    scrollHeight: 180,
    getBoundingClientRect() { reads++; return position; },
    animate(frames: Keyframe[], timing: KeyframeAnimationOptions) {
      const effect = { frames, timing, cancelled: false, cancel() { this.cancelled = true; } };
      effects.push(effect);
      return effect;
    },
  } as unknown as HTMLElement;
  return { node, effects, reads: () => reads, set(next: Partial<typeof position>) { position = { ...position, ...next }; } };
}

test("collapsing a partially opened surface reverses from the current height and restores inline styles", () => {
  motionPreferences(false, false, () => {
    const s = surface();
    s.set({ height: 0 });
    const drawer = collapse(s.node, { open: false });
    drawer.update({ open: true });
    expect(s.effects[0].frames).toEqual([{ height: "0px" }, { height: "180px" }]);
    s.set({ height: 67 });
    drawer.update({ open: false });
    expect(s.effects[0].cancelled).toBe(true);
    expect(s.effects[1].frames).toEqual([{ height: "67px" }, { height: "0px" }]);
    drawer.update({ open: true, resetKey: "reloaded" });
    expect(s.effects[1].cancelled).toBe(true);
    expect(s.node.style.height).toBe("auto");
    expect(s.effects).toHaveLength(2);
    drawer.destroy();
    expect([s.node.style.height, s.node.style.overflow]).toEqual(["max-content", "clip"]);
  });
});

test("the reduced-motion path performs no layout measurements or deferred animations", () => {
  for (const system of [true, false]) motionPreferences(system, !system, () => {
    const s = surface();
    const section = collapse(s.node, { open: true });
    section.update({ open: false });
    expect(s.node.style.height).toBe("0px");
    reveal(s.node).destroy();
    captureCardLayout([s.node])();
    expect(s.reads()).toBe(0);
    expect(s.effects).toHaveLength(0);
    expect(s.node.style.transform).toBe("rotate(1deg)");
  });
});

test("staggered entrances are capped and never erase styles from a card's owner", () => {
  motionPreferences(false, false, () => {
    const s = surface();
    const card = reveal(s.node, { delay: 2000 });
    card.update({ delay: 2000 });
    expect(s.effects).toHaveLength(1);
    expect(s.effects[0].timing.delay).toBeLessThanOrEqual(90);
    s.effects[0].onfinish?.();
    expect([s.node.style.opacity, s.node.style.transform]).toEqual([".8", "rotate(1deg)"]);
    card.destroy();
  });
});

test("layout changes limit travel to visible cards and retire only the previous move", () => {
  motionPreferences(false, false, () => {
    const a = surface(), b = surface();
    const entrance = reveal(a.node);
    const play = captureCardLayout([a.node, b.node]);
    a.set({ top: 690, bottom: 790 });
    b.set({ top: 820, bottom: 920 });
    play();
    const [dx, dy] = String(a.effects[1].frames[0].translate).split(" ").map(Number.parseFloat);
    expect(dx).toBe(0);
    expect(dy).toBeCloseTo(-84);
    expect(b.effects).toHaveLength(0);
    const again = captureCardLayout([a.node]);
    expect(a.effects[0].cancelled).toBe(false);
    expect(a.effects[1].cancelled).toBe(true);
    a.set({ left: 0, right: 389, width: 389 });
    again();
    expect(a.effects[2].frames[0].translate).toBe("1px 0px");
    entrance.destroy();
  });
});
