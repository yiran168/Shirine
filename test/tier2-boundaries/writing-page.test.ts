import { expect, test } from "bun:test";
import { readerEditPath, readerPath, writingPage, writingPath } from "../../client/src/utils/writing-page";
import { readingOffset, readingPoint } from "../../client/src/utils/writing-position";

test("writing routes round-trip only post/moment keys and language", () => {
  for (const kind of ["post","moment"] as const) {
    for (const id of [0, 1, 98765]) {
      const url = writingPath({kind, id}, "?next=/admin/&lang=zh_TW&token=private");
      expect(url).toBe(`/admin/write/${kind}/${id || "new"}/?lang=zh_TW`);
      const path = url.split("?")[0];
      expect(writingPage(path)).toEqual({ kind, id });
      expect(writingPage(path.slice(0, -1))).toEqual({ kind, id });
    }
  }
  expect(writingPath(null, "?next=javascript%3Aanything")).toBe("/admin/");
  expect(writingPath(null, "?lang=en%26next%3D1")).toBe("/admin/?lang=en%26next%3D1");
});

test("invalid writing targets never become a blank document or an unexpected record", () => {
  for (const path of ["/admin/", "/write/post/new", "/admin/write/page/new", "/admin/write/post/",
    ...["00","0","-1","3.6","35b","0007","9007199254740993","new/other","new//","%2F1"].map(key => "/admin/write/moment/" + key)]) {
    expect(writingPage(path)).toBeNull();
  }
});

test("reader edits only return to the published site route and preserve language and moment position", () => {
  expect(readerEditPath({kind:"post",id:19}, "zh_CN")).toBe("/admin/write/post/19/?lang=zh_CN#reader");
  expect(readerPath({kind:"post",id:19}, "a/新", "ja")).toBe("/posts/a/%E6%96%B0/?lang=ja");
  expect(readerPath({kind:"post",id:19}, "../admin", "en")).toBeNull();
  expect(readerPath({kind:"post",id:19}, "/\\host", "en")).toBeNull();
  expect(readerPath({kind:"post",id:0}, "foo", "")).toBeNull();
  expect(readerPath({kind:"moment",id:36}, "//example.org", "x&next=anything")).toBe("/moments/?lang=x%26next%3Danything#moment-36");
});

function layout(offsets: number[], height: number) {
  return { height, count: offsets.length, at: (i: number) => offsets[i] };
}
test("source, rich text and preview preserve the relative line within the same section", () => {
  const first = layout([120, 420, 1200, 7400], 9200);
  const second = layout([60, 850, 1520, 5000], 6000);
  for (const [from, to] of [[60,30], [120,60], [270,455], [420,850], [4300,3260], [8300,5500], [9200,6000]]) {
    const point = readingPoint(first, from);
    expect(readingOffset(second, point)).toBeCloseTo(to, 3);
    expect(readingOffset(first, readingPoint(second, to))).toBeCloseTo(from, 3);
  }
  expect(readingOffset(second, readingPoint(first, 419.6))).toBe(850);
});
test("unmatched headings, a title-free note and an empty sheet use bounded offsets", () => {
  const blank = layout([], 0);
  const noHeadings = layout([], 500);
  expect(readingOffset(blank, readingPoint(blank, 0))).toBe(0);
  expect(readingOffset(noHeadings, readingPoint(layout([0, 100], 200), 150))).toBe(375);
  expect(readingOffset(noHeadings, readingPoint(noHeadings, 501))).toBe(500);
  expect(readingOffset(noHeadings, readingPoint(noHeadings, -200))).toBe(0);
});
