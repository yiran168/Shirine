import { localIconCollections } from "../generated/local-icon-collections.ts";
import readerNames from "../generated/reader-icon-manifest.json" with { type: "json" };
import { configuredIcons } from "./icon-subset.ts";

const bundled = new Set(readerNames);

// Server only. Carry just the extra local symbols in the existing island props.
export function extraReaderIcons(items: { icon?: string | null }[]) {
	return configuredIcons(localIconCollections, bundled, items);
}
