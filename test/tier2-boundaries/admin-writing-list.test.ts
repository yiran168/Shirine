import { expect, test } from "bun:test";
import {
  filterWriting, initialWritingQuery, updateWritingRows, momentRows, postRows, taxonomyItems, writingLabels, type WritingQuery,
} from "../../client/src/utils/admin-writing-list";
import { siteDay } from "../../shared/writing-calendar";

const base = {
  id: 1, draft: false, pinned: false, category: " Gallery ", tags: ["one", "two", "two"],
  createdAt: "2026-09-19T12:00:00.000Z", updatedAt: "2026-09-20T12:00:00.000Z",
};
const post = { ...base, title: "A Rainy Day", slug: "daily-life", permissionType: "public" };
const moment = { ...base, content: "Walking", location: "Old Town", mood: "calm" };
const query: WritingQuery = { search: "", category: "", tag: "", status: "all", day: null, order: "" };

test("tag counts normalize legacy strings once and leave custom names selectable", () => {
  const rows = postRows([post, { ...post, id: 2, tags: " one，another , ", category: "" },
    { ...post, id: 3, tags: [], category: "Gallery" }])!;
  expect(writingLabels(rows, ["draft label", "two"])).toEqual({
    category: [{ name: "Gallery", count: 2 }],
    tag: [{name:"one", count:2}, {name:"two", count:1}, {name:"another", count:1}, {name:"draft label", count:0}],
    missing: { tag: 1, category: 1 },
  });
  expect(rows[0].tags).toEqual(["one", "two"]);
  expect(post.tags).toEqual(["one", "two", "two"]);
});

test("a real category called all or 未分类 is distinct from a missing category", () => {
  const rows = momentRows([moment, { ...moment, id: 2, category: "all", tags: ["无标签"] },
    { ...moment, id: 3, category: "未分类", tags: [] }, { ...moment, id: 4, category: "", tags: [] }])!;
  for (const [category, ids] of [["all", [2]], ["未分类", [3]], [false, [4]], ["Gallery", [1]]] as const) {
    expect(filterWriting(rows, { ...query, category }).map(item => item.id)).toEqual(ids);
  }
  expect(filterWriting(rows, { ...query, tag: false }).map(item => item.id)).toEqual([3, 4]);
  expect(filterWriting(rows, { ...query, tag: "无标签" }).map(item => item.id)).toEqual([2]);
});

test("post status, search, published calendar and comment order compose without mutating the list", () => {
  const items = postRows([post, { ...post, id: 2, pinned: true, commentCount: 6, requiresPassword: true },
    { ...post, id: 3, permissionType: "points_required", draft: true },
    { ...post, id: 4, createdAt: post.updatedAt, unpublishedChanges: true }])!;
  const ids = (overrides: Partial<WritingQuery>) =>
    filterWriting(items, { ...query, ...overrides }).map(item => item.id);
  expect(ids({ status: "restricted" })).toEqual([2, 3]);
  expect(ids({ status: "changed" })).toEqual([4]);
  expect(ids({ status: "published", order: "comments", search: " RAINY " })).toEqual([2, 4, 1]);
  expect(ids({ status: "pinned", tag: "one", category: "Gallery", search: "LIFE" })).toEqual([2]);
  expect(ids({ day: { day: siteDay(Date.parse(post.updatedAt)), measure: "published" } })).toEqual([4]);
  expect(ids({ day: { day: siteDay(Date.parse(post.updatedAt)), measure: "updated" } })).toEqual([1, 2]);
  expect(items.map(item => item.id)).toEqual([1, 2, 3, 4]);
});

test("legacy moment photos, tags and titles survive search and bulk preview", () => {
  const rows = momentRows([{ ...moment, tags: " Tag A，Tag B ", photos: [
    "/first.webp", { url: "/next.webp", alt: "next" }, { src: "/last.webp" },
  ] }, { ...moment, id: 2, content: "![alt](/api/blob/private.webp)", draft: 1 }])!;
  expect(rows[0].images).toEqual([{src:"/first.webp", alt:""}, {src:"/next.webp", alt:"next"}, {src:"/last.webp", alt:""}]);
  for (const search of ["tag b", "Town", "CALM", "Walking"]) {
    expect(filterWriting(rows, { ...query, status: "published", search })).toEqual([rows[0]]);
  }
  const preview = taxonomyItems(rows);
  expect(preview.map(row => row.title)).toEqual(["Walking", "#2"]);
  expect(preview[1].draft).toBe(true);
  expect(JSON.stringify(preview)).not.toContain("/api/blob/");
});

test("extra wire fields cannot change the type of a row or leak into a taxonomy preview", () => {
  const rows = momentRows([{ ...moment, title: "legacy", slug: "legacy", kind: "post",
    permissionType: "points_required", unpublishedChanges: true }])!;
  expect(filterWriting(rows, { ...query, search: "Walking" })).toHaveLength(1);
  expect(filterWriting(rows, { ...query, status: "restricted" })).toHaveLength(0);
  expect(filterWriting(rows, { ...query, status: "changed" })).toHaveLength(0);
  const posts = postRows([{ ...post, content: "private", image: "/private.jpg", kind: "moment" }])!;
  const preview = taxonomyItems([...rows, ...posts]);
  expect(preview.map(row => row.title)).toEqual(["Walking", post.title]);
  for (const row of preview) {
    expect(Object.keys(row).sort()).toEqual(["category", "draft", "id", "tags", "title"]);
  }
});

test("invalid records cannot produce a blank editor, a phantom filter or a partial batch", () => {
  expect(momentRows([moment, { ...moment, id: 2, content: null }])).toBeNull();
  expect(momentRows([{ ...moment, images: [{}] }])).toBeNull();
  expect(postRows([{ ...post, category: [] }])).toBeNull();
  expect(postRows([{ ...post, permissionType: "unknown" }])).toBeNull();
  expect(postRows([post, { ...post, id: 2, title: null }])).toBeNull();
  expect(postRows([])).toEqual([]);
});

test("returning from an edit preserves unrelated rows and restores the pinned order before filtering", () => {
  const rows = postRows([{ ...post, id: 3 }, { ...post, id: 2 }, post])!;
  const changed = { ...rows[1], pinned: true, title: "Update", category: "" };
  const result = updateWritingRows(rows, [changed], 2);
  expect(result.map(item => item.id)).toEqual([2, 3, 1]);
  expect(rows.map(item => item.id)).toEqual([3, 2, 1]);
  expect(result[1]).toBe(rows[0]);
  expect(filterWriting(result, { ...initialWritingQuery(), category: false })).toEqual([changed]);
  const appended = updateWritingRows(result, [{ ...changed, pinned: false, id: 4 }], 4);
  expect(appended.map(item => item.id)).toEqual([2, 4, 3, 1]);
  expect(updateWritingRows(appended, [], 2).map(item => item.id)).toEqual([4, 3, 1]);
});
