import { expect, test } from "bun:test";
import { dialogExit } from "../../client/src/utils/modal-dialog";
import { menuFade, panelChange, sidePanel } from "../../client/src/utils/motion";

function motionPreferences(system: boolean, site: boolean, run: () => void) {
  const originals = ["window", "document"].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
  try {
    Object.defineProperty(globalThis, "window", { configurable: true, value: {
      matchMedia: (query: string) => ({ matches: system && query === "(prefers-reduced-motion: reduce)" }),
    } });
    Object.defineProperty(globalThis, "document", { configurable: true, value: {
      documentElement: { classList: { contains: (name: string) => site && name === "motion-reduced" } },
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
