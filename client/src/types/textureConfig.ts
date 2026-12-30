import type { TexturePreset } from "../../../shared/appearance";
export type { TexturePreset };

/** 纹理配置契约 */
export interface TextureConfig {
	/** 是否启用纹理系统 */
	enable?: boolean;
	/** 默认生效的纹理预设 */
	defaultPreset?: TexturePreset;
	/** 默认纹理不透明度 (0.05 ~ 0.25, 默认 0.12) */
	defaultOpacity?: number;
	/** 是否允许背景微动效 (在开启 reduced-motion 时强制静止) */
	allowMotion?: boolean;
}

/** 规范化解析后的纹理配置选项 */
export interface ResolvedTextureOptions {
	enable: boolean;
	defaultPreset: TexturePreset;
	defaultOpacity: number;
	allowMotion: boolean;
}
