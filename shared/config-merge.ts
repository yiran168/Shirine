// Preserve explicit empty arrays and false values. JSON keys cannot affect inherited properties.
export function deepMerge<T extends Record<string, any>>(target: T, source: any): T {
  if (source === undefined || source === null) return target;
  if (Array.isArray(source)) return source as unknown as T;
  if (Array.isArray(target)) return (Array.isArray(source) ? source : target) as unknown as T;
  if (typeof source !== "object" || typeof target !== "object") return source;
  const result = { ...target };
  for (const key of Object.keys(source)) {
    if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
    const sVal = source[key];
    const tVal = (target as any)[key];
    if (
      sVal &&
      typeof sVal === "object" &&
      !Array.isArray(sVal) &&
      tVal &&
      typeof tVal === "object" &&
      !Array.isArray(tVal)
    ) {
      (result as any)[key] = deepMerge(tVal, sVal);
    } else if (sVal !== undefined) {
      (result as any)[key] = sVal;
    }
  }
  return result;
}
