import { addCollection, generateIcon } from "@iconify/svelte/dist/offline-functions";
import type { IconSet } from "./icon-subset";

export type { IconSet };

// A page carries only the extra local symbols referenced by its initial
// content. Register them before the first DOM reconciliation.
export function registerPageIcons(sets?: IconSet[]) {
	if (typeof document === "undefined") return;
	for (const set of sets ?? []) addCollection(set);
}

// Later pages of moments and live editor data can introduce new symbols.
// Keep the network request out of the path for emoji, URLs and known names.
export function missingPageIcon(icon: unknown): boolean {
	return typeof icon === "string"
		&& /^(?:material-symbols|fa6-brands|fa6-regular|fa6-solid|simple-icons):[a-z0-9-]+$/.test(icon)
		&& !generateIcon({ icon });
}

// Optional artwork must not trigger the global stale-asset reload. Leave
// failures for any other outstanding bundle to the normal recovery path.
export async function loadContentIcons() {
	if (typeof document === "undefined") return;
	try {
		await import("./content-icons");
	} catch (error) {
		document.dispatchEvent(new CustomEvent("shirine:asset-handled", { detail: error }));
	}
}
