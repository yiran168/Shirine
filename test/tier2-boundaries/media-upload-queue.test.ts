import { expect, test } from "bun:test";
import { MediaSelectionQueue, needsMediaCatalog } from "../../client/src/utils/media-selection";
import { settleMediaReceipts } from "../../client/src/utils/media-duplicates";

const image = new File(["image"], "small.png", { type: "image/png" });
const sound = new File(["sound"], "one.wav", { type: "audio/wav" });

test("retrying just the failures clears only completed receipts from the same selection", () => {
  const pending = new Map([["other", "keep"], ["a", "1"], ["b", "2"], ["c", "3"], ["d", "4"]]);
  const history = {
    complete(saved: Map<string, string>) {
      for (const [id, value] of saved) if (pending.get(id) === value) pending.delete(id);
    },
  };
  const first = settleMediaReceipts(history, undefined, new Map([["a", "1"]]), false, true);
  const afterNext = settleMediaReceipts(history, first, new Map([["b", "2"]]), false, false);
  expect(afterNext).toEqual(first);
  expect(pending.has("b")).toBeFalse();
  const retry = settleMediaReceipts(history, afterNext, new Map([["c", "3"]]), true, true);
  expect(retry?.size).toBe(2);
  expect(pending.has("a")).toBeTrue();
  pending.set("a", "from-another-tab");
  expect(settleMediaReceipts(history, retry, new Map([["d", "4"]]), true, false)).toBeUndefined();
  expect([...pending]).toEqual([["other", "keep"], ["a", "from-another-tab"]]);
});

test("only upload immediately if there is no image or recovery comparison to perform", () => {
  expect(needsMediaCatalog([sound], false, false)).toBeFalse();
  expect(needsMediaCatalog([sound, image], false, false)).toBeTrue();
  expect(needsMediaCatalog([image], true, false)).toBeFalse();
  expect(needsMediaCatalog([sound], true, true)).toBeTrue();
  expect(needsMediaCatalog([new File(["?"], "no-mime")], false, false)).toBeTrue();
});

test("a selection stays bound to one account and bucket and can be consumed only once", () => {
  const queue = new MediaSelectionQueue();
  const files = [image, sound];
  expect(queue.add(0, "r2", files, false)).toBeFalse();
  expect(queue.add(3, "", files, false)).toBeFalse();
  expect(queue.add(3, "r2", [], false)).toBeFalse();
  expect(queue.add(3, "r2", files, false)).toBeTrue();
  files.length = 0;
  expect(queue.add(3, "r2", [sound], true)).toBeFalse();
  const item = queue.get("r2", 3)!;
  expect(queue.get("r2", 4)).toBeUndefined();
  expect(queue.finish(item, 3, "photos", "ready")).toBeUndefined();
  expect(queue.finish(item, 4, "r2", "ready")).toBeUndefined();
  expect(queue.finish(item, 3, "r2", "ready")?.files).toEqual([image, sound]);
  expect(queue.finish(item, 3, "r2", "ready")).toBeUndefined();
  expect(queue.get("r2", 3)).toBeUndefined();
});

test("navigation pauses selections until explicitly resumed in the original bucket", () => {
  const queue = new MediaSelectionQueue();
  queue.add(3, "r2", [image], true);
  const pending = queue.get("r2", 3)!;
  queue.pause();
  queue.add(3, "photos", [sound], false);
  expect(queue.finish(pending, 3, "r2", "ready")).toBeUndefined();
  const paused = queue.get("r2", 3)!;
  expect(paused.state).toBe("paused");
  expect(queue.finish(paused, 3, "r2", "ready")).toBeUndefined();
  expect(queue.retry(paused)).toBeTrue();
  expect(queue.retry(paused)).toBeFalse();
  const resumed = queue.get("r2", 3)!;
  expect(queue.finish(resumed, 3, "r2", "ready")?.separate).toBeTrue();
  expect(queue.get("photos", 3)?.files[0]).toBe(sound);
});

test("catalog failure retains files, and stale completions cannot override a new choice", () => {
  const queue = new MediaSelectionQueue();
  queue.add(3, "r2", [image], false);
  const first = queue.get("r2", 3)!;
  queue.finish(first, 3, "r2", "failed");
  const failed = queue.get("r2", 3)!;
  expect(failed.state).toBe("failed");
  expect(failed.files[0]).toBe(image);
  expect(queue.retry(failed)).toBeTrue();
  const second = queue.get("r2", 3)!;
  expect(queue.retry(second)).toBeFalse();
  queue.cancel(second);
  queue.add(3, "r2", [sound], true, true);
  const next = queue.get("r2", 3)!;
  expect(queue.retry(next)).toBeTrue();
  queue.cancel(first);
  expect(queue.finish(second, 3, "r2", "ready")).toBeUndefined();
  expect(queue.get("r2", 3)?.files[0]).toBe(sound);
});
