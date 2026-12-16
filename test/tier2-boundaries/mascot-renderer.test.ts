import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { Script, runInNewContext } from "node:vm";
import { prepareMascotRenderer } from "../../client/mascot-renderer.mjs";

const original = readFileSync(new URL("../../client/public/pio/l2d-widget.min.js", import.meta.url), "utf8");
const served = prepareMascotRenderer(original);

test("a widget update cannot silently leave a partially optimized renderer", () => {
  expect(() => new Script(served)).not.toThrow();
  expect(served.match(/this\.shirineBlendIndex\(/g)).toHaveLength(2);
  expect(() => prepareMascotRenderer(original.replace("registerBlendShader(){", "newName(){"))).toThrow("renderer changed");
  expect(() => prepareMascotRenderer(served)).toThrow("blend consumers");
});

test("advanced Live2D blends compile on demand, reuse mask variants and release only created programs", () => {
  // Run the shipped methods in isolation, including the real loop that maps
  // color/alpha combinations to their numeric shader slots.
  const start = served.indexOf("shirineBlendIndex(key)");
  const end = served.indexOf("loadShaderProgram(e,t){", start);
  expect(start).toBeGreaterThan(0);
  expect(end).toBeGreaterThan(start);
  const release = served.slice(served.indexOf("releaseShaderProgram(){"), served.indexOf("generateShaders(){"));
  const Renderer = runInNewContext("(class {" + served.slice(start, end) + release + "})", {
    Xe: { ColorBlend_None: 0, ColorBlend_Normal: 1, ColorBlend_AddCompatible: 2, ColorBlend_MultiplyCompatible: 3 },
    Ze: { AlphaBlend_None: 0, AlphaBlend_Over: 1 },
    jt: { ShaderType_Count: 3, ShaderType_Masked: 1, ShaderType_MaskedInverted: 2 },
  });
  const compiled: string[] = [];
  const released: number[] = [];
  const renderer = Object.assign(new Renderer(), {
    _colorBlendMap: new Map([[1, "Normal"], [4, "Screen"], [5, "Overlay"]]),
    _colorBlendValues: [0, 1, 2, 3, 4, 5],
    _alphaBlendMap: new Map([[1, "Over"], [2, "Atop"]]),
    _alphaBlendValues: [0, 1, 2],
    _blendShaderSetMap: new Map(),
    _shaderSets: Array.from({ length: 26 }, () => ({})),
    loadShaderProgram: (_vertex: string, fragment: string) => compiled.push(fragment),
    gl: { getAttribLocation: () => 1, getUniformLocation: () => 1, deleteProgram: (id: number) => released.push(id) },
  });
  renderer.registerBlendShader();
  expect(compiled).toHaveLength(1);
  expect(renderer._blendShaderSetMap.size).toBe(5);
  expect(renderer.shirineBlendIndex("OverlayAtop")).toBe(23);
  expect(compiled).toHaveLength(4);
  expect(compiled[1]).toContain("COLOR_BLEND_OVERLAY");
  expect(compiled[1]).toContain("ALPHA_BLEND_ATOP");
  expect(compiled[2]).toContain("CLIPPING_MASK");
  expect(renderer.shirineBlendIndex("OverlayAtop")).toBe(23);
  expect(compiled).toHaveLength(4);
  expect(renderer.shirineBlendIndex("ScreenOver")).toBe(14);
  expect(compiled).toHaveLength(7);
  renderer.releaseShaderProgram();
  expect(released.sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
});
