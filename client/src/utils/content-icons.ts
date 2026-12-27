import { addCollection } from "@iconify/svelte/dist/offline-functions";
import collections from "virtual:shirine-content-icons";

// A single import covers all later pages of the current document.
for (const collection of collections) addCollection(collection);
