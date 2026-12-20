import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { gzipSync } from "node:zlib";
import { defaultMascotLibrary } from "../../shared/mascot-models";

const host = readFileSync(new URL("../../client/public/pio/live2d-host.html", import.meta.url), "utf8");
const preload = readFileSync(new URL("../../client/src/components/features/pio/Live2DPreload.astro", import.meta.url), "utf8");
const connection = readFileSync(new URL("../../client/src/components/features/pio/Live2DConnection.astro", import.meta.url), "utf8")
  .match(/<script is:inline [^>]*>([\s\S]*?)<\/script>/)![1];
const loader = host.match(/<script>([\s\S]*?)<\/script>/)![1];
const hintsScript = [...host.matchAll(/<script>([\s\S]*?)<\/script>/g)][1][1];
const resources = [...host.matchAll(/<script>([\s\S]*?)<\/script>/g)][2][1];
const bootstrap = preload.match(/<script is:inline data-mascot-mode=\{mode\}>([\s\S]*?)<\/script>/)![1];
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

function modelFrame(sample: boolean, respond: (url: string) => Response | Promise<Response>, initial?: string,
  script?: object, connection?: { saveData?: boolean; effectiveType?: string }) {
  const calls: string[] = [];
  const errors: string[] = [];
  const hints: string[] = [];
  const listeners = new Map<string, (event: object) => void>();
  const parent = { document: { querySelector: () => script }, postMessage(data: { type: string }, target: string) {
    expect(target).toBe(origin);
    errors.push(data.type);
  } };
  const window = {
    navigator: { connection },
    frameElement: { dataset: { sample: initial ?? (sample ? manifest : undefined) }, hasAttribute: () => false },
    addEventListener: (type: string, listener: (event: object) => void) => listeners.set(type, listener),
    fetch: async (url: string) => { calls.push(url); return respond(url); },
  };
  runInNewContext(resources, {
    window, parent, Response, URL, location: { origin, href: origin + "/pio/live2d-host" },
    document: { createElement: () => ({}), head: { append: (hint: { href: string }) => hints.push(hint.href) } },
  });
  const init = (path = manifest) =>
    listeners.get("message")!({ origin, source: parent, data: { type: "l2d-init", config: { model: { path } } } });
  if (initial === undefined) init();
  return { calls, errors, hints, fetch: window.fetch, listeners, init };
}

test("a visible sample starts in the page head, frames reuse it once and retries always refetch", async () => {
  for (const mode of ["guest", "admin"]) {
    for (const held of ["hide", "save", "prerender", "show", "offline"]) {
      const calls: string[] = [];
      const script = { dataset: { modelConnection: mode, sampleUrl: manifest } };
      runInNewContext(connection, {
        window: {},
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

function start(mode: "guest" | "admin", dismissed: string) {
  let inserted = false;
  const frame = { dataset: { mascotSrc: "/pio/live2d-host#" + packed }, src: "", hasAttribute: () => false };
  const hints = {
    matches: () => true,
    content: {},
    replaceWith: () => { inserted = true; },
  };
  runInNewContext(bootstrap, {
    document: {
      querySelector: () => frame,
      currentScript: { previousElementSibling: hints, dataset: { mascotMode: mode } },
    },
    sessionStorage: { getItem: (key: string) => key === "shirine_mascot_visible_" + dismissed ? "false" : null },
  });
  return { inserted, src: frame.src };
}

test("the inactive surface does not preload and does not suppress the other surface", () => {
  for (const surface of ["guest", "admin"] as const) {
    const other = surface === "guest" ? "admin" : "guest";
    expect(start(surface, surface)).toEqual({ inserted: false, src: "" });
    expect(start(surface, other)).toEqual({ inserted: true, src: "/pio/live2d-host#" + packed });
  }
});

test("the model frame alone preloads its assets and skips all default resources on custom models", () => {
  expect(preload).toContain("noir-preview.webp");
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
