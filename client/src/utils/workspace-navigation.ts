import { canManage, type WorkspaceUser } from "../../../shared/workspace-access";

type Viewer = WorkspaceUser & { id: number };
type Session = { success: boolean; user?: Viewer; httpStatus?: number };
export type SwitchResult = "ready" | "changed" | "offline" | "asset" | "cancelled";

export function isWorkbench(path: string) {
  return /^\/admin\/ai\/?$/.test(path);
}

// Preserve normal browser behavior for copied URLs, new tabs, downloads,
// settings fragments and all editor links. Only two internal links opt in.
export function workspaceLink(event: MouseEvent, from: URL): URL | null {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey ||
      event.shiftKey || event.altKey || !(event.currentTarget instanceof HTMLAnchorElement)) return null;
  const link = event.currentTarget;
  if (link.hasAttribute("download") || (link.target && link.target !== "_self")) return null;
  const next = new URL(link.href);
  if (from.origin !== next.origin || next.hash || !/^\/admin(?:\/ai)?\/?$/.test(next.pathname)) return null;
  return isWorkbench(from.pathname) !== isWorkbench(next.pathname) ? next : null;
}

// The workbench and dashboard are independent modules, sharing only the
// authenticated shell. Never authorize a switch with the initial read or
// download the next module after a stale, failed or downgraded session.
export function createWorkspaceSwitch(
  verify: (signal: AbortSignal) => Promise<Session>,
  load: (ai: boolean) => Promise<unknown>,
) {
  let current: AbortController | undefined;
  const cancel = () => {
    current?.abort();
    current = undefined;
  };
  async function open(viewer: Viewer, ai: boolean): Promise<SwitchResult> {
    cancel();
    if (!canManage(viewer)) return "changed";
    const { id, role, workspaceAccess } = viewer;
    const controller = current = new AbortController();
    const { signal } = controller;
    let step: SwitchResult = "offline";
    try {
      const session = await verify(signal);
      if (signal.aborted) return "cancelled";
      if (!session.success) return [401,403].includes(session.httpStatus || 0) ? "changed" : "offline";
      const next = session.user;
      if (next?.id !== id || next.role !== role || next.workspaceAccess !== workspaceAccess || !canManage(next)) return "changed";
      step = "asset";
      await load(ai);
      return signal.aborted ? "cancelled" : "ready";
    } catch {
      return signal.aborted ? "cancelled" : step;
    } finally {
      if (current === controller) current = undefined;
    }
  }
  return { open, cancel };
}
