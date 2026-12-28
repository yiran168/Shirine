import type { Component } from "svelte";
import { adminPanel } from "@utils/admin-panel.svelte";
import type { CollectionKey } from "../../../../../shared/site-sections";

export interface CollectionProps {
  // A list keeps fields from older templates. Each editor types only its own rows.
  items: object[];
  lang: string;
  save: () => void;
  saving: boolean;
}

export const collectionEditors = {
  projects: adminPanel("Projects", () => import("./Projects.svelte")),
  devices: adminPanel("Devices", () => import("./Devices.svelte")),
  skills: adminPanel("Skills", () => import("./Skills.svelte")),
  compass: adminPanel("Compass", () => import("./Compass.svelte")),
  anime: adminPanel("Anime", () => import("./Anime.svelte")),
  timeline: adminPanel("Timeline", () => import("./Timeline.svelte")),
} satisfies Record<CollectionKey, {
  open: () => { default: Component<CollectionProps> } | Promise<{ default: Component<CollectionProps> }>;
}>;
