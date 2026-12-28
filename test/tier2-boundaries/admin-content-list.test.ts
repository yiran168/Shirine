import { expect, test } from "bun:test";
import { createContentListReader } from "../../client/src/utils/admin-content-list";
import { SUPPORTED_LANGUAGES } from "../../client/src/i18n/adminI18n";
import { getContentText } from "../../client/src/i18n/adminContent";

test("content labels keep placeholders for every admin language", () => {
  const keys = (locale: string) => Object.entries(getContentText(locale))
    .filter(([, value]) => value.trim())
    .map(([key, value]) => [key, value.match(/\{\w+\}/g)?.sort() ?? []]);
  const expected = keys("zh_CN");
  for (const { code } of SUPPORTED_LANGUAGES) expect(keys(code)).toEqual(expected);
  expect(getContentText("zh-TW")).toEqual(getContentText("zh_TW"));
});

const page = (...ids: number[]) => ({ success: true, data: ids.map(id => ({ id })), before: null as number | null });
const later = () => {
  let finish!: (value: ReturnType<typeof page>) => void;
  const pending = new Promise<ReturnType<typeof page>>(resolve => { finish = resolve; });
  return { finish, pending };
};

test("a late moment response cannot replace a newer list, including after a quick return", async () => {
  const old = later();
  const signals: AbortSignal[] = [];
  const reader = createContentListReader(async (_,signal) => {
    signals.push(signal);
    return signals.length === 1 ? old.pending : page(2);
  });
  const results: unknown[] = [];
  const first = reader.read("moments", items => results.push(items));
  await reader.read("moments", items => results.push(items));
  expect(signals[0].aborted).toBe(true);
  expect(signals[1].aborted).toBe(false);
  old.finish(page(1));
  await first;
  expect(results).toEqual([page(2).data]);
});

test("leaving a tab stops pagination and never commits a late list or an error", async () => {
  const first = later();
  const pages: number[] = [];
  const reader = createContentListReader(async (_, _signal, before) => {
    pages.push(before ?? 0);
    return { ...await first.pending, before: 4 };
  });
  const results: unknown[] = [];
  const pending = reader.read("posts", items => results.push(items));
  reader.cancel();
  first.finish(page(4));
  await pending;
  expect(pages).toEqual([0]);
  expect(results).toEqual([]);
});

test("incomplete and malformed pages keep the old rows until a complete retry", async () => {
  let second: () => ReturnType<typeof page> = () => { throw new Error("interrupted"); };
  const reader = createContentListReader(async (tab, _signal, before) => {
    if (tab === "moments") return { success: true, data: null };
    if (!before) return { ...page(3, 2), before: 2 };
    expect(before).toBe(2);
    return second();
  });
  const rows: number[][] = [];
  let failures = 0;
  const retry = (tab: "posts" | "moments") => reader.read(tab, items => {
    if (!items) failures++;
    else rows.push(items.map(item => item.id));
  });
  await retry("posts");
  second = () => page(2);
  await retry("posts");
  second = () => page(0);
  await retry("posts");
  await retry("moments");
  expect(failures).toBe(4);
  expect(rows).toEqual([]);
  second = () => page(1);
  await retry("posts");
  expect(rows).toEqual([[3, 2, 1]]);
});

test("an empty list is distinct from a failed request", async () => {
  const reader = createContentListReader(async tab => tab === "posts" ? page() : { success: false });
  const results: unknown[] = [];
  await reader.read("moments", items => results.push(items));
  await reader.read("posts", items => results.push(items));
  expect(results).toEqual([null, []]);
});

test("management reads require the explicit end marker, monotonic ids and the matching cursor", async () => {
  for (const response of [
    {success:true,data:[{id:1}]}, { ...page(3,1), before:2 }, page(2,2), page(2,4),
    { ...page(),before:1 }, { ...page(2), before:"2" }, {...page(3),success:false},
  ]) {
    const reader = createContentListReader(async () => response);
    const out: unknown[] = [];
    await reader.read("moments", items => out.push(items));
    expect(out).toEqual([null]);
  }
});

test("large moment lists restart the timeout per window and never commit partial data", async () => {
  const calls: unknown[] = [];
  const reader = createContentListReader(async (tab, signal, before) => {
    calls.push([tab, before]);
    if (!before) return { ...page(12,9), before:9 };
    if (before === 9) return { ...page(7,5), before:5 };
    return page(4,2);
  });
  const results: unknown[] = [];
  await reader.read("moments", rows => results.push(rows));
  expect(results).toEqual([page(12,9,7,5,4,2).data]);
  expect(calls).toEqual([["moments",undefined],["moments",9],["moments",5]]);
  const dropped = createContentListReader(async () => new Promise(() => {}),10);
  await dropped.read("posts", rows => results.push(rows));
  expect(results.at(-1)).toBeNull();
});

test("a refresh requires a matching acknowledgement, including a removed row", async () => {
  for (const [reply, expected] of [
    [{ ...page(5), item: 5 }, page(5).data],
    [{ ...page(), item: 5 }, []],
    [page(), null],
    [{ ...page(4), item: 5 }, null],
    [{ ...page(5), item: 6 }, null],
    [{ ...page(5), item: 5, before: 5 }, null],
    [{ ...page(5, 4), item: 5 }, null],
  ] as const) {
    const reader = createContentListReader(async (tab, _, before, item) => {
      expect([tab, before, item]).toEqual(["posts", undefined, 5]);
      return reply;
    });
    const result: unknown[] = [];
    await reader.read("posts", rows => result.push(rows), 5);
    expect(result).toEqual([expected]);
  }
});

test("returning during a draft save waits for its badge, but switching tabs cancels that wait", async () => {
  const writes = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  const issued: unknown[] = [];
  const results: unknown[] = [];
  const reader = createContentListReader(async (tab, _, __, item) => {
    issued.push([tab, item]);
    return item ? { ...page(item), item } : page(12);
  });
  for (const [index, write] of writes.entries()) {
    const pending = reader.read("posts", items => results.push(items), 3, write.promise);
    expect(issued.length).toBe(index);
    if (index) await reader.read("moments", items => results.push(items));
    write.resolve();
    await pending;
  }
  expect(issued).toEqual([["posts", 3], ["moments", undefined]]);
  expect(results).toEqual([page(3).data, page(12).data]);
});
