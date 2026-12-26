<script lang="ts">
import Icon from "@iconify/svelte";
import { highlighted } from "@utils/search-results";
import { fitSearchViewport } from "@utils/search-viewport";

/**
 * M3E 博客原子 — SearchPanel 搜索结果面板。
 * 结果标题和摘要只作为文本渲染。
 * placeholder 传入时渲染面板内胶囊搜索输入（移动端，hideInputOnDesktop 时 lg+ 隐藏）。
 * 调用方控制开合和定位。淡出期间立即停止接受点击和键盘焦点。
 */
export interface SearchResultItem {
	url: string;
	title: string;
	excerpt: string;
}

let {
	results = [],
	allUrl = "",
	allLabel = "",
	status = "",
	pending = false,
	query = $bindable(""),
	placeholder = "",
	hideInputOnDesktop = false,
	open = true,
	id = "",
	class: className = "",
}: {
	results?: SearchResultItem[];
	allUrl?: string;
	allLabel?: string;
	status?: string;
	pending?: boolean;
	query?: string;
	placeholder?: string;
	hideInputOnDesktop?: boolean;
	open?: boolean;
	id?: string;
	class?: string;
} = $props();

let panel: HTMLDivElement;
$effect(() => {
	if (open) return fitSearchViewport(panel);
});
</script>

{#snippet matched(text: string)}
	{#each highlighted(text, query) as segment, i}{#if i % 2}<mark>{segment}</mark>{:else}{segment}{/if}{/each}
{/snippet}

<div bind:this={panel} class="m3-blog-searchpanel {className}" {id} class:float-panel-closed={!open} inert={!open}>
	{#if placeholder}
		<!-- Use the launcher's lg breakpoint so a custom browser font size
		     can never hide both inputs or show both at once. -->
		<div class="m3-blog-searchpanel__input {hideInputOnDesktop ? 'lg:!hidden' : ''}">
			<Icon icon="material-symbols:search" />
			<input type="search" bind:value={query} {placeholder} aria-label={placeholder} />
		</div>
	{/if}
	{#if status || results.length}
		<div class="m3-blog-searchpanel__results">
			{#if status}
				<span class="m3-blog-searchpanel__status p-3 text-sm" role="status">
					{#if pending}<span class="m3-blog-searchpanel__wait" aria-hidden="true"></span>{/if}
					{status}
				</span>
			{/if}
			{#each results as item, i (item.url)}
				<a class="m3-blog-searchpanel__item" href={item.url} style:--result-delay={`${Math.min(i, 3) * 16}ms`}>
					<span class="m3-blog-searchpanel__title">
						<span>{@render matched(item.title)}</span>
						<Icon icon="fa6-solid:chevron-right" />
					</span>
					{#if item.excerpt}<span class="m3-blog-searchpanel__excerpt">{@render matched(item.excerpt)}</span>{/if}
				</a>
			{/each}
			{#if allUrl}
				<a href={allUrl} class="m3-blog-searchpanel__item m3-state-layer" data-search-all>{allLabel}</a>
			{/if}
		</div>
	{/if}
</div>

<style lang="stylus">
.m3-blog-searchpanel
	display: flex
	flex-direction: column
	/* Match the right inset on small screens, including landscape. */
	width: unquote("min(30rem, calc(100vw - 2rem))")
	min-width: 0
	box-sizing: border-box
	padding: 0.625rem
	border-radius: var(--shape-corner-l)
	background: var(--surface-container-high)
	color: var(--on-surface)
	box-shadow: var(--m3e-elevation-4)
	border: 1px solid unquote("color-mix(in srgb, var(--outline-variant) 40%, transparent)")
	backdrop-filter: blur(24px)
	--search-pan: var(--search-view-top, 0px)
	--search-inset: unquote("max(5rem, calc(var(--search-pan) + .5rem))")
	top: var(--search-inset)
	max-height: unquote("min(36rem, calc(var(--search-view-height, 100dvh) + var(--search-pan) - var(--search-inset) - 1rem))")
	overflow: hidden
	z-index: 100

	/* Keep the query visible when scrolling or focusing the last match. */
	&__results
		min-height: 0
		overflow: hidden auto
		overscroll-behavior: contain
		padding: 5px
		margin: 0 -5px -5px
		scroll-padding-block: 5px

	/* 面板内搜索条（M3 胶囊填充式） */
	&__input
		display: flex
		align-items: center
		gap: 0.5rem
		flex: 0 0 unquote("max(2.75rem, 44px)")
		padding: 0 0.875rem
		border-radius: var(--shape-corner-full)
		background: var(--surface-container-highest)
		&:focus-within
			outline: 2px solid var(--primary)
			outline-offset: -2px
		> :global(svg)
			width: 1.25rem
			height: 1.25rem
			color: var(--on-surface-variant)
		> input
			flex: 1
			min-width: 0
			height: 100%
			border: none
			background: transparent
			color: var(--on-surface)
			font: var(--m3e-type-body-large)
			font-size: unquote("max(1rem, 16px)")
			outline: none
			box-shadow: none
			caret-color: var(--primary)
			&::placeholder
				color: var(--on-surface-variant)

	/* 结果项 */
	&__item
		display: flex
		flex-direction: column
		justify-content: center
		min-height: 44px
		padding: 0.5rem 0.75rem
		border-radius: var(--shape-corner-l)
		text-decoration: none
		min-width: 0
		transition: background-color var(--m3e-duration-short) var(--m3e-easing-standard)
		&:focus-visible
			outline-offset: -2px
		&:hover, &:focus-visible
			background: unquote("color-mix(in oklab, var(--on-surface) 6%, transparent)")
	&__item + &__item
		margin-top: 0.125rem

	&__title
		display: inline-flex
		align-self: flex-start
		align-items: center
		gap: 0.375rem
		font: var(--m3e-type-body-large)
		font-weight: 700
		color: var(--on-surface)
		max-width: 100%
		transition: color var(--m3e-duration-short) var(--m3e-easing-standard)
		> span
			min-width: 0
			overflow-wrap: anywhere
		.m3-blog-searchpanel__item:hover &, .m3-blog-searchpanel__item:focus-visible &
			color: var(--primary)
		> :global(svg)
			width: 0.75rem
			height: 0.75rem
			flex: 0 0 auto
			color: var(--primary)
			transition: transform 175ms var(--control-out)

	&__excerpt
		display: block
		margin-top: 0.125rem
		max-width: 100%
		overflow-wrap: anywhere
		font: var(--m3e-type-body-small)
		color: var(--on-surface-variant)
</style>
