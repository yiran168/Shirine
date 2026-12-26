import { expect, test } from "bun:test";
import { lensPixels } from "../../client/src/utils/liquid-lens";
import { glassModes, readGlass, validGlass } from "../../shared/appearance";

test("liquid is opt-in and old, missing or unknown glass settings keep their fallback", () => {
  expect(glassModes).toEqual(["none", "subtle", "vibrant", "crystal", "liquid"]);
  for (const mode of glassModes) {
    expect(validGlass(mode)).toBe(true);
    expect(readGlass(mode)).toBe(mode);
  }
  for (const value of [null, undefined, "", true, "off", "other", ["liquid"]]) {
    expect(validGlass(value)).toBe(false);
    expect(readGlass(value)).toBe("none");
  }
});

test("the lens samples inward at the four edges and stays neutral behind the labels", () => {
  for (const [width, height] of [[320, 49], [1420, 56], [960, 64]]) {
    const pixels = lensPixels(width, height);
    const mid = Math.floor(height / 2);
    const at = (x: number, y: number) => {
      const p = (width * y + x) * 4;
      return Array.from(pixels.subarray(p, p + 4));
    };
    expect(pixels.length).toBe(width * height * 4);
    const center = width / 2;
    expect(at(center, 0)[1]).toBeGreaterThan(at(center, 5)[1]);
    expect(at(center, height - 1)[1]).toBeLessThan(128);
    expect(at(0, mid)[0]).toBeGreaterThan(128);
    expect(at(width - 1, mid)[0]).toBeLessThan(128);
    for (const x of [mid, center, width - mid]) {
      for (const y of [11, mid, height - 12]) expect(at(x, y)).toEqual([128, 128, 0, 255]);
    }
    const [r, g] = at(mid >> 2, mid >> 2);
    expect(r).toBeGreaterThan(128);
    expect(r).toBe(g);
  }
});
