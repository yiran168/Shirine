import type { Component } from "svelte";
import type { CollectionKey } from "../../../../../shared/site-sections";

export interface CollectionProps {
  // A list keeps fields from older templates. Each editor types only its own rows.
  items: object[];
  lang: string;
  save: () => void;
  saving: boolean;
}

export const collectionEditors = {
  projects: () => import("./Projects.svelte"),
  devices: () => import("./Devices.svelte"),
  skills: () => import("./Skills.svelte"),
  compass: () => import("./Compass.svelte"),
  anime: () => import("./Anime.svelte"),
  timeline: () => import("./Timeline.svelte"),
} satisfies Record<CollectionKey, () => Promise<{ default: Component<CollectionProps> }>>;
