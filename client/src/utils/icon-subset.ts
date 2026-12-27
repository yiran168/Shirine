import type { addCollection } from "@iconify/svelte/dist/offline-functions";

export type IconSet = Parameters<typeof addCollection>[0];

// Names saved by older versions of the site. Astro needs the current name,
// while the browser registry also accepts these aliases in existing content.
export const legacyIconNames: Record<string, Record<string, string>> = {
	"material-symbols": { "push-pin-rounded": "keep-rounded", "smartphone-rounded": "smartphone" },
	"simple-icons": { java: "openjdk" },
};

export function currentIconName(set: string, name: string) {
	if (!Object.hasOwn(legacyIconNames, set)) return name;
	const aliases = legacyIconNames[set];
	return Object.hasOwn(aliases, name) ? aliases[name] : name;
}

export function getIconsSubset(data: IconSet, names: string[]): IconSet {
	const icons: IconSet["icons"] = {};
	const aliases: NonNullable<IconSet["aliases"]> = {};
	for (const name of names) {
		let key = name;
		while (data.aliases && Object.hasOwn(data.aliases, key)) {
			if (Object.hasOwn(aliases, key)) break;
			const alias = data.aliases[key];
			aliases[key] = alias;
			key = alias.parent;
		}
		if (Object.hasOwn(data.icons, key)) icons[key] = data.icons[key];
	}
	return {
		prefix: data.prefix,
		icons,
		// Iconify validates the type of every present field, even undefined.
		...(Object.keys(aliases).length ? { aliases } : {}),
		...(data.width !== undefined && { width: data.width }),
		...(data.height !== undefined && { height: data.height }),
	};
}

/** Keep alias chains intact, including aliases whose parent belongs to the other set. */
export function selectIcons(sets: IconSet[], names: Iterable<string>, include: boolean): IconSet[] {
	const selected = new Set(names);
	const result: IconSet[] = [];
	for (const set of sets) {
		const keys = [...Object.keys(set.icons), ...Object.keys(set.aliases ?? {})];
		const requested = keys.filter(key => selected.has(set.prefix + ":" + key) === include);
		if (requested.length) result.push(getIconsSubset(set, requested));
	}
	return result;
}

/** Pick only known local SVGs. Never copy markup supplied by site configuration. */
export function configuredIcons(sets: IconSet[], bundled: ReadonlySet<string>, items: { icon?: string | null }[]) {
	const names = new Set<string>();
	for (const item of items) {
		const name = typeof item?.icon === "string" ? item.icon.trim() : "";
		if (name.includes(":") && !bundled.has(name)) names.add(name);
	}
	if (!names.size) return undefined;
	const setsForPage = selectIcons(sets, names, true);
	return setsForPage.length ? setsForPage : undefined;
}
