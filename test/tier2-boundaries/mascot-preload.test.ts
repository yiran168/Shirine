import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { gzipSync } from "node:zlib";

const host = readFileSync(new URL("../../client/public/pio/live2d-host.html", import.meta.url), "utf8");
const preload = readFileSync(new URL("../../client/src/components/features/pio/Live2DPreload.astro", import.meta.url), "utf8");
const loader = host.match(/<script>([\s\S]*?)<\/script>/)![1];
const hintsScript = [...host.matchAll(/<script>([\s\S]*?)<\/script>/g)][1][1];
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

function start(mode: "guest" | "admin", dismissed: string) {
  let inserted = false;
  const frame = { dataset: { mascotSrc: "/pio/live2d-host.html#" + packed }, src: "", hasAttribute: () => false };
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
    expect(start(surface, other)).toEqual({ inserted: true, src: "/pio/live2d-host.html#" + packed });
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
