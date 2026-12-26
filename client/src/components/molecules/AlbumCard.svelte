<script lang="ts">
import { focusStyle } from "../../../../shared/cover-focus";
import I18nKey from "@i18n/i18nKey";
import { albumPhotoCount, i18n } from "@i18n/translation";
import Icon from "@iconify/svelte";
import { url } from "@utils/url-utils";
import { albumPath } from "@utils/album-path";
import PermissionBadge from "@components/permissions/PermissionBadge.svelte";
import CoverLockOverlay from "@components/permissions/CoverLockOverlay.svelte";

import type { AlbumIndexItem } from "@/types/album";
import { canShowCover } from "@utils/cover-visibility";

let { album }: { album: AlbumIndexItem } = $props();
const visible = $derived(canShowCover(album));
const coverId = $props.id();
</script>

<article class="album-card">
	<a class="album-card__link m3-state-layer" href={url(albumPath(album))} aria-label={album.title} aria-describedby={visible ? undefined : coverId}>
		<div id={coverId} class="album-card__cover">
			{#if !visible}
				<CoverLockOverlay
					itemType="album"
					previewId={album.dbId || album.id}
					permissionType={album.permissionType}
					requiredPoints={album.requiredPoints}
					isPurchased={album.isPurchased}
				/>
			{:else if album.cover}
				<img
					src={url(album.coverThumbnail || album.cover)}
					style:object-position={focusStyle(album.coverFocus)}
					alt={album.title}
					loading="lazy"
					decoding="async"
					referrerpolicy="no-referrer"
				/>
			{:else}
				<div class="album-card__cover-fallback" aria-hidden="true">
					<Icon icon="material-symbols:image-outline-rounded" />
				</div>
			{/if}
		</div>
		<div class="album-card__body">
			{#if (visible || album.isPurchased) && album.permissionType && album.permissionType !== "public"}
				<div class="mb-1.5">
					<PermissionBadge
						permissionType={album.permissionType}
						requiredPoints={album.requiredPoints}
						isUnlocked={visible}
						isPurchased={album.isPurchased}
					/>
				</div>
			{/if}
			<div class="album-card__title-row">
				<h2>{album.title}</h2>
				<Icon icon="material-symbols:arrow-forward-rounded" aria-hidden="true" />
			</div>
			{#if album.description}
				<p class="album-card__description">{album.description}</p>
			{/if}
			<div class="album-card__meta">
				<span>{album.date}</span>
				<span>{albumPhotoCount(album.photoCount ?? 0)}</span>
				{#if album.location}<span>{album.location}</span>{/if}
			</div>
			{#if album.tags.length > 0}
				<div class="album-card__tags" aria-label={i18n(I18nKey.tags)}>
					{#each album.tags.slice(0, 4) as tag}<span>#{tag}</span>{/each}
				</div>
			{/if}
		</div>
	</a>
</article>

<style lang="stylus">
.album-card
	min-width: 0
	overflow: hidden
	border: 1px solid var(--outline-variant)
	border-radius: var(--shape-corner-l)
	background: var(--card-bg)
	transition: border-color var(--m3e-duration-medium) var(--m3e-easing-standard), box-shadow var(--m3e-duration-medium) var(--m3e-easing-emphasized-decelerate)
	&:hover, &:focus-within
		border-color: var(--outline)
		box-shadow: var(--m3e-elevation-1)
	&__link
		display: block
		color: inherit
		text-decoration: none
		&:focus-visible
			outline: 2px solid var(--primary)
			outline-offset: -2px
	&__cover
		position: relative
		aspect-ratio: 4 / 3
		overflow: hidden
		background: var(--surface-container-high)
		> :global(img)
			position: relative
			z-index: 1
			display: block
			width: 100%
			height: 100%
			object-fit: cover
	&__cover-fallback
		position: absolute
		inset: 0
		display: grid
		place-items: center
		color: var(--on-surface-variant)
		font-size: 2rem
		> :global(svg)
			width: 2rem
			height: 2rem
	&__body
		padding: 1rem 1.125rem 1.125rem
	&__title-row
		display: flex
		align-items: flex-start
		gap: 0.5rem
		> h2
			flex: 1
			min-width: 0
			overflow-wrap: anywhere
			margin: 0
			color: var(--on-surface)
			font: var(--m3e-type-title-large)
			font-weight: 700
			line-height: 1.25
		> :global(svg)
			flex: 0 0 auto
			color: var(--on-surface-variant)
			transition: color var(--m3e-duration-short) var(--m3e-easing-standard), transform var(--m3e-duration-medium) var(--m3e-easing-emphasized-decelerate)
		.album-card:hover & > :global(svg), .album-card:focus-within & > :global(svg)
			color: var(--primary)
	&__description
		display: -webkit-box
		margin: 0.5rem 0 0
		overflow: hidden
		color: var(--on-surface-variant)
		font: var(--m3e-type-body-medium)
		line-height: 1.5
		-webkit-box-orient: vertical
		-webkit-line-clamp: 2
	&__meta,
	&__tags
		display: flex
		flex-wrap: wrap
		gap: 0.5rem
		margin-top: 0.75rem
		color: var(--on-surface-variant)
		font: var(--m3e-type-body-small)
	&__meta span + span::before
		content: "•"
		margin-inline-end: 0.5rem
		color: var(--outline)
	&__tags
		gap: 0.375rem
		margin-top: 0.625rem
		color: var(--primary)
		font: var(--m3e-type-label-medium)

:global(html.motion-reduced) .album-card
	transition: none

@media (prefers-reduced-motion: reduce)
	.album-card
		transition: none
</style>
