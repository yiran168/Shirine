<script module lang="ts">
import { addCollection } from "@iconify/svelte/dist/offline-functions";
import { localIconCollections } from "@/generated/local-icon-collections";

// The offline registry is module-scoped. Register each bundled collection
// once per browser or Worker isolate, not once per rendered icon.
for (const collection of localIconCollections) addCollection(collection);
</script>

<script lang="ts">
import OfflineIcon from "@shirine/iconify-offline";
import type { IconProps } from "@iconify/svelte/dist/OfflineIcon.svelte";
import type { SvelteHTMLElements } from "svelte/elements";

let { icon, ...props }: IconProps & SvelteHTMLElements["svg"] = $props();
</script>

<OfflineIcon {icon} {...props} />
