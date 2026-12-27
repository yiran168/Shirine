// The editor, review queue and account settings share a small offline set.
// Match the offline component's props without importing the public site icons.
import { addCollection } from "@iconify/svelte/dist/offline-functions";
import collections from "virtual:shirine-workspace-icons";

for (const collection of collections) addCollection(collection);

export { default } from "@shirine/iconify-offline";
