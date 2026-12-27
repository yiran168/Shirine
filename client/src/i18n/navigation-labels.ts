import type { AdminLang } from "./admin-entry.ts";
import { getDictionary } from "./dictionaries.ts";
import { SUPPORTED_LANGUAGES } from "./language-options.ts";

// Build the four small label sets for the admin navigation preview from
// the same dictionaries the public menus use. No reader imports at runtime.
const keys = [
	"home", "archive", "friends", "moments", "anime", "compass", "skills",
	"projects", "devices", "timeline", "albums", "categories", "tags", "about", "more",
] as const;

export type NavigationLabels = Record<(typeof keys)[number], string>;

export function adminNavigationLabels() {
	return Object.fromEntries(SUPPORTED_LANGUAGES.map(({ code }) => {
		const dictionary = getDictionary(code as AdminLang);
		return [code, Object.fromEntries(keys.map(key => [key, dictionary[key]]))];
	})) as Record<AdminLang, NavigationLabels>;
}
