<script module lang="ts">
import { addCollection } from "@shirine/iconify-offline-functions";
import { localIconCollections } from "@/generated/local-icon-collections";

// The offline registry is module-scoped. Register each bundled collection
// once per browser or Worker isolate, not once per rendered icon.
for (const collection of localIconCollections) addCollection(collection);
</script>

<script lang="ts">
import OfflineIcon from "@shirine/iconify-offline";
import type { ComponentProps } from "svelte";

let { icon, ...props }: ComponentProps<typeof OfflineIcon> = $props();
</script>

<OfflineIcon {icon} {...props} />
