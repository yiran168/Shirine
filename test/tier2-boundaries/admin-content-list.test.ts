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

const page = (...ids: number[]) => ({ success: true, data: ids.map(id => ({ id })) });
const later = () => {
  let finish!: (value: ReturnType<typeof page>) => void;
  const pending = new Promise<ReturnType<typeof page>>(resolve => { finish = resolve; });
  return { finish, pending };
};

test("a late moment response cannot replace a newer list, including after a quick return", async () => {
  const old = later();
  const signals: AbortSignal[] = [];
  const reader = createContentListReader({
    posts: async () => page(),
    moments: async signal => {
      signals.push(signal);
      return signals.length === 1 ? old.pending : page(2);
    },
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
  const reader = createContentListReader({
    posts: async n => {
      pages.push(n);
      return { ...await first.pending, pagination: { totalPages: 2 } };
    },
    moments: async () => page(),
  });
  const results: unknown[] = [];
  const pending = reader.read("posts", items => results.push(items));
  reader.cancel();
  first.finish(page(4));
  await pending;
  expect(pages).toEqual([1]);
  expect(results).toEqual([]);
});

test("incomplete and malformed pages keep the old rows until a complete retry", async () => {
  let second: () => ReturnType<typeof page> = () => { throw new Error("interrupted"); };
  const reader = createContentListReader({
    posts: async n => ({ ...(n === 1 ? page(3, 2) : second()), pagination: { total: 3, totalPages: 2 } }),
    moments: async () => ({ success: true, data: null }),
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
  const reader = createContentListReader({
    posts: async () => ({ ...page(), pagination: { total: 0, totalPages: 0 } }),
    moments: async () => ({ success: false }),
  });
  const results: unknown[] = [];
  await reader.read("moments", items => results.push(items));
  await reader.read("posts", items => results.push(items));
  expect(results).toEqual([null, []]);
});
