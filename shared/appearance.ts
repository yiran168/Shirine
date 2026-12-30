export const glassModes = ["none", "subtle", "vibrant", "crystal", "liquid"] as const;
export type GlassMode = (typeof glassModes)[number];
export const validGlass = (v: unknown): v is GlassMode => glassModes.some(mode => mode === v);
export const readGlass = (v: unknown): GlassMode => validGlass(v) ? v : "none";

// Shared by the settings form, the server-rendered document and the palette.
export const wallpaperModes = ["none", "banner", "full"] as const;
export type WallpaperMode = (typeof wallpaperModes)[number];
export const validWallpaper = (v: unknown): v is WallpaperMode => wallpaperModes.some(mode => mode === v);
export const texturePresets = [
  "none", "starlight", "cyber-dots", "topography", "geometric", "sakura", "dot", "grid",
] as const;
export type TexturePreset = (typeof texturePresets)[number];
export const validTexture = (v: unknown): v is TexturePreset => texturePresets.some(preset => preset === v);
