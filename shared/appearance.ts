export const glassModes = ["none", "subtle", "vibrant", "crystal", "liquid"] as const;
export type GlassMode = (typeof glassModes)[number];
export const validGlass = (v: unknown): v is GlassMode => glassModes.some(mode => mode === v);
export const readGlass = (v: unknown): GlassMode => validGlass(v) ? v : "none";
