import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { gzipSync } from "node:zlib";
import { defaultMascotLibrary, mascotPreview, sampleTextureFiles } from "../../shared/mascot-models";
import { mascotScale, scaledMascotBounds } from "../../client/src/utils/mascot-position";
import { cancelPendingMascot } from "../../client/src/utils/mascot-visibility";
import { mascotBootstrap } from "../../client/mascot-bootstrap.mjs";

const host = readFileSync(new URL("../../client/public/pio/live2d-host.html", import.meta.url), "utf8");
const preload = readFileSync(new URL("../../client/src/components/features/pio/Live2DPreload.astro", import.meta.url), "utf8");
const connectionSource = readFileSync(new URL("../../client/src/components/features/pio/Live2DConnection.astro", import.meta.url), "utf8");
const previewScript = connectionSource.match(/<script is:inline data-preview-mode=[^>]*>([\s\S]*?)<\/script>/)![1];
const connection = connectionSource.match(/<script is:inline data-model-connection=[^>]*>([\s\S]*?)<\/script>/)![1];
const loader = host.match(/<script>([\s\S]*?)<\/script>/)![1];
const hintsScript = [...host.matchAll(/<script>([\s\S]*?)<\/script>/g)][1][1];
const resources = [...host.matchAll(/<script>([\s\S]*?)<\/script>/g)][2][1];
const bootstrap = mascotBootstrap();
const origin = "https://shirine.example";
const original = "/pio/models/NOIR/noir.moc3";
const payload = "MOC3 sample model for round-trip testing";
const hash = createHash("sha256").update(payload).digest("hex");
const packed = "/pio/packed/noir." + hash + ".bin";

function renderer(archive: () => Response, path = packed, supported = true) {
  const calls: string[] = [];
  const window = {
    fetch: async (input: string, _init?: RequestInit) => {
      calls.push(input);
      return input === packed ? archive() : new Response("original");
    },
  };
  runInNewContext(loader, {
    window, Response, crypto, location: { hash: "#" + path, origin },
    DecompressionStream: supported ? DecompressionStream : undefined,
  });
  return { calls, fetch: window.fetch };
}

test("the built-in model is decompressed and verified before reaching the renderer", async () => {
  for (const url of [original, origin + original]) {
    const frame = renderer(() => new Response(gzipSync(payload)));
    const result = await frame.fetch(url);
    expect(await result.text()).toBe(payload);
    expect(result.headers.get("content-type")).toBe("application/octet-stream");
    expect(frame.calls).toEqual([packed]);
  }
});

test("missing, damaged, mismatched or unreachable packages fall back to the original once", async () => {
  for (const failure of [
    () => new Response(null, { status: 404 }),
    () => new Response("corrupted"),
    () => new Response(gzipSync("different model")),
    () => { throw new Error("offline"); },
  ]) {
    const frame = renderer(failure);
    expect(await (await frame.fetch(original)).text()).toBe("original");
    expect(frame.calls).toEqual([packed, original]);
  }
});

test("custom models, unsupported browsers and explicit fetch options use the renderer's normal requests", async () => {
  const archive = () => new Response(gzipSync(payload));
  const custom = "/pio/models/example/model.moc3";
  const frame = renderer(archive);
  await frame.fetch(custom);
  await frame.fetch(original, { cache: "no-store" });
  expect(frame.calls).toEqual([custom, original]);
  for (const other of [renderer(archive, packed, false), renderer(archive, ""), renderer(archive, origin + packed)]) {
    await other.fetch(original);
    expect(other.calls).toEqual([original]);
  }
});

const [, hiyori, mao] = defaultMascotLibrary();
const manifest = mao.url;
const sampleBase = new URL(".", manifest).href;
const sampleData = {
  FileReferences: {
    Moc: "one.moc3", Textures: ["one.png"], Physics: "one.physics.json", Pose: "one.pose.json",
    Expressions: [{ File: "expressions/smile.json" }],
    Motions: { Idle: [{ File: "idle.json" }, { File: "idle.json" }, { File: "../ignored.json" }] },
  },
};

interface SampleNetwork {
  saveData?: boolean;
  effectiveType?: string;
  frameProtocol?: string;
  parentProtocol?: string;
  preference?: string;
  saveClass?: boolean;
}

function modelFrame(sample: boolean, respond: (url: string, options?: RequestInit) => Response | Promise<Response>, initial?: string,
  script?: object, connection?: SampleNetwork) {
  const calls: string[] = [];
  const errors: string[] = [];
  const hints: string[] = [];
  const listeners = new Map<string, (event: object) => void>();
  const timing = (protocol?: string) => ({
    getEntriesByName: (url: string, type: string) => protocol && type === "resource" && url === (initial ?? manifest)
      ? [{ nextHopProtocol: "http/1.1" }, { nextHopProtocol: protocol }] : [],
  });
  const parent = { performance: timing(connection?.parentProtocol), document: {
    querySelector: () => script,
    documentElement: { classList: { contains: (name: string) => name === "save-data" && connection?.saveClass } },
  }, postMessage(data: { type: string }, target: string) {
    expect(target).toBe(origin);
    errors.push(data.type);
  } };
  const window = {
    navigator: { connection },
    performance: timing(connection?.frameProtocol),
    localStorage: { getItem(key: string) {
      if (connection?.preference === "blocked") throw Error("Blocked storage");
      return key === "shirine:network" ? connection?.preference : undefined;
    } },
    frameElement: { dataset: { sample: initial ?? (sample ? manifest : undefined) }, hasAttribute: () => false },
    addEventListener: (type: string, listener: (event: object) => void) => listeners.set(type, listener),
    fetch: async (url: string, options?: RequestInit) => { calls.push(url); return respond(url, options); },
  };
  runInNewContext(resources, {
    window, parent, AbortController, Response, URL, location: { origin, href: origin + "/pio/live2d-host" },
    document: { createElement: () => ({}), head: { append: (hint: { href: string }) => hints.push(hint.href) } },
  });
  const init = (path = manifest) =>
    listeners.get("message")!({ origin, source: parent, data: { type: "l2d-init", config: { model: { path } } } });
  if (initial === undefined) init();
  const takeTexture = (window as typeof window & { shirineTakeTexture(path: string): unknown }).shirineTakeTexture;
  return { calls, errors, hints, fetch: window.fetch, listeners, init, takeTexture };
}

test("a visible sample starts in the page head, frames reuse it once and retries always refetch", async () => {
  for (const mode of ["guest", "admin"]) {
    for (const held of ["hide", "save", "prerender", "show", "offline"]) {
      const calls: string[] = [];
      const script = { dataset: { modelConnection: mode, sampleUrl: manifest } };
      runInNewContext(connection, {
        AbortController, Response, window: { setTimeout, clearTimeout },
        document: { currentScript: script, prerendering: held === "prerender" },
        navigator: { connection: { saveData: held === "save" } },
        sessionStorage: { getItem: (key: string) => key === "shirine_mascot_visible_" + mode && held === "hide" ? "false" : null },
        fetch: async (url: string, init: RequestInit) => {
          calls.push(url);
          if (held === "offline") throw Error("offline");
          return init.credentials === "omit" && init.referrerPolicy === "no-referrer"
            ? Response.json(sampleData) : new Response(null, { status: 400 });
        },
      });
      if (held !== "show" && held !== "offline") {
        expect(calls).toHaveLength(0);
        continue;
      }
      expect(calls).toEqual([manifest]);
      const other = modelFrame(true, () => Response.json(sampleData), hiyori.url, script);
      expect(other.calls).toEqual([hiyori.url]);
      const first = modelFrame(true, () => new Response(), manifest, script);
      first.init();
      expect((await first.fetch(manifest)).status).toBe(held === "offline" ? 502 : 200);
      expect(first.calls).not.toContain(manifest);
      expect(first.errors).toEqual(held === "offline" ? ["l2d-error"] : []);
      const retry = modelFrame(true, () => Response.json(sampleData), manifest, script);
      expect(retry.calls).toEqual([manifest]);
    }
  }
});

test("manifest timeout stops at the end of the response body while replacement cancels even a pending body", async () => {
  for (const action of ["timeout", "replace", "complete"]) {
    const script = { dataset: { modelConnection: "guest", sampleUrl: manifest } } as {
      dataset: object;
      shirineSample?: { text: Promise<string | null>; cancel: () => void };
    };
    let timer: (() => void) | undefined;
    let signal!: AbortSignal;
    let done!: () => void;
    const body = new Promise<string>((resolve, reject) => {
      done = () => resolve("model");
      runInNewContext(connection, {
        AbortController, Response,
        window: {
          setTimeout(fn: () => void, ms: number) { expect(ms).toBe(12000); timer = fn; return 3; },
          clearTimeout(id: number) { expect(id).toBe(3); timer = undefined; },
        },
        document: { currentScript: script }, navigator: {},
        fetch: async (_url: string, options: RequestInit) => {
          signal = options.signal!;
          signal.addEventListener("abort", () => reject(Error("retired")), { once: true });
          return { ok: true, text: () => body };
        },
      });
    });
    await Promise.resolve();
    const sample = script.shirineSample!;
    expect(signal.aborted).toBe(false);
    expect(timer).toBeDefined();
    if (action === "timeout") timer!();
    else if (action === "replace") sample.cancel();
    else done();
    expect(await sample.text).toBe(action === "complete" ? "model" : null);
    expect(signal.aborted).toBe(action !== "complete");
    expect(timer).toBeUndefined();
  }
});

test("only visible preset textures warm on unconstrained connections and pass to the matching frame once", async () => {
  for (const { name, url } of [mao, hiyori]) {
    const files = sampleTextureFiles(url);
    expect(files).toHaveLength(name === "Mao" ? 1 : 2);
    for (const state of ["fast", "3g", "2g", "save", "hide", "prerender"]) {
      const released: string[] = [];
      const requested: string[] = [];
      const data = { FileReferences: { Moc: name + ".moc3", Textures: files } };
      const script = { dataset: { modelConnection: "guest", sampleUrl: url, sampleImages: files.join(" ") } };
      let nextImage = 0;
      class ImageURL extends URL {
        static createObjectURL() { return "blob:test-" + nextImage++; }
        static revokeObjectURL(src: string) { released.push(src); }
      }
      class EarlyImage {
        src = "";
        async decode() { if (!this.src.startsWith("blob:")) throw Error("Blocking request"); }
      }
      runInNewContext(connection, {
        AbortController, Response, window: { setTimeout, clearTimeout }, URL: ImageURL, Image: EarlyImage,
        document: { currentScript: script, prerendering: state === "prerender" },
        navigator: { connection: { saveData: state === "save", effectiveType: state } },
        sessionStorage: { getItem: () => state === "hide" ? "false" : null },
        fetch: async (path: string, init: RequestInit) => {
          requested.push(path);
          if (init.credentials !== "omit" || init.referrerPolicy !== "no-referrer" || init.cache !== "force-cache" || init.priority !== "low") {
            return new Response(null, { status: 403 });
          }
          return path === url ? Response.json(data) : new Response("early");
        },
      });
      if (state !== "fast") {
        expect(requested).toEqual(state === "3g" ? [url] : []);
        expect(released).toHaveLength(0);
        continue;
      }
      const binary = new URL(data.FileReferences.Moc, url).href;
      const urls = files.map(file => new URL(file, url).href);
      expect(requested).toEqual([url]);
      // A mounted control can start its frame just before the inline bootstrap.
      // Both paths must perform the same, single handoff.
      if (name === "Mao") {
        expect(start("guest", "admin", script, url).src).toBeTruthy();
        expect(requested).toEqual([url, binary, ...urls]);
      }
      const frame = modelFrame(true, () => new Response(), url, script);
      expect(requested).toEqual([url, binary, ...urls]);
      expect((await frame.fetch(url)).status).toBe(200);
      expect(frame.hints).toEqual([]);
      expect(await (await frame.fetch(binary)).text()).toBe("early");
      expect(frame.calls).toEqual([]);
      expect(frame.takeTexture(urls[0] + "?another")).toBeUndefined();
      for (const path of urls) {
        const decoded = await frame.takeTexture(path) as EarlyImage;
        expect(decoded).toBeInstanceOf(EarlyImage);
        expect(released).toContain(decoded.src);
        expect(frame.takeTexture(path)).toBeUndefined();
      }
      expect(released).toHaveLength(files.length);
      const retry = modelFrame(true, () => Response.json(data), url, script);
      await retry.fetch(url);
      expect(retry.hints).toEqual(urls);
    }
  }
  expect(sampleTextureFiles("https://other.example/Mao/Mao.model3.json")).toEqual([]);
  expect(sampleTextureFiles(mao.url + "?different")).toEqual([]);
});

test("fast, visible tabs overlap the texture with CSS and reuse the early requests exactly once", async () => {
  for (const mode of ["guest", "admin"] as const) {
    for (const state of ["fast", "slow", "unknown", "background", "saving", "hidden", "prerender"]) {
      const requests: string[] = [];
      const signals: AbortSignal[] = [];
      const files = sampleTextureFiles(manifest);
      const script = { dataset: { modelConnection: mode, sampleUrl: manifest, sampleImages: files.join(" ") } };
      const root = { querySelector: () => script } as unknown as Document;
      runInNewContext(connection, {
        AbortController, Response, URL, window: { setTimeout, clearTimeout },
        document: { currentScript: script, hidden: state === "background", prerendering: state === "prerender" },
        navigator: { connection: state === "unknown" ? undefined :
          { effectiveType: "4g", downlink: state === "slow" ? 1.5 : 8, saveData: state === "saving" } },
        sessionStorage: { getItem: () => state === "hidden" ? "false" : null },
        fetch: (path: string, options: RequestInit) => {
          requests.push(path);
          signals.push(options.signal!);
          return new Promise<Response>((_, reject) =>
            options.signal!.addEventListener("abort", () => reject(new Error("cancelled")), { once: true }));
        },
      });
      if (["saving", "hidden", "prerender"].includes(state)) {
        expect(requests).toEqual([]);
        continue;
      }
      const expected = [manifest, sampleBase + "Mao.moc3", sampleBase + files[0]];
      expect(requests).toEqual(state === "fast" ? expected : [manifest]);
      start(mode, "none", script, manifest);
      expect(requests).toEqual(expected);
      cancelPendingMascot(hiyori.url, root);
      expect(signals.every(signal => !signal.aborted)).toBe(true);
      cancelPendingMascot(manifest, root);
      expect(signals.every(signal => signal.aborted)).toBe(true);
      expect("shirineSample" in script).toBe(false);
      start(mode, "none", script, manifest);
      expect(requests).toEqual(expected);
    }
  }
});

test("a failed or mismatched early binary falls back to the exact requested model once", async () => {
  const url = sampleBase + "one.moc3";
  for (const wrongPath of [false, true]) {
    const binary = { url: wrongPath ? sampleBase + "two.moc3" : url,
      response: Promise.resolve(wrongPath ? new Response("stale") : null) };
    const script = { shirineSample: { url: manifest, text: Promise.resolve(JSON.stringify(sampleData)), binary } };
    const frame = modelFrame(true, () => new Response("fresh"), manifest, script);
    expect((await frame.fetch(manifest)).status).toBe(200);
    expect(await (await frame.fetch(url)).text()).toBe("fresh");
    expect(frame.calls.filter(path => path.endsWith(".moc3"))).toEqual([url]);
    expect(frame.errors).toEqual([]);
  }
});

test("transfers belong to a single frame and are cancelled on teardown, failure or replacement", async () => {
  for (const reason of ["replace", "error", "close"]) {
    const controller = new AbortController();
    const script = { shirineSample: {
      url: manifest, text: Promise.resolve(JSON.stringify(sampleData)), cancel: () => controller.abort(),
    } };
    const frame = modelFrame(true, () => new Response(), manifest, script);
    await frame.fetch(manifest);
    frame.listeners.get("pagehide")!({ persisted: true });
    expect(controller.signal.aborted).toBe(false);
    if (reason === "replace") frame.init(hiyori.url);
    if (reason === "error") frame.listeners.get("shirine-texture-error")!({});
    if (reason === "close") frame.listeners.get("pagehide")!({ persisted: false });
    expect(controller.signal.aborted).toBe(true);
  }
});

test("replaced, mismatched and failed models never reuse stale images", async () => {
  const path = sampleBase + "one.png";
  for (const reason of ["changed", "mismatch", "failed"]) {
    const images = new Map([[path, { src: reason === "mismatch" ? path + "?different" : path }]]);
    const script = { shirineSample: { url: manifest, text: Promise.resolve(JSON.stringify(sampleData)), images } };
    const frame = modelFrame(true, () => new Response(), manifest, script);
    await frame.fetch(manifest);
    if (reason === "changed") frame.init(hiyori.url);
    if (reason === "failed") frame.listeners.get("shirine-texture-error")!({});
    if (reason === "mismatch") expect(frame.hints).toEqual([path]);
    expect(frame.takeTexture(path)).toBeUndefined();
  }
});

test("both pinned samples start before renderer init and reuse the response across repeated init", async () => {
  for (const { url } of [hiyori, mao]) {
    const frame = modelFrame(true, () => Response.json(sampleData), url);
    expect(frame.calls).toEqual([url]);
    frame.init(url);
    frame.init(url);
    expect(await (await frame.fetch(url)).json()).toEqual(sampleData);
    expect(frame.calls.filter(input => input === url)).toHaveLength(1);
    expect(frame.hints).toEqual([new URL("one.png", url).href]);
    expect(frame.errors).toEqual([]);
  }
});

test("sample prefetch is bounded and respects constrained connections without duplicate requests", async () => {
  const data = {
    FileReferences: {
      Moc: "one.moc3", Textures: ["one.png"],
      Expressions: Array.from({ length: 18 }, (_, n) => ({ File: "expression" + n + ".json" })),
    },
  };
  for (const [network, expected] of [
    [undefined, 12], [{ effectiveType: "4g" }, 12], [{ effectiveType: "3g" }, 5],
    [{ frameProtocol: "h2" }, 18], [{ frameProtocol: "h3", preference: "blocked" }, 18],
    [{ frameProtocol: "http/1.1" }, 12], [{ parentProtocol: "h3" }, 12],
    [{ frameProtocol: "h2", preference: "save" }, 5], [{ frameProtocol: "h2", saveClass: true }, 5],
    [{ frameProtocol: "h3", effectiveType: "3g" }, 5], [{ frameProtocol: "h3", saveData: true }, 5],
    [{ effectiveType: "2g" }, 5], [{ effectiveType: "slow-2g" }, 5], [{ saveData: true }, 5],
  ] as const) {
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const frame = modelFrame(true, async url => {
      if (url === manifest) return Response.json(data);
      await gate;
      return new Response(url);
    }, manifest, undefined, network);
    await frame.fetch(manifest);
    expect(frame.calls.length).toBe(1 + expected);
    // The renderer can consume both in-flight and queued resources.
    const first = frame.fetch(sampleBase + "one.moc3");
    const last = frame.fetch(sampleBase + "expression17.json");
    release();
    expect(await (await first).text()).toBe(sampleBase + "one.moc3");
    expect(await (await last).text()).toBe(sampleBase + "expression17.json");
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(frame.calls.length).toBe(20);
    expect(new Set(frame.calls).size).toBe(20);
  }
});

test("the page's multiplexed sample starts all 18 JSONs without waiting for its texture or an earlier response", async () => {
  const files = Array.from({ length: 18 }, (_, i) => ({ File: "file" + i + ".json" }));
  const data = { FileReferences: { Moc: "one.moc3", Textures: ["one.png"], Expressions: files } };
  const binary = { url: sampleBase + "one.moc3", response: Promise.resolve(new Response("early")) };
  for (const network of [{ parentProtocol: "h2" }, { parentProtocol: "h3" }]) {
    const script = { shirineSample: { url: manifest, text: Promise.resolve(JSON.stringify(data)), binary } };
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const frame = modelFrame(true, async (url, options) => {
      expect(options).toMatchObject({ credentials: "omit", referrerPolicy: "no-referrer", cache: "force-cache", priority: "low" });
      await gate;
      return new Response(url);
    }, manifest, script, network);
    await frame.fetch(manifest);
    expect(frame.calls).toEqual(files.map(file => sampleBase + file.File));
    release();
    for (const file of files) expect(await (await frame.fetch(sampleBase + file.File)).text()).toBe(sampleBase + file.File);
    expect(frame.calls.length).toBe(18);
  }
});

test("retiring a sample cancels in-flight transfers, drains no queue and cannot fail a replacement", async () => {
  const files = Array.from({ length: 24 }, (_, i) => ({ File: "file" + i + ".json" }));
  const data = { FileReferences: { Moc: "one.moc3", Textures: ["one.png"], Expressions: files } };
  for (const reason of ["replace", "error", "close"]) {
    const signals: AbortSignal[] = [];
    const frame = modelFrame(true, (url, options) => {
      if (url === manifest) return Response.json(data);
      if (!options?.signal) return new Response("unexpected retry");
      const signal = options.signal;
      signals.push(signal);
      return new Promise<Response>((_, reject) => signal.addEventListener("abort", () => reject(Error("retired")), { once: true }));
    }, manifest, undefined, { frameProtocol: "h2", preference: "save" });
    await frame.fetch(manifest);
    expect(signals).toHaveLength(5);
    const inFlight = frame.fetch(sampleBase + "one.moc3");
    const requested = frame.fetch(sampleBase + "file23.json");
    expect(signals).toHaveLength(6);
    frame.listeners.get("pagehide")!({ persisted: true });
    expect(signals.every(s => !s.aborted)).toBe(true);
    if (reason === "replace") frame.init(hiyori.url);
    if (reason === "error") frame.listeners.get("shirine-texture-error")!({});
    if (reason === "close") frame.listeners.get("pagehide")!({ persisted: false });
    expect(signals.every(s => s.aborted)).toBe(true);
    expect((await inFlight).status).toBe(503);
    expect((await requested).status).toBe(503);
    expect(frame.calls).toHaveLength(7);
    expect(frame.errors).toEqual(reason === "error" ? ["l2d-error"] : []);
  }
});

test("a late load from a previous instance cannot prime a newly selected copy of the same model", async () => {
  let resolve!: (value: Response) => void;
  const old = new Promise<Response>(done => { resolve = done; });
  let count = 0;
  const frame = modelFrame(true, url => url !== manifest ? new Response("ok")
    : ++count === 1 ? old : Response.json(sampleData), manifest);
  const previous = frame.fetch(manifest);
  frame.init(hiyori.url);
  frame.init(manifest);
  expect(await (await frame.fetch(manifest)).json()).toEqual(sampleData);
  resolve(Response.json(sampleData));
  expect((await previous).status).toBe(503);
  expect(frame.hints).toEqual([sampleBase + "one.png"]);
  expect(frame.calls.filter(url => url === manifest)).toHaveLength(2);
  expect(frame.errors).toHaveLength(0);
});

test("custom URLs and older sample markers never trigger a speculative request", async () => {
  for (const value of ["", "true", "https://models.example/custom.model3.json", manifest + "?token=invalid",
    manifest.replace("cdn.jsdelivr.net", "unrelated.example"), manifest.replace("Mao/Mao", "Mao/Hiyori")]) {
    const frame = modelFrame(false, () => Response.json(sampleData), value);
    expect(frame.calls).toEqual([]);
    frame.init();
    expect((await frame.fetch(manifest)).status).toBe(200);
    expect(frame.calls).toEqual([manifest]);
  }
});

test("a failed or superseded early descriptor never leaves stale textures or an unhandled rejection", async () => {
  const failed = modelFrame(true, async () => { throw Error("offline"); }, manifest);
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(failed.errors).toEqual([]);
  failed.init();
  expect((await failed.fetch(manifest)).status).toBe(502);
  expect(failed.errors).toEqual(["l2d-error"]);

  let finish!: (value: Response) => void;
  const delayed = new Promise<Response>(resolve => { finish = resolve; });
  const frame = modelFrame(true, url => url === manifest ? delayed : Response.json(sampleData), manifest);
  const replacement = "https://models.example/replacement.model3.json";
  frame.init(replacement);
  finish(Response.json(sampleData));
  expect((await frame.fetch(replacement)).status).toBe(200);
  expect(frame.calls).toEqual([manifest, replacement]);
  expect(frame.hints).toEqual(["https://models.example/one.png"]);
  expect(frame.errors).toEqual([]);
});

test("concurrent Cubism reads share one descriptor and only pinned examples warm optional files", async () => {
  for (const sample of [true, false]) {
    const frame = modelFrame(sample, url => url === manifest ? Response.json(sampleData) : new Response(url));
    const results = await Promise.all([frame.fetch(manifest), frame.fetch(manifest)]);
    for (const result of results) expect(await result.json()).toEqual(sampleData);
    const assets = ["one.moc3", "one.physics.json", "one.pose.json", "expressions/smile.json", "idle.json"];
    const expected = assets.map(file => sampleBase + file);
    expect(frame.calls).toEqual(sample ? [manifest, ...expected] : [manifest]);
    expect(frame.hints).toEqual([sampleBase + "one.png"]);
    for (const url of expected) expect(await (await frame.fetch(url)).text()).toBe(url);
    expect(frame.calls).toEqual([manifest, ...expected]);
    expect(frame.errors).toEqual([]);
  }
});

test("a missing manifest, broken model or failed texture signals fallback only once per frame", async () => {
  for (const response of [new Response(null, { status: 404 }), new Response("bad"), Response.json({})]) {
    const frame = modelFrame(true, () => response);
    expect((await frame.fetch(manifest)).status).toBe(502);
    expect((await frame.fetch(manifest)).status).toBe(502);
    expect(frame.calls).toEqual([manifest]);
    expect(frame.errors).toEqual(["l2d-error"]);
  }
  for (const asset of ["one.moc3", "one.png"]) {
    const frame = modelFrame(true, url => url === manifest ? Response.json(sampleData) : new Response(null, { status: 404 }));
    await frame.fetch(manifest);
    await frame.fetch(sampleBase + "idle.json");
    expect(frame.errors).toEqual([]);
    if (asset === "one.moc3") await frame.fetch(sampleBase + asset);
    else frame.listeners.get("shirine-texture-error")!({});
    expect(frame.errors).toEqual(["l2d-error"]);
    frame.listeners.get("unhandledrejection")!({});
    expect(frame.errors).toEqual(["l2d-error"]);
  }
});

function start(mode: "guest" | "admin", dismissed: string, script = {}, sample = "", prerendering = false) {
  let inserted = false;
  const frame = { dataset: { mascotSrc: "/pio/live2d-host#" + packed, sample }, src: "", hasAttribute: () => false, closest: () => null };
  const hints = {
    matches: () => true,
    content: {},
    replaceWith: () => { inserted = true; },
  };
  const sessionStorage = { getItem: (key: string) => key === "shirine_mascot_visible_" + dismissed ? "false" : null };
  runInNewContext(previewScript, {
    document: { prerendering, currentScript: { previousElementSibling: hints, dataset: { previewMode: mode } } },
    sessionStorage,
  });
  runInNewContext(bootstrap, {
    document: {
      prerendering, addEventListener: () => {},
      querySelector: (selector: string) => selector.startsWith("script") ? script : frame,
      currentScript: { dataset: { mascotMode: mode } },
    },
    window: { sessionStorage },
  });
  return { inserted, src: frame.src };
}

test("a late bootstrap cannot warm a different sample or an inactive frame", () => {
  let calls = 0;
  const script = { shirineSample: { url: mao.url, warm: () => { calls++; } } };
  start("guest", "guest", script, mao.url);
  start("admin", "guest", script, hiyori.url);
  expect(calls).toBe(0);
  expect(start("guest", "admin", {}, "", true)).toEqual({ inserted: false, src: "" });
  start("guest", "admin", script, mao.url);
  expect(calls).toBe(1);
});

test("the inactive surface does not preload and does not suppress the other surface", () => {
  for (const surface of ["guest", "admin"] as const) {
    const other = surface === "guest" ? "admin" : "guest";
    expect(start(surface, surface)).toEqual({ inserted: false, src: "" });
    expect(start(surface, other)).toEqual({ inserted: true, src: "/pio/live2d-host#" + packed });
  }
});

test("activation rechecks the tab setting and never races the interactive controller", () => {
  for (const state of ["ready", "dismissed", "started"] as const) {
    let activate = () => {};
    let dismissed = false, attached = false, starts = 0;
    const frame = {
      dataset: { mascotSrc: "/pio/live2d-host" },
      set src(value: string) { starts++; attached = !!value; },
      hasAttribute: () => attached,
      closest: () => null,
    };
    runInNewContext(bootstrap, {
      document: {
        prerendering: true,
        currentScript: { dataset: { mascotMode: "guest" } },
        addEventListener: (key: string, callback: () => void) => { if (key === "prerenderingchange") activate = callback; },
        querySelector: (selector: string) => selector.includes("iframe") ? frame : null,
      },
      window: { sessionStorage: { getItem: () => dismissed ? "false" : null } },
    });
    expect(starts).toBe(0);
    dismissed = state === "dismissed";
    attached = state === "started";
    activate();
    expect(starts).toBe(state === "ready" ? 1 : 0);
  }
});

function earlyImage(url: string, mode: "guest" | "admin", saved: string | null, previewUrl?: string) {
  const art = mascotPreview(url)!;
  let paint = () => {};
  let painted = false;
  let mounted = false;
  const image = {
    isConnected: true, src: "", getAttribute: (key: string) => key === "height" ? "360" : null, naturalWidth: 280,
    dataset: { previewSrc: previewUrl ?? art.src, bounds: JSON.stringify(art.bounds) },
    style: { transform: "" },
    hasAttribute: (name: string) => name === "src" && !!image.src,
    addEventListener: (name: string, fn: () => void) => { if (name === "load") paint = fn; },
    setAttribute: (name: string) => { if (name === "data-painted") painted = true; },
  };
  const root = {
    isConnected: true, style: { left: "", bottom: "" },
    hasAttribute: (name: string) => name === "data-mounted" && mounted,
    querySelector: () => image,
  };
  const frame = {
    dataset: { mascotSrc: "/pio/live2d-host" }, src: "", hasAttribute: () => false, closest: () => root,
  };
  const context = {
    document: {
      documentElement: { clientWidth: 390 }, currentScript: { dataset: { mascotMode: mode } },
      getElementById: () => null, querySelector: (selector: string) => selector.includes("iframe") ? frame : null,
    },
    window: { innerHeight: 844, sessionStorage: { getItem: () => null } },
    localStorage: { getItem: (key: string) => key === (mode === "admin" ? "shirine_live2d_admin_pos" : "shirine_live2d_pos") ? saved : null },
  };
  runInNewContext(bootstrap, context);
  return { image, frame, root, paint, painted: () => painted, takeOver: () => { mounted = true; } };
}

test("the early frame uses the saved anchor and the controller scale for all presets on both surfaces", () => {
  for (const { url } of defaultMascotLibrary()) for (const mode of ["guest", "admin"] as const) {
    const view = earlyImage(url, mode, '{"x":54,"y":126}');
    expect(view.image.src).toBe(mascotPreview(url)!.src);
    expect(view.painted()).toBe(false);
    view.paint();
    expect(view.painted()).toBe(true);
    expect(view.root.style).toEqual({ left: "54px", bottom: "126px" });
    const scale = mascotScale({ width: 390, height: 844 }, mode);
    expect(view.image.style.transform).toBe("scale(" + scale + ")");
  }
});

test("a missing, failed or late first frame cannot cover the page or reposition the controller", () => {
  for (const state of ["mounted", "failed", "replaced", "external"] as const) {
    const view = earlyImage(mao.url, "guest", null, state === "external" ? "https://example.com/mao-preview.webp" : undefined);
    if (state === "mounted") view.takeOver();
    if (state === "failed") view.image.naturalWidth = 0;
    if (state === "replaced") view.image.isConnected = false;
    if (state === "external") expect(view.image.src).toBe("");
    view.paint();
    expect(view.painted()).toBe(false);
    expect(view.root.style.left).toBe("");
    expect(view.frame.src).toBe("/pio/live2d-host");
  }
});

test("bad stored positions fall back to the normal gutter and old screen coordinates stay in bounds", () => {
  const body = scaledMascotBounds(mascotPreview(mao.url)!.bounds, mascotScale({ width: 390, height: 844 }, "guest"));
  for (const value of [null, "{", '{"x":"bad","y":13}', '{"x":1e400,"y":0}']) {
    const view = earlyImage(mao.url, "guest", value);
    view.paint();
    expect(parseFloat(view.root.style.left) + body.x).toBeCloseTo(12);
  }
  const edge = earlyImage(mao.url, "guest", '{"x":5000,"y":-600}');
  edge.paint();
  expect(parseFloat(edge.root.style.left) + body.x + body.width).toBeCloseTo(390);
  expect(parseFloat(edge.root.style.bottom) + 360 - body.y - body.height).toBeCloseTo(0);
});

test("the model frame alone preloads its assets and skips all default resources on custom models", () => {
  expect(connectionSource).toContain("href={preview.src}");
  expect(preload).not.toContain("preview.src");
  expect(preload).not.toContain("l2d-widget.min.js");
  expect(preload).not.toContain("texture_00.webp");
  for (const builtIn of [true, false]) for (const supported of [true, false]) {
    const hints: { href: string; as: string }[] = [];
    runInNewContext(hintsScript, {
      window: { frameElement: { hasAttribute: () => builtIn, dataset: { packed } } },
      crypto, location: { hash: "#" + packed },
      DecompressionStream: supported ? DecompressionStream : undefined,
      document: { createElement: () => ({}), head: { append: (link: any) => hints.push(link) } },
    });
    expect(hints).toHaveLength(builtIn ? 4 : 0);
    if (builtIn) {
      expect(hints.filter(item => item.as === "image")).toHaveLength(1);
      expect(hints.map(item => item.href)).toContain(supported ? packed : original);
    }
  }
});
