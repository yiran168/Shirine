<script lang="ts">
import AccentBar from "@components/atoms/display/AccentBar.svelte";
import PanelStack from "@components/atoms/display/PanelStack.svelte";
import SegmentedButton from "@components/atoms/selection/SegmentedButton.svelte";
import Slider from "@components/atoms/selection/Slider.svelte";
import Switch from "@components/atoms/selection/Switch.svelte";
import I18nKey from "@i18n/i18nKey";
import { i18n } from "@i18n/translation";
import { applyDataMode,dataMode,observeDataMode } from "@utils/data-saver";
import { cursorLabels } from "@i18n/cursor";
import { cursorSettings } from "@utils/cursor-settings.svelte";
import CursorEffects from "./CursorEffects.svelte";
import Icon from "@iconify/svelte";
import {
	defaultMode,
	flipToMode,
	getStoredMode,
	LAYOUT_MODE_CHANGE_EVENT,
	storeMode,
} from "@utils/layout-mode";
import {
	MC_SPECS,
	previewSchemes,
	type McSpec,
	type McStyle,
} from "@utils/mc-utils";
import {
	getDefaultHue,
	getDefaultWallpaperMode,
	getDefaultTextureOpacity,
	getDefaultTexturePreset,
	getHue,
	getMotionPreference,
	getStoredTextureOpacity,
	getStoredTexturePreset,
	getStoredWallpaperMode,
	setHue,
	setMotionPreference,
	setTextureOpacity,
	setTexturePreset,
	setWallpaperMode,
} from "@utils/setting-utils";
import { getDefaultSpec, getDefaultStyle, getSpec, getStyle, setSpec, setStyle } from "@utils/theme-utils";
import { onMount, untrack } from "svelte";
import type { resolveDisplaySettings } from "@/config/siteConfig";
import type { WallpaperMode } from "@/types/config";
import type { PostListMode } from "@/types/postListConfig";
import type { TexturePreset } from "@/types/textureConfig";

let { class: className = "", fixedColor = false, displayConfig }: {
	class?: string;
	fixedColor?: boolean;
	displayConfig: ReturnType<typeof resolveDisplaySettings>;
} = $props();
const cursor = cursorSettings("guest");
const cursorText = cursorLabels();

const defaultHue = getDefaultHue();
const defaultStyle = getDefaultStyle();
const defaultSpec = getDefaultSpec();
let hue = $state(getHue());
let style = $state<McStyle>(getStyle());
let spec = $state<McSpec>(getSpec());
let dark = $state(
	typeof document !== "undefined" &&
		document.documentElement.classList.contains("dark"),
);

let motionReduced = $state(getMotionPreference());
let network = $state(dataMode());

// 文章列表布局（list/grid）：初始值取访客偏好，变化时存储 + FLIP 重排
const defaultLayoutMode = defaultMode();
let postListMode = $state<PostListMode>(getStoredMode());
let lastAppliedMode = untrack(() => postListMode);
const defaultWallpaperMode = getDefaultWallpaperMode();
let wallpaperMode = $state<WallpaperMode>(getStoredWallpaperMode());

// 背景纹理预设与浓度
const defaultTexturePreset = getDefaultTexturePreset();
const defaultTextureOpacity = getDefaultTextureOpacity();
let texturePreset = $state<TexturePreset>(getStoredTexturePreset());
let textureOpacity = $state<number>(getStoredTextureOpacity());

const textureOptions: {
	value: TexturePreset;
	labelKey: I18nKey;
	icon: string;
}[] = [
	{
		value: "none",
		labelKey: I18nKey.texturePresetNone,
		icon: "material-symbols:block-rounded",
	},
	{
		value: "starlight",
		labelKey: I18nKey.texturePresetStarlight,
		icon: "material-symbols:auto-awesome-outline-rounded",
	},
	{
		value: "cyber-dots",
		labelKey: I18nKey.texturePresetCyberDots,
		icon: "material-symbols:grid-view-rounded",
	},
	{
		value: "topography",
		labelKey: I18nKey.texturePresetTopography,
		icon: "material-symbols:waves-rounded",
	},
	{
		value: "geometric",
		labelKey: I18nKey.texturePresetGeometric,
		icon: "material-symbols:category-outline-rounded",
	},
	{
		value: "sakura",
		labelKey: I18nKey.texturePresetSakura,
		icon: "material-symbols:local-florist-outline-rounded",
	},
	{
		value: "dot",
		labelKey: I18nKey.texturePresetDot,
		icon: "material-symbols:grain-rounded",
	},
	{
		value: "grid",
		labelKey: I18nKey.texturePresetGrid,
		icon: "material-symbols:grid-on-rounded",
	},
];

// Keep the active scheme immediate. Generate the nine previews only while visible.
let panelVisible = $state(false);
let previewHue = $state(0);
$effect(() => {
	if (!panelVisible) return;
	const next = hue;
	const frame = requestAnimationFrame(() => { previewHue = next; });
	return () => cancelAnimationFrame(frame);
});

onMount(() => {
	const trigger = document.getElementById("display-settings-switch");
	const panel = document.getElementById("display-setting");
	if (!trigger || !panel) return;
	const controller = new AbortController();
	const options = { signal: controller.signal };
	observeDataMode(controller.signal,mode=>network=mode);
	window.addEventListener("storage",e=>{if(!e.key || e.key==="mc-motion")motionReduced=getMotionPreference();},options);
	function setOpen(open: boolean) {
		if (open) previewHue = hue;
		panelVisible = open;
		trigger?.setAttribute("aria-expanded", String(open));
	}
	const close = () => setOpen(false);
	const outside = (event: Event) => {
		if (!panelVisible) return;
		const path = event.composedPath();
		if (!path.includes(trigger) && !path.includes(panel)) close();
	};
	const pending = trigger.getAttribute("aria-busy") === "true";
	trigger.dispatchEvent(new Event("display-settings:ready"));
	trigger.addEventListener("click", () => setOpen(!panelVisible), options);
	if (pending && trigger.getClientRects().length) setOpen(true);
	document.addEventListener("click", outside, options);
	document.addEventListener("focusin", outside, options);
	document.addEventListener("keydown", (event) => {
		if (!panelVisible || event.defaultPrevented || event.key !== "Escape") return;
		close();
		trigger.focus({ preventScroll: true });
	}, options);
	document.addEventListener("swup:visit:start", close, options);
	window.addEventListener("pagehide", close, options);
	const syncTheme = () => { dark = document.documentElement.classList.contains("dark"); };
	syncTheme();
	const observer = new MutationObserver(syncTheme);
	observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
	return () => {
		controller.abort();
		observer.disconnect();
		trigger.setAttribute("aria-expanded", "false");
	};
});

/** 完整重置：色相 / 配色风格 / Color Spec / 列表布局 / 背景纹理 全部还原为站点默认（点击即生效，无确认弹窗） */
function confirmReset() {
	hue = defaultHue;
	style = defaultStyle;
	spec = defaultSpec;
	postListMode = defaultLayoutMode;
	wallpaperMode = defaultWallpaperMode;
	texturePreset = defaultTexturePreset;
	textureOpacity = defaultTextureOpacity;
	cursor.set(null);
	network="auto";
	motionReduced=false;
}

/** 是否有可重置的偏离（控制 Reset 按钮可见性） */
const isDirty = $derived(
	hue !== defaultHue ||
		style !== defaultStyle ||
		spec !== defaultSpec ||
		postListMode !== defaultLayoutMode ||
		wallpaperMode !== defaultWallpaperMode ||
		texturePreset !== defaultTexturePreset ||
		textureOpacity !== defaultTextureOpacity || !cursor.following || network!=="auto" || motionReduced,
);

// Hydration must not pin today's defaults in local storage. Only a change
// made after opening the page should become a personal preference.
function onPreferenceChange<T>(read: () => T, apply: (value: T) => void) {
	let previous = untrack(read);
	$effect(() => {
		const next = read();
		if (next === previous) return;
		previous = next;
		apply(next);
	});
}

onPreferenceChange(() => hue, setHue);
onPreferenceChange(() => style, setStyle);
onPreferenceChange(() => spec, setSpec);
onPreferenceChange(() => motionReduced, setMotionPreference);
onPreferenceChange(() => wallpaperMode, setWallpaperMode);
onPreferenceChange(() => texturePreset, setTexturePreset);
onPreferenceChange(() => textureOpacity, setTextureOpacity);
$effect(() => {
	applyDataMode(network);
});
$effect(() => {
	if (postListMode === lastAppliedMode) return;
	lastAppliedMode = postListMode;
	storeMode(postListMode);
	// 全局广播：番剧页等其它消费方（.anime-list）跟随切换并各自 FLIP
	window.dispatchEvent(
		new CustomEvent(LAYOUT_MODE_CHANGE_EVENT, {
			detail: { layout: postListMode },
		}),
	);
	// 首页才有 #post-list；其它页面仅存储偏好 + 事件同步，下次进首页生效
	const container = document.getElementById("post-list");
	if (container) flipToMode(container, postListMode);
});

function styleKey(s: McStyle): I18nKey {
	switch (s) {
		case "tonalSpot":
			return I18nKey.styleTonalSpot;
		case "vibrant":
			return I18nKey.styleVibrant;
		case "content":
			return I18nKey.styleContent;
		case "expressive":
			return I18nKey.styleExpressive;
		case "rainbow":
			return I18nKey.styleRainbow;
		case "fruitSalad":
			return I18nKey.styleFruitSalad;
		case "monochrome":
			return I18nKey.styleMonochrome;
		case "neutral":
			return I18nKey.styleNeutral;
		case "fidelity":
			return I18nKey.styleFidelity;
	}
}

// One tab stop per group. The color and texture grids both have three columns.
function navigateSwatches(event: KeyboardEvent & { currentTarget: HTMLButtonElement }) {
	if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
	const button = event.currentTarget;
	const cells = button.parentElement?.querySelectorAll<HTMLButtonElement>('button[role="radio"]');
	if (!cells?.length) return;
	let next = Array.from(cells).indexOf(button);
	switch (event.key) {
		case "ArrowLeft": next--; break;
		case "ArrowRight": next++; break;
		case "ArrowUp":
			if (next < 3) next += Math.floor((cells.length - 1 - next) / 3) * 3;
			else next -= 3;
			break;
		case "ArrowDown": next = next + 3 < cells.length ? next + 3 : next % 3; break;
		case "Home": next = 0; break;
		case "End": next = cells.length - 1; break;
		default: return;
	}
	event.preventDefault();
	const target = cells[(next + cells.length) % cells.length];
	target.focus();
	target.click();
}

const stylePreviews = $derived(
	panelVisible && displayConfig.colorStyle && !fixedColor
		? previewSchemes(previewHue, dark, spec)
		: [],
);
</script>

<div id="display-setting" role="group" aria-labelledby="display-settings-switch" inert={!panelVisible}
    class:float-panel-closed={!panelVisible} class="float-panel absolute w-80 max-h-[calc(100dvh-6rem)] overflow-y-auto overflow-x-hidden overscroll-contain shadow-2xl {className}">
    <PanelStack>
        {#if fixedColor}
            <div class="flex justify-end px-4 pt-3">
                <button type="button" disabled={!isDirty} onclick={confirmReset}
                    class="float-control inline-flex items-center gap-2 rounded-lg px-3 min-h-10 text-sm disabled:opacity-50">
                    <Icon icon="fa6-solid:arrow-rotate-left" class="text-[0.875rem]"></Icon>
                    {i18n(I18nKey.reset)}
                </button>
            </div>
        {:else}
        <!-- 段一：主题配色（色相 + 风格九宫格 + Color Spec） -->
        <div class="p-4 flex flex-col gap-3">
            <div class="flex flex-row gap-2 items-center justify-between">
                <div class="flex gap-2 font-bold text-lg text-[var(--on-surface)] transition relative ml-3">
                    <AccentBar size="small" class="absolute -left-3 top-[0.33rem]" />
                    {i18n(I18nKey.themeColor)}
                    <button type="button" aria-label={i18n(I18nKey.reset)} disabled={!isDirty} class="float-control w-7 h-7 rounded-md active:scale-90 will-change-transform flex items-center justify-center"
                            class:opacity-0={!isDirty} class:pointer-events-none={!isDirty} onclick={confirmReset}>
                        <Icon icon="fa6-solid:arrow-rotate-left" class="text-[0.875rem]"></Icon>
                    </button>
                </div>
                <div class="flex gap-1 items-center">
                    <!-- 当前色相值展示（段内用低一级容器色保持对比） -->
                    <div title={i18n(I18nKey.themeColor)}
                         class="h-7 min-w-16 px-1 rounded-(--shape-corner-m) flex items-center justify-center
                                bg-(--surface-container) text-sm font-bold text-(--on-surface)">
                        {hue}
                    </div>
                    <!-- 当前主色实时预览 -->
                    <div class="h-7 w-7 rounded-full" title={i18n(I18nKey.themeColor)}
                         style="background: var(--mc-primary, var(--primary)); box-shadow: inset 0 0 0 1px var(--outline-variant)"></div>
                </div>
            </div>
            <Slider bind:value={hue} min={0} max={360} step={1} label={i18n(I18nKey.themeColor)} />

            {#if displayConfig.colorStyle}
                <div class="flex flex-col gap-2 pt-1">
                    <span class="text-sm font-bold text-[var(--on-surface-variant)] ml-1">{i18n(I18nKey.colorStyle)}</span>
                    <div class="grid grid-cols-3 gap-2" role="radiogroup" aria-label={i18n(I18nKey.colorStyle)}>
                        {#each stylePreviews as p (p.style)}
                            {@const label = i18n(styleKey(p.style))}
                            <button
                                type="button"
                                role="radio"
                                aria-checked={style === p.style}
                                tabindex={style === p.style ? 0 : -1}
                                onkeydown={navigateSwatches}
                                title={label}
                                aria-label={label}
                                class="m3-style-cell"
                                class:selected={style === p.style}
                                onclick={() => (style = p.style)}
                            >
                                <span class="m3-style-cell__dots">
                                    <span class="m3-style-cell__dot" style={`background: ${p.colors.primary ?? "#888"}`}></span>
                                    <span class="m3-style-cell__dot" style={`background: ${p.colors.secondary ?? "#888"}`}></span>
                                    <span class="m3-style-cell__dot" style={`background: ${p.colors.tertiary ?? "#888"}`}></span>
                                </span>
                                <span class="m3-style-cell__name">{label}</span>
                            </button>
                        {/each}
                    </div>
                </div>
            {/if}

            {#if displayConfig.colorSpec}
                <div class="flex flex-col gap-1.5 pt-1">
                    <span class="text-sm font-bold text-[var(--on-surface-variant)] ml-1">{i18n(I18nKey.colorSpec)}</span>
                    <SegmentedButton
                        options={MC_SPECS.map((s) => ({
                            value: s,
                            label: s === "2021" ? i18n(I18nKey.spec2021) : i18n(I18nKey.spec2025),
                        }))}
                        bind:value={spec}
                        label={i18n(I18nKey.colorSpec)}
                    />
                </div>
            {/if}
        </div>

        {/if}
        <div class="p-4">
            <CursorEffects scope="guest" value={cursor.current} labels={cursorText} support={cursor.support}
                following={cursor.following} onfollow={() => cursor.set(null)} onchange={cursor.set} />
        </div>
        <!-- 段二：界面布局（页面背景 + 列表布局 + 背景纹理） -->
        {#if displayConfig.wallpaperMode || displayConfig.layoutMode || displayConfig.texture}
            <div class="p-4 flex flex-col gap-3">
                {#if displayConfig.wallpaperMode}
                    <div class="wallpaper-options flex flex-col gap-1.5">
                        <span class="text-sm font-bold text-[var(--on-surface-variant)] ml-1">{i18n(I18nKey.wallpaperMode)}</span>
                        <SegmentedButton
                            options={[
                                { value: "none", label: i18n(I18nKey.wallpaperModeNone) },
                                { value: "banner", label: i18n(I18nKey.wallpaperModeBanner) },
                                { value: "full", label: i18n(I18nKey.wallpaperModeFull) },
                            ]}
                            bind:value={wallpaperMode}
                            label={i18n(I18nKey.wallpaperMode)}
                        />
                    </div>
                {/if}

                {#if displayConfig.layoutMode}
                    <div class="flex flex-col gap-1.5">
                        <span class="text-sm font-bold text-[var(--on-surface-variant)] ml-1">{i18n(I18nKey.layoutMode)}</span>
                        <SegmentedButton
                            options={[
                                { value: "list", label: i18n(I18nKey.layoutList) },
                                { value: "grid", label: i18n(I18nKey.layoutGrid) },
                            ]}
                            bind:value={postListMode}
                            label={i18n(I18nKey.layoutMode)}
                        />
                    </div>
                {/if}

                {#if displayConfig.texture}
                    <div class="flex flex-col gap-2 pt-1">
                        <span class="text-sm font-bold text-[var(--on-surface-variant)] ml-1">{i18n(I18nKey.texturePreset)}</span>
                        <div class="grid grid-cols-3 gap-2" role="radiogroup" aria-label={i18n(I18nKey.texturePreset)}>
                            {#each textureOptions as opt (opt.value)}
                                {@const label = i18n(opt.labelKey)}
                                <button
                                    type="button"
                                    role="radio"
                                    aria-checked={texturePreset === opt.value}
                                    tabindex={texturePreset === opt.value ? 0 : -1}
                                    onkeydown={navigateSwatches}
                                    title={label}
                                    aria-label={label}
                                    class="m3-style-cell"
                                    class:selected={texturePreset === opt.value}
                                    onclick={() => (texturePreset = opt.value)}
                                >
                                    <Icon icon={opt.icon} class="text-lg" />
                                    <span class="m3-style-cell__name">{label}</span>
                                </button>
                            {/each}
                        </div>
                        {#if texturePreset !== "none"}
                            <label class="flex items-center justify-between gap-3 text-xs">
                                {i18n(I18nKey.textureOpacity)}
                                <input type="range" min="0" max="1" step="0.01" bind:value={textureOpacity}
                                    class="min-w-0 flex-1 accent-primary" aria-valuetext={Math.round(textureOpacity * 100) + "%"} />
                                <span class="tabular-nums">{Math.round(textureOpacity * 100)}%</span>
                            </label>
                        {/if}
                    </div>
                {/if}
            </div>
        {/if}

        <!-- 段三：动效与体验 -->
        <div class="p-4 flex flex-col gap-2" data-network-preference>
            <span class="text-sm font-bold text-[var(--on-surface)]">{i18n(I18nKey.networkPreference)}</span>
            <SegmentedButton
                options={[
                    { value:"auto",label:i18n(I18nKey.networkAuto) },
                    { value:"save",label:i18n(I18nKey.networkSave) },
                    { value:"normal",label:i18n(I18nKey.networkFull) },
                ]}
                bind:value={network}
                label={i18n(I18nKey.networkPreference)}
            />
            <small class="text-xs text-[var(--on-surface-variant)]">{i18n(I18nKey.networkHint)}</small>
        </div>
        {#if displayConfig.reduceMotion}
            <div class="p-4 flex items-center justify-between">
                <div class="flex items-center gap-2">
                    <Icon icon="material-symbols:motion-photos-off" class="text-lg text-[var(--primary)]" />
                    <span class="text-sm font-bold text-[var(--on-surface)]">{i18n(I18nKey.reduceMotion)}</span>
                </div>
                <Switch bind:checked={motionReduced} label={i18n(I18nKey.reduceMotion)} icons />
            </div>
        {/if}
    </PanelStack>
</div>


<style lang="stylus">
    .wallpaper-options :global(.m3-segmented__segment)
        min-width: 0
        min-height: 2.75rem
        height: auto
        padding: 0.375rem 0.25rem
        overflow-wrap: anywhere

    .m3-style-cell
        display: flex
        min-width: 0
        min-height: 44px
        flex-direction: column
        align-items: center
        justify-content: center
        gap: 0.375rem
        padding: 0.5rem 0.25rem
        border: none
        border-radius: var(--shape-corner-s)
        background: transparent
        color: var(--on-surface-variant)
        font: var(--m3e-type-label-small)
        cursor: pointer
        user-select: none
        transition: background-color var(--m3e-duration-short) var(--m3e-easing-standard), color var(--m3e-duration-short) var(--m3e-easing-standard)
        &:hover
            background: unquote("color-mix(in oklab, var(--on-surface) 6%, transparent)")
        &.selected
            background: var(--secondary-container)
            color: var(--on-secondary-container)

        &__dots
            display: flex
            gap: 0.25rem

        &__dot
            width: 0.625rem
            height: 0.625rem
            border-radius: var(--shape-corner-full)
            box-shadow: unquote("inset 0 0 0 1px color-mix(in oklab, var(--on-surface) 20%, transparent)")

        &__name
            max-width: 100%
            line-height: 1.35
            white-space: normal
            text-wrap: balance
            overflow-wrap: anywhere

</style>
