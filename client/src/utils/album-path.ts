/** Preserve existing slug links. An album without one has a stable ID route
 * even if a different album uses that number as its public slug. */
export function albumPath(album: { id: number | string; slug?: string | null; dbId?: number }) {
	const slug = album.slug || (album.dbId || typeof album.id === "number" ? "" : album.id);
	if (slug && slug !== "." && slug !== ".." && !/[/?#\\]/.test(slug)) {
		return `/albums/${encodeURIComponent(slug)}/`;
	}
	return `/albums/id/${album.dbId ?? Number(album.id)}/`;
}
