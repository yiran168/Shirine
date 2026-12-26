import { expect, test } from "bun:test";
import { createRecordReader, isRecordTab, type AdminRecords } from "../../client/src/utils/admin-records";
import { createLatestRead } from "../../client/src/utils/latest-read";
import { emptyLegal } from "../../shared/legal-pages";

const ok = (data: unknown) => ({ success: true, data });
const empty = async () => ok([]);
const sources = { albums: empty, pages: empty, friends: empty, site: empty, users: empty };
const account = { id: 3, username: "reader", role: "user", status: "active" };
const album = { id: 1, title: "Summer", permissionType: "points_required" };
const friend = { id: 2, name: "Rain", url: "https://example.org", accepted: 0 };
const page = { id: 9, title: "Terms", slug: "terms", content: "Terms of use", draft: false };
function track() {
  const values: (AdminRecords | null)[] = [];
  return { values, commit: (data: AdminRecords | null) => { values.push(data); } };
}

test("record navigation has exactly four data owners", () => {
  const names = ["albums", "pages", "friends", "users", "settings", "toString", "posts", "media", "moments", "comments"];
  expect(names.filter(isRecordTab)).toEqual(names.slice(0, 4));
});

test("switching out and back ignores a stale list even if the transport completes late", async () => {
  const delayed = Promise.withResolvers<ReturnType<typeof ok>>();
  const signals: AbortSignal[] = [];
  const reader = createRecordReader({
    ...sources,
    albums: async signal => {
      signals.push(signal);
      return signals.length === 1 ? delayed.promise : ok([album]);
    },
  });
  const { values, commit } = track();
  const original = reader.read("albums", commit);
  const other = reader.read("pages", commit);
  await reader.read("albums", commit);
  expect(signals.map(s => s.aborted)).toEqual([true, false]);
  delayed.resolve(ok([{ ...album, title: "stale" }]));
  await Promise.all([original, other]);
  expect(values).toEqual([{ tab: "albums", rows: [album] }]);
});

test("an active timeout clears a spinner once, but leaving a tab never commits an error", async () => {
  const reader = createLatestRead();
  const values: (string | null)[] = [];
  const late = Promise.withResolvers<string>();
  const commit = (value: string | null) => values.push(value);
  await reader.read<string>(async c => { c.abort(); return late.promise; }, commit);
  expect(values).toEqual([null]);
  const request = reader.read(() => late.promise, commit);
  reader.cancel();
  await request;
  late.resolve("late");
  await reader.read<string>(async () => { throw new Error("offline"); }, commit);
  await reader.read(async () => "recovered", commit);
  expect(values).toEqual([null, null, "recovered"]);
});

test("a synchronous abort listener can start a newer request without losing ownership", async () => {
  const reader = createLatestRead();
  const values: (number | null)[] = [];
  const commit = (value: number | null) => values.push(value);
  let nested: Promise<void> | undefined;
  const first = reader.read(async ({ signal }) => {
    signal.addEventListener("abort", () => { nested = reader.read(async () => 3, commit); });
    return 1;
  }, commit);
  await reader.read(async () => 2, commit);
  await Promise.all([first, nested]);
  expect(values).toEqual([3]);
});

test("member pagination follows the new last page without losing the submitted search", async () => {
  const queries: unknown[] = [];
  const reader = createRecordReader({
    ...sources,
    users: async query => {
      queries.push(query);
      return { ...ok(query.page === 1 ? [account] : []), pagination: { page: query.page, totalPages: 1 } };
    },
  });
  const { values, commit } = track();
  await reader.read("users", commit, 2, "reader");
  expect(queries).toEqual([2, 1].map(page => ({ page, pageSize: 30, search: "reader" })));
  expect(values).toEqual([{ tab: "users", rows: [account], page: 1, pages: 1, search: "reader" }]);
});

test("a slow search cannot start a second page or overwrite a cleared query", async () => {
  const delayed = Promise.withResolvers<void>();
  const queries: string[] = [];
  const reader = createRecordReader({
    ...sources,
    users: async ({ search }) => {
      queries.push(search);
      if (search) await delayed.promise;
      return { ...ok([]), pagination: { totalPages: 0 } };
    },
  });
  const { values, commit } = track();
  const old = reader.read("users", commit, 3, "previous");
  await reader.read("users", commit);
  delayed.resolve();
  await old;
  expect(queries).toEqual(["previous", ""]);
  expect(values).toEqual([{ tab: "users", rows: [], page: 1, pages: 1, search: "" }]);
});

test("damaged rows, repeated keys, wrong user pages and invalid policies fail closed", async () => {
  const { values, commit } = track();
  for (const data of [null, {}, [null], [album, album], [{ ...album, id: 0 }], [account], [{ ...album, permissionType: "??" }]]) {
    await createRecordReader({ ...sources, albums: async () => ok(data) }).read("albums", commit);
  }
  for (const pagination of [{ totalPages: -1 }, { totalPages: 1.5 }, { page: 2 }]) {
    await createRecordReader({ ...sources, users: async () => ({ ...ok([account]), pagination }) }).read("users", commit);
  }
  for (const extra of [{ legal: {} }, { linkedPages: [0] }, { linkedPages: "9" }]) {
    await createRecordReader({ ...sources, pages: async () => ({ ...ok([page]), ...extra }) }).read("pages", commit);
  }
  expect(values).toEqual(Array(13).fill(null));
});

test("pages retain legal selections and support an editor without configuration access", async () => {
  const legal = emptyLegal();
  legal.pages.default.terms = 9;
  const { values, commit } = track();
  for (const policies of [legal, undefined]) {
    const reader = createRecordReader({
      ...sources, pages: async () => ({ ...ok([page]), linkedPages: [9], legal: policies }),
    });
    await reader.read("pages", commit);
  }
  expect(values).toEqual([legal, null].map(policies => ({ tab: "pages", policies, rows: [page], linked: [9] })));
});

test("failed or malformed site settings never become an editable set of defaults", async () => {
  const { values, commit } = track();
  for (const site of [
    async () => { throw new Error("timeout"); },
    async () => ({ success: false }), async () => ok({}),
    async () => ok({ friendApplyInfo: [] }), async () => ok({ friendApplyInfo: { url: 1 } }),
    async () => ok({ friendApplyInfo: { name: "Custom", extra: "ignored" } }),
  ]) {
    await createRecordReader({ ...sources, friends: async () => ok([friend]), site }).read("friends", commit);
  }
  expect(values).toEqual([null, null, null, null, null, { name: "Custom" }].map(info => ({
    tab: "friends", rows: [friend], info,
  })));
});
