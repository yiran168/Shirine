<script lang="ts">
/**
 * 动态卡片（分子）：单条动态的展示单元。
 * <article> 语义（非整卡链接）；头像/作者名链到作者页；
 * 正文为构建期渲染的 HTML（复用全局 .custom-md 排版）；
 * 图片交给 MomentGallery（网格 + 内联查看器两段式，灯箱走 Fancybox）。
 */
import Avatar from "@components/atoms/display/Avatar.svelte";
import Icon from "@components/atoms/display/Icon.svelte";
import { loadContentIcons, missingPageIcon } from "@utils/page-icons";
import SaveReading from "@components/molecules/SaveReading.svelte";
import WriterLink from "@components/molecules/WriterLink.svelte";
import { momentGroups } from "../../../../shared/moment-video";
import MomentVideo from "@components/molecules/MomentVideo.svelte";
import MomentGallery from "@components/molecules/MomentGallery.svelte";
import I18nKey from "@i18n/i18nKey";
import { i18n } from "@i18n/translation";
import type { MomentItem } from "@utils/content-utils";
import { formatDateToYYYYMMDDHHmm } from "@utils/date-utils";
import { reveal } from "@utils/motion";
import { enhancePreview } from "@utils/formula-runtime";
import { tick, type Snippet } from "svelte";
import { momentLink } from "@utils/moment-link";
import { showSnackbar } from "@utils/snackbar";

function enhanceContent(node: HTMLElement, _html: string) {
	const update = () => { void tick().then(() => enhancePreview(node)); };
	update();
	return { update };
}

export type MomentAuthor = {
	name: string;
	avatar: string;
	avatarSrcset?: string;
	avatarWidth?: number;
	avatarHeight?: number;
	url: string;
};

let {
	moment,
	author,
	/** stagger 入场延迟 ms（由列表传入：第 i 项 i × step） */
	delay = 0,
	class: className = "",
	interactions,
	filterLink,
	onpermalink,
}: {
	moment: MomentItem;
	author: MomentAuthor;
	delay?: number;
	class?: string;
	interactions?: Snippet<[Snippet]>;
	onpermalink?: (event:MouseEvent) => void;
	filterLink: (kind: "category" | "tag", value: string) => string;
} = $props();

const publishedAt = $derived(new Date(moment.published));
const timeText = $derived(formatDateToYYYYMMDDHHmm(publishedAt));

async function shareMoment() {
	const url = new URL(moment.dbId ? momentLink(moment.dbId) : location.pathname, location.origin);
	if (!moment.dbId) url.hash = "moment-" + encodeURIComponent(moment.id);
	if (navigator.share) {
		try {
			await navigator.share({ title: author.name, url: url.href });
			return;
		} catch (err) {
			if (err instanceof Error && err.name === "AbortError") return;
		}
	}
	try {
		await navigator.clipboard.writeText(url.href);
		showSnackbar(i18n(I18nKey.copySuccess));
	} catch {
		window.prompt(i18n(I18nKey.copyLink), url.href);
	}
}
</script>

<article class="moment-card {className}" id="moment-{moment.id}" use:reveal={{ delay }}
	data-protected-content={moment.hasMemberContent || undefined} data-no-swup-cache={moment.hasMemberContent || undefined}>
	<header class="moment-card__header">
		<a class="moment-card__author" href={author.url}>
			<!-- 作者名紧邻头像可读，头像按装饰图处理（避免与 aria-label 冗余） -->
			<Avatar
				src={author.avatar}
				srcset={author.avatarSrcset}
				sizes="40px"
				width={author.avatarWidth}
				height={author.avatarHeight}
				alt=""
				size={40}
				shape="circle"
			/>
			<span class="moment-card__name">{author.name}</span>
		</a>

		<div class="moment-card__badges">
			{#if typeof moment.mood === "string" && moment.mood}
				<span class="moment-card__badge" aria-hidden="true">
					{#if missingPageIcon(moment.mood)}
						{#await loadContentIcons()}
							<Icon icon="material-symbols:star-rounded" />
						{:then}
							<Icon icon={missingPageIcon(moment.mood) ? "material-symbols:star-rounded" : moment.mood} />
						{/await}
					{:else if moment.mood.includes(":")}
						<Icon icon={moment.mood} />
					{:else}
						<span class="text-sm leading-none">{moment.mood}</span>
					{/if}
				</span>
			{/if}
			{#if moment.pinned}
				<span class="moment-card__badge moment-card__badge--pinned">
					<Icon icon="material-symbols:keep-rounded" aria-hidden="true" />
					{i18n(I18nKey.pinned)}
				</span>
			{/if}
		</div>

		<div class="moment-card__time">
			{#if moment.dbId}
				<a class="moment-permalink m3-state-layer" href={momentLink(moment.dbId)} onclick={onpermalink}>
					<time datetime={moment.published}>{timeText}</time>
				</a>
			{:else}
				<time datetime={moment.published}>{timeText}</time>
			{/if}
			{#if moment.dbId}<SaveReading compact kind="moment" id={moment.dbId} /><WriterLink kind="moment" id={moment.dbId} />{/if}
		</div>
	</header>

	{#if moment.html.trim()}
		<div class="moment-card__content custom-md" use:enhanceContent={moment.html}>
			<!-- 首屏和后续页面使用同一套 Markdown 渲染与 HTML 清理。 -->
			{@html moment.html}
		</div>
	{/if}

	{#each momentGroups(moment.images,moment.videos ?? (moment.video ? [{...moment.video,after:0}] : [])) as group}
		{#if group.video}
			{#key group.video.url}<MomentVideo video={group.video} />{/key}
		{:else}
			<MomentGallery images={group.images} />
		{/if}
	{/each}

	{#snippet shareButton()}
		<button type="button" class="moment-card__share m3-state-layer"
			title={i18n(I18nKey.sharePageLink)} aria-label={i18n(I18nKey.sharePageLink)}
			onclick={shareMoment}>
			<Icon icon="material-symbols:share-outline-rounded" width="18" />
		</button>
	{/snippet}
	{#if moment.category || moment.location || moment.tags.length || !interactions}
		<footer class="moment-card__footer">
			{#if moment.category}
				<a class="moment-card__location moment-card__filter m3-state-layer" href={filterLink("category", moment.category)}>
					<Icon icon="material-symbols:folder-outline-rounded" aria-hidden="true" />
					{moment.category}
				</a>
			{/if}
			{#if moment.location}
				<span class="moment-card__location">
					<Icon icon="material-symbols:location-on-outline-rounded" aria-hidden="true" />
					{moment.location}
				</span>
			{/if}
			{#if moment.tags.length > 0}
				<div class="moment-card__tags">
					{#each moment.tags as tag (tag)}
						<a class="moment-card__tag moment-card__filter m3-state-layer" href={filterLink("tag", tag)}>#{tag}</a>
					{/each}
				</div>
			{/if}
			{#if !interactions}{@render shareButton()}{/if}
		</footer>
	{/if}
	{@render interactions?.(shareButton)}
</article>

<style lang="stylus">
@import "../../styles/breakpoints.styl"

.moment-card
	display: flex
	flex-direction: column
	box-sizing: border-box
	min-width: 0
	width: 100%
	overflow-wrap: anywhere
	padding: 1rem 1.25rem
	border-radius: var(--shape-corner-l)
	background: var(--card-bg)
	scroll-margin-top: 6rem
	border: 1px solid var(--outline-variant)
	color: var(--on-surface)

	&__header
		display: flex
		flex-wrap: wrap
		align-items: center
		gap: 0.75rem

	&__author
		display: inline-flex
		align-items: center
		gap: 0.625rem
		min-width: 0
		text-decoration: none
		border-radius: var(--shape-corner-full)
		&:focus-visible
			outline: 2px solid var(--primary)
			outline-offset: 2px

	&__name
		overflow: hidden
		text-overflow: ellipsis
		white-space: nowrap
		color: var(--on-surface)
		font: var(--m3e-type-title-small)
		font-weight: 600

	&__badges
		display: inline-flex
		align-items: center
		gap: 0.375rem
		flex-shrink: 0

	&__badge
		display: inline-flex
		align-items: center
		gap: 0.25rem
		padding: 0.1875rem 0.5rem
		border-radius: var(--shape-corner-full)
		background: var(--surface-container-high)
		color: var(--on-surface-variant)
		font: var(--m3e-type-label-small)
		> :global(svg)
			width: 1rem
			height: 1rem

		&--pinned
			background: var(--primary-container)
			color: var(--on-primary-container)

	.moment-permalink
		display: inline-flex
		align-items: center
		min-height: 44px
		padding: 0 .3rem
		color: inherit
		border-radius: var(--shape-corner-m)
		&:hover, &:focus-visible
			color: var(--primary)
	&__time
		display: flex
		align-items: center
		margin-left: auto
		min-width: 0
		flex-shrink: 0
		@media (max-width: 480px)
			time
				max-width: 6rem
				text-align: right
		color: var(--on-surface-variant)
		font: var(--m3e-type-body-small)

	&__content
		margin-top: 0.75rem
		color: var(--on-surface)
		font: var(--m3e-type-body-medium)
		line-height: 1.75
		:global(p:first-child)
			margin-top: 0
		:global(p:last-child)
			margin-bottom: 0

	&__footer
		display: flex
		align-items: center
		justify-content: space-between
		gap: 0.75rem
		flex-wrap: wrap
		margin-top: 0.875rem

	&__location
		display: inline-flex
		align-items: center
		gap: 0.25rem
		color: var(--on-surface-variant)
		font: var(--m3e-type-label-small)
		> :global(svg)
			width: 1rem
			height: 1rem

	&__share
		display: inline-flex
		align-items: center
		justify-content: center
		margin-inline-start: auto
		width: 2.5rem
		height: 2.5rem
		border-radius: var(--shape-corner-full)
		color: var(--on-surface-variant)
		cursor: pointer
		&:hover, &:focus-visible
			color: var(--primary)
			background: var(--surface-container)

	&__tags
		display: flex
		flex-wrap: wrap
		gap: 0.375rem

	&__filter
		display: inline-flex
		align-items: center
		border-radius: var(--shape-corner-s)
		min-height: 2rem
		max-width: 100%
		padding-inline: .32rem
		&:hover, &:focus-visible
			color: var(--primary)

	&__tag
		color: var(--on-surface-variant)
		font: var(--m3e-type-label-small)

	@media (max-width: bp-sm - 1px)
		padding: 0.875rem 1rem
</style>
