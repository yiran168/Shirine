import { expect, spyOn, test } from "bun:test";
import { getAdminText, loadAdminText, SUPPORTED_LANGUAGES } from "../../client/src/i18n/adminI18n";
import { albumsApi, authApi, postsApi } from "../../client/src/services/api";
import { createEditorLoad } from "../../client/src/utils/editor-load";

test("fast editor switches share the tools, but cancel earlier document reads", async () => {
  const tools = Promise.withResolvers<string>();
  let requests = 0;
  const results: string[] = [];
  const writer = createEditorLoad(() => {
    requests++;
    return tools.promise;
  }, value => results.push(value), () => results.push("error"));

  const first = writer.open("post");
  const second = writer.open("post");
  expect(first.aborted).toBe(true);
  expect(second.aborted).toBe(false);
  expect(requests).toBe(1);
  expect(results).toEqual([]);
  tools.resolve("ready");
  await tools.promise;
  expect(results).toEqual(["ready"]);
  const third = writer.open("post");
  expect(second.aborted).toBe(true);
  expect(requests).toBe(1);
  expect(results).toEqual(["ready", "ready"]);
  writer.cancel();
  expect(third.aborted).toBe(true);
});

test("a delayed module and its error cannot replace a different editor", async () => {
  for (const broken of [true, false]) {
    const post = Promise.withResolvers<string>();
    const moment = Promise.withResolvers<string>();
    const calls: string[] = [];
    const writer = createEditorLoad(kind => (kind === "post" ? post : moment).promise,
      value => calls.push(value), () => calls.push("error"));
    const a = writer.open("post");
    const b = writer.open("moment");
    moment.resolve("moment");
    await moment.promise;
    if (broken) post.reject(new Error("cancelled"));
    else post.resolve("post");
    await post.promise.catch(() => {});
    expect(a.aborted).toBe(true);
    expect(b.aborted).toBe(false);
    expect(calls).toEqual(["moment"]);
    if (!broken) {
      writer.open("post");
      expect(calls).toEqual(["moment", "post"]);
      expect(b.aborted).toBe(true);
    }
  }
});

test("leaving before a module settles cannot reopen a writer or surface a stale error", async () => {
  for (const reject of [false, true]) {
    const tools = Promise.withResolvers<string>();
    const calls: string[] = [];
    const writer = createEditorLoad(() => tools.promise, value => calls.push(value), () => calls.push("error"));
    const signal = writer.open("post");
    writer.cancel();
    if (reject) tools.reject(new Error("module unavailable"));
    else tools.resolve("ready");
    await tools.promise.catch(() => {});
    expect(signal.aborted).toBe(true);
    expect(calls).toEqual([]);
  }
});

test("a failed editor module stops the active read and allows retry", async () => {
  const calls: string[] = [];
  let fail = true;
  const writer = createEditorLoad(async () => {
    if (fail) throw new Error("module unavailable");
    return "ready";
  }, value => calls.push(value), () => calls.push("failed"));
  const signal = writer.open("post");
  await Promise.resolve();
  expect(signal.aborted).toBe(true);
  expect(calls).toEqual(["failed"]);
  fail = false;
  const next = writer.open("post");
  await Promise.resolve();
  expect(next.aborted).toBe(false);
  expect(calls).toEqual(["failed", "ready"]);
});

test("post and album detail requests forward cancellation to fetch", async () => {
  const seen: (AbortSignal | null | undefined)[] = [];
  const fetcher = spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
    seen.push(init?.signal);
    return Response.json({ success: true });
  });
  try {
    const controller = new AbortController();
    await postsApi.get(3, controller.signal);
    await albumsApi.get(2, controller.signal);
    await postsApi.get("example");
    controller.abort();
    expect(seen.map(signal => signal?.aborted)).toEqual([true, true, undefined]);
  } finally { fetcher.mockRestore(); }
});

test("a temporary session failure is distinguishable from a signed-out visitor", async () => {
  let status = 401;
  const fetcher = spyOn(globalThis, "fetch").mockImplementation(async () =>
    Response.json({ success: false, httpStatus: 401 }, { status }));
  try {
    expect((await authApi.me()).httpStatus).toBe(401);
    status = 503;
    expect((await authApi.me()).httpStatus).toBe(503);
  } finally { fetcher.mockRestore(); }
});

test("all admin opening messages are translated and preserve the section placeholder", async () => {
  await loadAdminText("zh_CN");
  for (const { code } of SUPPORTED_LANGUAGES) {
    const text = await loadAdminText(code);
    expect(getAdminText(code)).toBe(text);
    const opening = text.opening;
    expect(Object.keys(opening)).toEqual(Object.keys(getAdminText("zh_CN").opening));
    for (const [key, value] of Object.entries(opening)) {
      expect(value.trim()).not.toBe("");
      expect(value.match(/\{\w+\}/g) ?? []).toEqual(key === "section" ? ["{section}"] : []);
    }
    expect(opening.section.replace("{section}", text.guide)).toContain(text.guide);
  }
});
