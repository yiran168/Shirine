import { expect, test } from "bun:test";
import { createProtectedHistory } from "../../client/src/utils/protected-history";

const persisted = { persisted: true } as PageTransitionEvent;
const initial = { persisted: false } as PageTransitionEvent;
const admin = { id: 2, role: "admin", workspaceAccess: "edit" };

function fixture(content: string | null, verify = async (): Promise<typeof admin | null> => admin) {
  const state = { display: "grid", priority: "", reloads: 0, checks: 0, viewer: { ...admin } };
  const style = {
    getPropertyValue: () => state.display,
    getPropertyPriority: () => state.priority,
    setProperty: (_: string, value: string, priority: string) => Object.assign(state, { display: value, priority }),
  };
  const doc = {
    documentElement: { style },
    querySelector: () => content ? { getAttribute: () => content } : null,
  } as unknown as Document;
  const history = createProtectedHistory(doc, () => state.viewer, async () => {
    state.checks++;
    return verify();
  }, () => { state.reloads++; });
  return { state, ...history };
}

test("ordinary pages and initial loads do not trigger a second session request", async () => {
  for (const [marker, event] of [[null, persisted], ["admin", initial], ["true", initial]] as const) {
    const f = fixture(marker);
    f.hide(event);
    await f.restore(event);
    expect(f.state).toMatchObject({ display: "grid", checks: 0, reloads: 0 });
  }
});

test("restoring a post or gallery never reuses cached grants, even for the same account", async () => {
  const f = fixture("true");
  f.hide(persisted);
  expect(f.state).toMatchObject({ display: "none", priority: "important" });
  await f.restore(persisted);
  expect(f.state).toMatchObject({ display: "none", checks: 0, reloads: 1 });
});

test("only the same verified admin can recover an unsaved cached editor", async () => {
  const same = fixture("admin");
  same.hide(persisted);
  const restoring = same.restore(persisted);
  expect(same.state.display).toBe("none");
  await restoring;
  expect(same.state).toMatchObject({ display: "grid", priority: "", reloads: 0, checks: 1 });
  for (const check of [
    async () => null,
    async () => ({ ...admin, id: 3 }),
    async () => ({ ...admin, workspaceAccess: "read" }),
    async () => ({ ...admin, role: "user" }),
    async () => { throw new Error("timeout"); },
  ]) {
    const changed = fixture("admin", check);
    await changed.restore(persisted);
    expect(changed.state).toMatchObject({ display: "none", reloads: 1, checks: 1 });
  }
});

test("a late session response cannot reveal the editor after a logout or second navigation", async () => {
  for (const action of ["logout", "navigate", "change-user"]) {
    const f = fixture("admin");
    const pending = f.restore(persisted);
    if (action === "logout") f.reauthorize();
    if (action === "navigate") f.hide(persisted);
    if (action === "change-user") f.state.viewer.id++;
    await pending;
    expect(f.state.display).toBe("none");
    expect(f.state.reloads).toBe(action === "navigate" ? 0 : 1);
  }
});
