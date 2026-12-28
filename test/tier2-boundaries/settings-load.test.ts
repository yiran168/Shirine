import { expect, test } from "bun:test";
import { createSettingsReader } from "../../client/src/utils/settings-load";
import { createTestEnv } from "../helpers/test-env";

const site = { site: { title: "First" }, profile: {}, announcement: {}, music: {} };
const system = { checkinMode: "fixed", registrationEnabled: false, turnstileEnable: false };
const ok = (data: unknown) => ({ success: true, data });
const response = async () => ok(system);

test("the settings editor waits for both live API shapes and retains false switches", async () => {
  const env = createTestEnv();
  const admin = await env.createSuperadmin();
  const headers = { Authorization: "Bearer " + admin.token, "Content-Type": "application/json" };
  const saved = await env.requestJson("/api/config/system", {
    method: "PUT", headers, body: JSON.stringify({ registrationEnabled: false }),
  });
  expect(saved.status).toBe(200);
  const read = async (path: string) => (await env.requestJson("/api/config/" + path, { headers })).data;
  const reader = createSettingsReader({ site: () => read("site?view=settings"), system: () => read("system/admin") });
  const commits: unknown[] = [];
  await reader.read(value => commits.push(value));
  expect(commits).toHaveLength(1);
  expect(commits[0]).toMatchObject({
    site: { site: { title: expect.any(String) }, profile: {}, music: {}, announcement: {} },
    system: { registrationEnabled: false, turnstileEnable: false },
  });
});

test("either request can finish first, neither can open the settings form alone", async () => {
  for (const siteFirst of [true, false]) {
    const slow = Promise.withResolvers<ReturnType<typeof ok>>();
    const commits: unknown[] = [];
    const reader = createSettingsReader({
      site: async () => siteFirst ? ok(site) : slow.promise,
      system: async () => siteFirst ? slow.promise : ok(system),
    });
    const request = reader.read(value => commits.push(value));
    await Promise.resolve();
    expect(commits).toHaveLength(0);
    slow.resolve(ok(siteFirst ? system : site));
    await request;
    expect(commits).toEqual([{ site, system }]);
  }
});

test("partial or failed settings never become writable defaults and a retry can succeed", async () => {
  for (const [first, second] of [
    [ok({ ...site, profile: [] }), ok(system)],
    [ok({ ...site, music: undefined }), ok(system)],
    [ok({ ...site, site: null }), ok(system)],
    [ok({ ...site, announcement: false }), ok(system)],
    [ok(site), ok({})], [ok(site), ok({ ...system, registrationEnabled: "false" })],
    [ok(site), ok({ ...system, turnstileEnable: 0 })],
    [ok(site), { success: false, data: system }], [{ success: false, data: site }, ok(system)],
  ]) {
    let retry = false;
    const commits: unknown[] = [];
    const reader = createSettingsReader({
      site: async () => retry ? ok(site) : first,
      system: async () => retry ? ok(system) : second,
    });
    await reader.read(value => commits.push(value));
    expect(commits).toEqual([null]);
    retry = true;
    await reader.read(value => commits.push(value));
    expect(commits).toEqual([null, { site, system }]);
  }
});

test("a later visit or cancellation prevents a late response from replacing edits", async () => {
  for (const leave of [true, false]) {
    const slow = Promise.withResolvers<ReturnType<typeof ok>>();
    let old: AbortSignal | undefined;
    const commits: unknown[] = [];
    const reader = createSettingsReader({
      site: async signal => {
        if (old) return ok(site);
        old = signal;
        return slow.promise;
      },
      system: response,
    });
    const first = reader.read(value => commits.push(value));
    if (leave) reader.cancel();
    else await reader.read(value => commits.push(value));
    expect(old?.aborted).toBe(true);
    await first;
    slow.resolve(ok({ ...site, site: { title: "Old" } }));
    await Promise.resolve();
    expect(commits).toEqual(leave ? [] : [{ site, system }]);
  }
});

test("a failed request cancels its sibling and an unresponsive provider times out", async () => {
  for (const networkFailure of [false, true]) {
    const commits: unknown[] = [];
    const slow = Promise.withResolvers<ReturnType<typeof ok>>();
    let observed: AbortSignal | undefined;
    const reader = createSettingsReader({
      site: async signal => { observed = signal; return slow.promise; },
      system: async () => {
        if (networkFailure) throw new Error("Connection lost");
        return ok(system);
      },
    }, networkFailure ? 30_000 : 15);
    await reader.read(value => commits.push(value));
    expect(observed?.aborted).toBe(true);
    slow.resolve(ok(site));
    await Promise.resolve();
    expect(commits).toEqual([null]);
  }
});
