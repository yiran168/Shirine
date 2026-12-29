<script lang="ts">
import I18nKey from "@i18n/i18nKey";
import { i18n } from "@i18n/translation";
import Icon from "@iconify/svelte";
import { SvelteMap } from "svelte/reactivity";
import { openFancyboxGallery } from "@utils/fancybox-runtime";
import { url } from "@utils/url-utils";
import type { AlbumLayout, AlbumPhoto } from "@/types/album";

let {
	photos = [] as AlbumPhoto[],
	layout = "masonry" as AlbumLayout,
	columns = 3,
}: {
	photos?: AlbumPhoto[];
	layout?: AlbumLayout;
	columns?: 2 | 3 | 4;
} = $props();

let measuredRatios = $state<Record<string, number>>({});
const photoState = new SvelteMap<AlbumPhoto, "original" | "unavailable">();

function photoRatio(photo: AlbumPhoto): number | undefined {
	if (photo.width && photo.height) return photo.width / photo.height;
	return measuredRatios[photo.id];
}

function orientationPriority(photo: AlbumPhoto): number {
	// Only authoritative metadata may affect ordering; measured image ratios arrive
	// asynchronously and must not reshuffle an already rendered masonry grid.
	const value =
		photo.width && photo.height ? photo.width / photo.height : undefined;
	if (value === undefined || value === 1) return 1;
	return value < 1 ? 0 : 2;
}

const visiblePhotos = $derived.by(() => {
	if (layout !== "masonry") return photos;
	return photos
		.map((photo, index) => ({ photo, index }))
		.sort(
			(a, b) =>
				orientationPriority(a.photo) - orientationPriority(b.photo) ||
				a.index - b.index,
		)
		.map(({ photo }) => photo);
});

function rememberNaturalRatio(photo: AlbumPhoto, event: Event) {
	if (photo.width && photo.height) return;
	const image = event.currentTarget as HTMLImageElement;
	if (!image.naturalWidth || !image.naturalHeight) return;
	measuredRatios[photo.id] = image.naturalWidth / image.naturalHeight;
}

function photoFailed(photo: AlbumPhoto) {
	// The URL may have been renewed while loading. Track the attempt by
	// photo rather than comparing the browser's current signed address.
	const useOriginal = !photoState.has(photo) && photo.thumbnail && photo.src &&
		url(photo.thumbnail) !== url(photo.src);
	photoState.set(photo, useOriginal ? "original" : "unavailable");
}

function openPhoto(event: MouseEvent, selected: AlbumPhoto) {
	event.preventDefault();
	event.stopPropagation();
	if (photoState.get(selected) === "unavailable") {
		photoState.delete(selected);
		return;
	}
	const available = visiblePhotos.filter(photo => photoState.get(photo) !== "unavailable");
	void openFancyboxGallery(available.map(photo => ({
		src: photo.src ? url(photo.src) : "",
		thumbSrc: photo.thumbnail && !photoState.has(photo) ? url(photo.thumbnail) : undefined,
		caption: photo.title || photo.description || photo.alt,
	})), available.indexOf(selected), event.currentTarget as HTMLButtonElement);
}

function ratio(photo: AlbumPhoto): string {
	const value = photoRatio(photo);
	return value === undefined ? "4 / 3" : String(value);
}
</script>

{#if visiblePhotos.length > 0}
	<div
		class="album-gallery album-gallery--{layout}"
		style={`--album-columns: ${columns}`}
		role="group"
		aria-label={i18n(I18nKey.imageViewer)}
	>
		{#each visiblePhotos as photo, index (photo.id)}
			{@const state = photoState.get(photo)}
			{@const unavailable = state === "unavailable"}
			<button
				type="button"
				class="album-gallery__item"
				data-unavailable={unavailable || undefined}
				style={`--album-photo-ratio: ${ratio(photo)}`}
				aria-label={`${i18n(unavailable ? I18nKey.retry : I18nKey.openImage)} ${index + 1}: ${photo.alt}`}
				aria-haspopup={unavailable ? undefined : "dialog"}
				onclick={(event) => openPhoto(event, photo)}
			>
				{#if unavailable}
					<span class="album-gallery__retry">{i18n(I18nKey.retry)}</span>
				{:else}
					<img
						src={url(state === "original" ? photo.src : photo.thumbnail || photo.src)}
						alt={photo.alt}
						width={photo.width}
						height={photo.height}
						loading="lazy"
						decoding="async"
						referrerpolicy="no-referrer"
						onload={(event) => rememberNaturalRatio(photo, event)}
						onerror={() => photoFailed(photo)}
					/>
				{/if}
			</button>
		{/each}
	</div>
{:else}
	<div class="album-gallery__empty">
		<Icon icon="material-symbols:photo-library-outline-rounded" aria-hidden="true" />
		<span>{i18n(I18nKey.noData)}</span>
	</div>
{/if}

<style lang="stylus">
.album-gallery
	--album-gap: var(--m3e-space-3, 0.75rem)
	width: 100%

	&--grid
		display: grid
		grid-template-columns: repeat(var(--album-columns), minmax(0, 1fr))
		gap: var(--album-gap)

	&--masonry
		direction: ltr
		column-width: 240px
		column-gap: var(--album-gap)
		column-fill: balance

	&__item
		position: relative
		display: block
		width: 100%
		margin: 0 0 var(--album-gap)
		padding: 0
		overflow: hidden
		border: 0
		border-radius: var(--shape-corner-m)
		background: var(--surface-container-high)
		color: inherit
		cursor: zoom-in
		break-inside: avoid
		font: inherit
		text-align: start
		&:focus-visible
			outline: 2px solid var(--primary)
			outline-offset: 2px
		> img
			display: block
			width: 100%
			max-width: 100%
			aspect-ratio: var(--album-photo-ratio)
			object-fit: cover
		.album-gallery--masonry & > img
			aspect-ratio: auto
			object-fit: cover
		&[data-unavailable]
			display: grid
			place-items: center
			aspect-ratio: var(--album-photo-ratio)
			min-height: 3rem
			cursor: pointer

	&__retry
		padding: 0.5rem 1rem
		background: var(--surface)
		color: var(--on-surface)
		border-radius: var(--shape-corner-full)
		font: var(--m3e-type-label-large)

	&__empty
		display: grid
		place-items: center
		gap: 0.5rem
		min-height: 12rem
		color: var(--on-surface-variant)
		font: var(--m3e-type-body-medium)
		> :global(svg)
			width: 2rem
			height: 2rem

@media (max-width: 47.99rem)
	.album-gallery--masonry
		column-width: 180px

@media (max-width: 29.99rem)
	.album-gallery--masonry
		column-width: 140px
	.album-gallery--grid
		grid-template-columns: repeat(2, minmax(0, 1fr))

</style>
