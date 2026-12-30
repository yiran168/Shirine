import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { Script, runInNewContext } from "node:vm";
import { packMascotFrame, prepareMascotRenderer } from "../../client/mascot-renderer.mjs";

const original = readFileSync(new URL("../../client/public/pio/l2d-widget.min.js", import.meta.url), "utf8");
const served = prepareMascotRenderer(original);

test("the versioned frame embeds exactly one unmodified renderer after the preload handlers", () => {
  const source = readFileSync(new URL("../../client/public/pio/live2d-host.html", import.meta.url), "utf8");
  const frame = packMascotFrame(source, served);
  expect(frame).not.toContain('src="/pio/l2d-widget.min.js');
  expect(frame.split(served)).toHaveLength(2);
  expect(frame.indexOf(served)).toBeGreaterThan(frame.indexOf("function readDescriptor("));
  expect(packMascotFrame(source, "const value = '$&';")).toContain("const value = '$&';");
  for (const changed of ["", source + source, frame]) {
    expect(() => packMascotFrame(changed, served)).toThrow("Cannot inline");
  }
  for (const unsafe of ["</ScRipT >", "<script>", "<!--"]) {
    expect(() => packMascotFrame(source, unsafe)).toThrow("Cannot inline");
  }
});

test("a widget update cannot silently leave a partially optimized renderer", () => {
  expect(() => new Script(served)).not.toThrow();
  expect(served.match(/this\.shirineBlendIndex\(/g)).toHaveLength(2);
  expect(() => prepareMascotRenderer(original.replace("registerBlendShader(){", "newName(){"))).toThrow("renderer changed");
  expect(() => prepareMascotRenderer(served)).toThrow("blend consumers");
  expect(() => prepareMascotRenderer(original.replace("startDraw(){", "differentLoop(){"))).toThrow("renderer changed");
});

test("pause and resume touch only the active draw loop, once, without replaying time spent hidden", () => {
  const start = served.indexOf("shirineSetPaused(paused)");
  const end = served.indexOf("playMotion(e,t,n)", start);
  expect(start).toBeGreaterThan(0);
  expect(end).toBeGreaterThan(start);
  for (const legacy of [false, true]) {
    const cancelled: number[] = [];
    const clock = { lastFrame: 10, deltaTime: 45 };
    const Renderer = runInNewContext("(class {" + served.slice(start, end) + "})", {
      window: { cancelAnimationFrame: (id: number) => cancelled.push(id) },
      Date: { now: () => 46_000 }, Nt: clock,
    });
    let starts = 0;
    const model = {
      _drawFrameId: 0 as number | null, isDrawStart: true, _destroyed: false, _released: false,
      startDraw() { expect(legacy).toBe(true); expect(this.isDrawStart).toBe(false); this.isDrawStart = true; this._drawFrameId = ++starts; },
      run() { expect(legacy).toBe(false); this._drawFrameId = ++starts; },
    };
    const host = new Renderer();
    host._state = legacy ? { l2d2Model: model } : { l2d6Model: model };
    host.shirineSetPaused(false);
    expect(starts).toBe(0);
    for (let i = 0; i < 4; i++) {
      host.shirineSetPaused(true);
      host.shirineSetPaused(true);
      expect(model._drawFrameId).toBeNull();
      expect(cancelled).toHaveLength(i + 1);
      host.shirineSetPaused(false);
      host.shirineSetPaused(false);
      expect(starts).toBe(i + 1);
      expect(model._drawFrameId).toBe(i + 1);
    }
    expect(cancelled).toEqual([0, 1, 2, 3]);
    if (!legacy) expect(clock).toEqual({ lastFrame: 46_000, deltaTime: 0 });
    host.shirineSetPaused(true);
    if (legacy) model._destroyed = true;
    else model._released = true;
    host.shirineSetPaused(false);
    expect(starts).toBe(4);
  }
});

test("the served renderer uploads cached or pending textures once and falls back on image errors", async () => {
  const start = served.indexOf("createTextureFromPngFile(e,t,n){");
  const end = served.indexOf("releaseTextures(){", start);
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  const texture = "https://model.example/textures/one.png";
  for (const state of ["complete", "pending", "failed", "loading-error", "standard", "decoded", "decode-error"]) {
    const sent: string[] = [];
    const uploaded: unknown[] = [];
    const created: TestImage[] = [];
    class TestImage {
      src = "";
      crossOrigin = "";
      naturalWidth = 0;
      complete = false;
      onload?: () => void;
      onerror?: () => void;
      constructor() { created.push(this); }
    }
    const prepared = state === "standard" ? undefined : new TestImage();
    if (prepared) {
      prepared.src = texture;
      prepared.complete = ["complete", "failed"].includes(state);
      prepared.naturalWidth = state === "complete" || state === "decoded" ? 512 : 0;
    }
    const gl = {
      createTexture: () => ({}),
      bindTexture() {}, texParameteri() {}, pixelStorei() {}, generateMipmap() {},
      texImage2D(...args: unknown[]) { uploaded.push(args.at(-1)); },
    };
    const handle = state === "decoded" ? Promise.resolve(prepared)
      : state === "decode-error" ? Promise.resolve(null) : prepared;
    const Renderer = runInNewContext("(class {" + served.slice(start, end) + "})", {
      Image: TestImage, go: class {}, queueMicrotask, Event,
      window: { shirineTakeTexture: (url: string) => url === texture ? handle : undefined,
        dispatchEvent: (event: Event) => sent.push(event.type) },
    });
    const renderer = Object.assign(new Renderer(), { _textures: [], _glManager: { getGl: () => gl } });
    const done: unknown[] = [];
    renderer.createTextureFromPngFile(texture, true, (result: { img: TestImage }) => done.push(result.img));
    expect(created).toHaveLength(1);
    const image = created[0];
    expect(image.src).toBe(texture);
    if (state === "standard") expect(image.crossOrigin).toBe("anonymous");
    expect(done).toHaveLength(0);
    if (state === "loading-error") image.onerror!();
    else if (!image.complete && handle === prepared) image.onload!();
    await Promise.resolve();
    const failed = state === "failed" || state === "loading-error" || state === "decode-error";
    expect(sent).toEqual(failed ? ["shirine-texture-error"] : []);
    expect(uploaded).toHaveLength(failed ? 0 : 1);
    expect(done).toHaveLength(failed ? 0 : 1);
    if (!failed) {
      expect(uploaded[0]).toBe(image);
      expect(done[0]).toBe(image);
    }
    expect(image.onload ?? null).toBeNull();
    expect(image.onerror ?? null).toBeNull();
  }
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
