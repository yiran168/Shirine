/** Values shared by the post and album editors and their write endpoints. */
export const accessModes = ["public", "login_required", "points_required", "password"] as const;
export type ContentAccessMode = typeof accessModes[number];
export const accessPasswordLimit = 128;

export function isAccessMode(value: unknown): value is ContentAccessMode {
  return typeof value === "string" && accessModes.some(mode => mode === value);
}

export function hasAccessPassword(mode: string, extraPassword: boolean) {
  return mode === "password" || (extraPassword && (mode === "points_required" || mode === "login_required"));
}

export function validAccessPassword(value: unknown): value is string {
  return typeof value === "string" && value.trim().length <= accessPasswordLimit;
}

export function validPointCost(value: unknown): boolean {
  if (typeof value !== "number" && !(typeof value === "string" && /^\d+$/.test(value))) return false;
  return Number.isSafeInteger(Number(value)) && Number(value) >= 0;
}
