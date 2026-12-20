export type WorkspaceAccess = "read" | "edit" | "manage";
export type WorkspaceUser = { role: string; workspaceAccess?: string | null };

export function validWorkspaceAccess(level: unknown): level is WorkspaceAccess {
  return level === "read" || level === "edit" || level === "manage";
}

// Old administrators receive the explicit 'manage' default during migration.
// A missing or unknown level must never promote a restricted session.
export function workspaceAccess(user?: WorkspaceUser | null): WorkspaceAccess | null {
  if (user?.role === "superadmin") return "manage";
  if (user?.role !== "admin") return null;
  return validWorkspaceAccess(user.workspaceAccess) ? user.workspaceAccess : "read";
}

export function canManage(user?: WorkspaceUser | null): boolean {
  return workspaceAccess(user) === "manage";
}

export function canEdit(user?: WorkspaceUser | null): boolean {
  const access = workspaceAccess(user);
  return access === "manage" || access === "edit";
}
